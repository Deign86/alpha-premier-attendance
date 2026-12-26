//! Interns' hours from the INTERN DTR sheet, sent to APG Onboard.
//!
//! The kiosk fills the sheet in and HR corrects it, so the sheet's own total
//! is the official one. It is read back here and shared by ID number as
//! `keystone/apg/internhours/{ID number}` (Keystone's ADR 0083), so nobody
//! downloads the sheet to bring Onboard up to date.
//!
//! - Read after a day was written to the sheet, and every 15 minutes for what
//!   HR corrected. The sheet is only read here, never written.
//! - An intern is sent when something about their hours differs from what was
//!   last sent. `internhours/status` says when the sheet was last read.
//! - Hours only: no pay, and Keystone's rules accept no other field.
//! - A total that cannot be found is sent as a problem, never as a guess.
//! - An intern who is no longer active is removed from the list. One whose card
//!   was turned off after their last day stays on it for 30 days more: that
//!   day's own hours often reach the sheet the next morning, and HR corrects
//!   the last ones after they leave. Onboard takes them up to the last day.

use crate::services::cloud_mirror::{firestore_value, WRITES_A_REQUEST};
use crate::services::dtr_sync::{parse_sheet_date, read_intern_tabs, InternTab, TabMatch, DTR_TABLE_NAME};
use crate::services::firebase::{self, ask, Answer, Endpoints};
use crate::services::id_register::is_id_number;
use crate::services::settings::{self, key};
use crate::services::sheets_sync::{google_access_token, sheets_client};
use crate::state::AppState;
use chrono::{DateTime, NaiveDate, SecondsFormat, Utc};
use chrono_tz::Asia::Manila;
use std::collections::{BTreeMap, BTreeSet};

const EVERY: chrono::Duration = chrono::Duration::minutes(15);
/// How long after their last day an intern's hours are still sent.
const AFTER_LAST_DAY: chrono::Duration = chrono::Duration::days(30);
const COLLECTION: &str = "internhours";
const STATUS: &str = "status";
/// The day rows' TOTAL HOURS, column F: what the kiosk's own rows are added up in.
const HOURS_COLUMN: usize = 5;
/// As much as Keystone's rules accept.
const MOST_HOURS: f64 = 5000.0;

/// What one tab says.
#[derive(Debug, Clone, Default, PartialEq)]
struct Tab {
    /// COMPLETED HOURS, HR's corrections included; none when it cannot be read.
    completed: Option<f64>,
    /// The day rows added up.
    days: f64,
    /// TOTAL HOURS at the top: what the intern has to render at least.
    required: f64,
    last_day: Option<NaiveDate>,
}

/// What is sent for one intern, but for when it was read.
#[derive(Debug, Clone, PartialEq)]
struct Hours {
    id: String,
    tab: Tab,
    title: String,
    problem: &'static str,
}

fn number(cell: &str) -> Option<f64> {
    let value: f64 = cell.trim().replace(',', "").parse().ok()?;
    value.is_finite().then_some((value * 100.0).round() / 100.0)
}

/// `COMPLETED HOURS:` as `completed`, `TOTAL HOURS:` as `total`. The month blocks say TOTAL HOURS too, without the
/// colon, over and under column F; the summary box is right of it.
fn summary_label(cell: &str, column: usize) -> Option<&'static str> {
    let text = cell.split_whitespace().collect::<Vec<_>>().join(" ").to_ascii_lowercase();
    let label = text.trim_end_matches(':').trim_end();
    if label.len() == text.len() && column <= HOURS_COLUMN {
        return None;
    }
    match label {
        "completed hours" => Some("completed"),
        "total hours" => Some("total"),
        _ => None,
    }
}

fn read_tab(rows: &[Vec<String>], today: NaiveDate) -> Tab {
    // By label, not by cell: some tabs start a row lower.
    let mut summary: BTreeMap<&str, f64> = BTreeMap::new();
    let mut days: BTreeMap<NaiveDate, f64> = BTreeMap::new();
    for row in rows {
        for (column, cell) in row.iter().enumerate() {
            let Some(label) = summary_label(cell, column) else { continue };
            // The next cell that says something is the value. One that is not a number (#REF!) has none.
            if let Some(value) = row[column + 1..].iter().find(|cell| !cell.trim().is_empty()).and_then(|cell| number(cell)) {
                summary.entry(label).or_insert(value);
            }
        }
        let day = row.first().and_then(|cell| parse_sheet_date(cell)).and_then(|d| NaiveDate::from_ymd_opt(d.y, d.m, d.d));
        let hours = row.get(HOURS_COLUMN).and_then(|cell| number(cell));
        if let (Some(day), Some(hours)) = (day, hours) {
            if day <= today && hours > 0.0 && hours <= 24.0 {
                // A date that is there twice counts once.
                days.entry(day).or_insert(hours);
            }
        }
    }
    let sensible = |label: &str| summary.get(label).copied().filter(|hours| (0.0..=MOST_HOURS).contains(hours));
    let added: f64 = days.values().sum();
    Tab {
        completed: sensible("completed"),
        days: ((added * 100.0).round() / 100.0).min(MOST_HOURS),
        required: sensible("total").unwrap_or(0.0),
        last_day: days.keys().next_back().copied(),
    }
}

fn hours_of(tab: &InternTab, today: NaiveDate) -> Hours {
    let (title, problem) = match &tab.found {
        TabMatch::One(title) => (title.clone(), ""),
        TabMatch::NoneOfTheirOwn => (String::new(), "no-tab"),
        TabMatch::Several => (String::new(), "two-tabs"),
    };
    let read = if problem.is_empty() { read_tab(&tab.rows, today) } else { Tab::default() };
    let problem = if problem.is_empty() && read.completed.is_none() { "unreadable" } else { problem };
    // With a problem no hours are said at all, so nobody takes a part for the whole.
    let read = if problem.is_empty() { read } else { Tab { required: read.required, ..Tab::default() } };
    Hours { id: tab.user_id.clone(), tab: read, title: title.trim().chars().take(200).collect(), problem }
}

impl Hours {
    fn fields(&self) -> serde_json::Value {
        serde_json::json!({
            "id": self.id,
            "hours": self.tab.completed.unwrap_or(0.0),
            "days": self.tab.days,
            "required": self.tab.required,
            "upTo": self.tab.last_day.map(|day| day.to_string()).unwrap_or_default(),
            "tab": self.title,
            "problem": self.problem,
        })
    }
}

/// Whether a day was written to the sheet since it was last read.
async fn sheet_was_written(state: &AppState) -> bool {
    let time = |text: Option<String>| text.and_then(|at| DateTime::parse_from_rfc3339(&at).ok());
    let written: Option<String> = sqlx::query_scalar("SELECT MAX(updated_at) FROM sync_queue WHERE table_name = ? AND status = 'SYNCED'")
        .bind(DTR_TABLE_NAME)
        .fetch_one(&state.db)
        .await
        .unwrap_or(None);
    match (time(written), time(settings::get(&state.db, key::INTERN_HOURS_READ_AT).await)) {
        (Some(written), Some(read)) => written > read,
        _ => false,
    }
}

/// One pass: reads the sheet when it is due, and sends what changed. Nothing on a kiosk with no sheet set up.
pub(crate) async fn send(
    state: &AppState,
    client: &reqwest::Client,
    endpoints: &Endpoints,
    id_token: &str,
    now: DateTime<Utc>,
) -> Result<(), String> {
    let (Some(sheet), Some(account)) = (crate::config::dtr_spreadsheet_id_resolved(&state.lan), state.lan.google_service_account_json_path.as_deref()) else {
        return Ok(());
    };
    if !settings::is_due(&state.db, key::INTERN_HOURS_READ_AT, EVERY, now).await && !sheet_was_written(state).await {
        return Ok(());
    }
    let interns: Vec<(String, String)> = listed_interns(state, now).await?;
    let token = google_access_token(account).await?;
    let tabs = read_intern_tabs(state, &sheets_client(), &token, &sheet, &interns).await?;
    share(state, client, endpoints, id_token, &tabs, now).await
}

/// Those with an ID number for a user id; Onboard knows the others by no name of this kiosk's.
async fn listed_interns(state: &AppState, now: DateTime<Utc>) -> Result<Vec<(String, String)>, String> {
    let interns: Vec<(String, String)> = sqlx::query_as(
        "SELECT user_id, full_name FROM users WHERE employee_type = 'INTERN' AND (status = 'ACTIVE' OR (off_after_last_day = 1 AND last_day_applied >= ?)) \
         AND COALESCE(card_type, 'EMPLOYEE') <> 'ADMIN_ASSIST' ORDER BY user_id",
    )
    .bind((now.with_timezone(&Manila).date_naive() - AFTER_LAST_DAY).to_string())
    .fetch_all(&state.db)
    .await
    .map_err(|e| e.to_string())?;
    Ok(interns.into_iter().filter(|(user_id, _)| is_id_number(user_id)).collect())
}

fn refused(answer: Answer) -> String {
    match answer {
        Answer::Refused(code, message) => format!("Firebase refused the hours ({code} {message})"),
        Answer::Ok(_) | Answer::Unreachable => "Firebase could not be reached".to_string(),
    }
}

/// Sends what differs from what was last sent, takes back whoever is no longer among `tabs`, then says when it was read.
async fn share(
    state: &AppState,
    client: &reqwest::Client,
    endpoints: &Endpoints,
    id_token: &str,
    tabs: &[InternTab],
    now: DateTime<Utc>,
) -> Result<(), String> {
    let at = now.to_rfc3339_opts(SecondsFormat::Secs, true);
    let today = now.with_timezone(&Manila).date_naive();
    // What was last sent: ID number → its fields. A kiosk that does not know (new, or reinstalled) asks who is listed.
    let mut sent: BTreeMap<String, serde_json::Value> = match settings::get_json(&state.db, key::INTERN_HOURS_SENT).await? {
        Some(sent) => sent,
        None => {
            let listed = firebase::documents(client, endpoints, id_token, COLLECTION).await.map_err(refused)?;
            listed.into_iter().map(|(name, _)| (name, serde_json::Value::Null)).filter(|(name, _)| name != STATUS).collect()
        }
    };
    let names = format!("{}/{COLLECTION}", endpoints.names);
    let written = |name: &str, fields: &serde_json::Value| {
        let mut fields: serde_json::Map<String, serde_json::Value> =
            fields.as_object().into_iter().flatten().map(|(field, value)| (field.clone(), firestore_value(value))).collect();
        fields.insert("at".into(), firestore_value(&serde_json::json!(at)));
        serde_json::json!({"update": {"name": format!("{names}/{name}"), "fields": fields}})
    };

    let mut changes: Vec<(String, Option<serde_json::Value>)> = tabs
        .iter()
        .map(|tab| (tab.user_id.clone(), hours_of(tab, today).fields()))
        .filter(|(id, fields)| sent.get(id) != Some(fields))
        .map(|(id, fields)| (id, Some(fields)))
        .collect();
    let here: BTreeSet<&str> = tabs.iter().map(|tab| tab.user_id.as_str()).collect();
    changes.extend(sent.keys().filter(|id| !here.contains(id.as_str())).map(|id| (id.clone(), None)));

    let commit = async |writes: Vec<serde_json::Value>| match ask(client.post(&endpoints.commit).bearer_auth(id_token).json(&serde_json::json!({"writes": writes}))).await {
        Answer::Ok(_) => Ok(()),
        answer => Err(refused(answer)),
    };
    for some in changes.chunks(WRITES_A_REQUEST) {
        let writes = some.iter().map(|(id, fields)| match fields {
            Some(fields) => written(id, fields),
            None => serde_json::json!({"delete": format!("{names}/{id}")}),
        });
        commit(writes.collect()).await?;
        for (id, fields) in some {
            match fields {
                Some(fields) => sent.insert(id.clone(), fields.clone()),
                None => sent.remove(id),
            };
        }
        settings::put_json(&state.db, key::INTERN_HOURS_SENT, &sent, &at).await?;
    }
    commit(vec![written(STATUS, &serde_json::json!({}))]).await?;
    settings::put(&state.db, key::INTERN_HOURS_READ_AT, &now.to_rfc3339(), &at).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::services::cloud_mirror::tests::{add_user, named};
    use crate::services::firebase::fake::{close, kiosk, register, serve, Fake};
    use crate::services::firebase::http;
    use std::sync::{Arc, Mutex};

    fn day(text: &str) -> NaiveDate {
        text.parse().unwrap()
    }

    fn at(text: &str) -> DateTime<Utc> {
        DateTime::parse_from_rfc3339(text).unwrap().to_utc()
    }

    /// A tab as HR's sheet has it, the summary box `lower` rows down beside the first month. Made-up hours.
    fn tab_rows(lower: usize, completed: &str, days: &[(&str, &str)]) -> Vec<Vec<String>> {
        let mut rows: Vec<Vec<String>> = vec![vec![String::new(); 10]; lower + 4];
        let mut put = |row: usize, column: usize, text: &str| rows[row][column] = text.to_string();
        for (column, text) in ["DATE-December", "TIME IN MORNING", "OUT LUNCH", "TIME IN AFTERNOON", "TIME OUT", "TOTAL HOURS"].iter().enumerate() {
            put(0, column, text);
        }
        for (row, (label, value)) in [("TOTAL HOURS:", "486"), ("COMPLETED HOURS:", completed), ("REMAINING HOURS:", "290.5"), ("REMAINING DAYS:", "37")].iter().enumerate() {
            put(lower + row, 7, label);
            put(lower + row, 9, value);
        }
        rows.extend(days.iter().map(|(date, hours)| {
            let mut row = vec![String::new(); 6];
            row[0] = date.to_string();
            row[5] = hours.to_string();
            row
        }));
        rows.push(["", "", "", "", "TOTAL HOURS", "999"].map(String::from).to_vec());
        rows
    }

    #[test]
    fn intern_hours_are_found_by_their_labels_wherever_the_box_starts() {
        let days = [("12/1/2026", "8"), ("12/2/2026", "7.5"), ("12/3/2026", "0"), ("12/4/2026", ""), ("12/2/2026", "8"), ("12/5/2026", "80"), ("12/30/2026", "8")];
        for lower in 0..3 {
            let read = read_tab(&tab_rows(lower, "195.504", &days), day("2026-12-22"));
            assert_eq!(read, Tab { completed: Some(195.5), days: 15.5, required: 486.0, last_day: Some(day("2026-12-02")) }, "{lower} rows down");
        }
        // Past the required hours too, and with a thousands separator typed by hand.
        assert_eq!(read_tab(&tab_rows(0, "1,204", &days), day("2026-12-22")).completed, Some(1204.0));
        // A broken formula, nothing, or a number that cannot be hours is not guessed at: not even from the next label's value.
        for broken in ["#REF!", "", "-3", "5001", "NaN", "inf"] {
            assert_eq!(read_tab(&tab_rows(0, broken, &days), day("2026-12-22")).completed, None, "{broken}");
        }
    }

    fn found(id: &str, title: &str, rows: Vec<Vec<String>>) -> InternTab {
        InternTab { user_id: id.into(), found: TabMatch::One(title.into()), rows }
    }

    fn missing(id: &str, found: TabMatch) -> InternTab {
        InternTab { user_id: id.into(), found, rows: Vec::new() }
    }

    fn sent_since(fake: &Arc<Mutex<Fake>>) -> Vec<String> {
        std::mem::take(&mut fake.lock().unwrap().written).concat().iter().map(named).collect()
    }

    #[tokio::test]
    async fn intern_hours_are_sent_when_they_change_with_only_the_fields_keystone_accepts() {
        let (state, temp) = kiosk("hours").await;
        let fake = register(vec![]);
        let (endpoints, server) = serve(fake.clone()).await;
        let client = http().unwrap();
        // Left behind by the kiosk this one replaced: someone who is no longer active.
        fake.lock().unwrap().stored.insert("internhours/APG-2026-090".into(), serde_json::json!({"id": {"stringValue": "APG-2026-090"}}));
        let now = at("2026-12-22T17:20:00+08:00");
        let mut tabs = vec![
            found("APG-2026-101", "DELA CRUZ JUAN ", tab_rows(1, "195.5", &[("12/22/2026", "8")])),
            missing("APG-2026-102", TabMatch::NoneOfTheirOwn),
            missing("APG-2026-103", TabMatch::Several),
            found("APG-2026-104", "REYES ANA", tab_rows(0, "#REF!", &[("12/22/2026", "8")])),
        ];
        share(&state, &client, &endpoints, "id-1", &tabs, now).await.unwrap();
        let stored = fake.lock().unwrap().stored.clone();
        assert_eq!(
            stored["internhours/APG-2026-101"],
            serde_json::json!({
                "id": {"stringValue": "APG-2026-101"}, "hours": {"doubleValue": 195.5}, "days": {"doubleValue": 8.0}, "required": {"doubleValue": 486.0},
                "upTo": {"stringValue": "2026-12-22"}, "tab": {"stringValue": "DELA CRUZ JUAN"}, "problem": {"stringValue": ""}, "at": {"stringValue": "2026-12-22T09:20:00Z"},
            })
        );
        for (id, problem) in [("APG-2026-102", "no-tab"), ("APG-2026-103", "two-tabs"), ("APG-2026-104", "unreadable")] {
            let row = &stored[&format!("internhours/{id}")];
            assert_eq!((&row["problem"]["stringValue"], &row["hours"]["doubleValue"], &row["days"]["doubleValue"]), (&serde_json::json!(problem), &serde_json::json!(0.0), &serde_json::json!(0.0)));
        }
        assert_eq!(stored["internhours/status"], serde_json::json!({"at": {"stringValue": "2026-12-22T09:20:00Z"}}));
        assert!(!stored.contains_key("internhours/APG-2026-090"));
        sent_since(&fake);

        // Nothing changed: only when it was read is said.
        share(&state, &client, &endpoints, "id-1", &tabs, now + EVERY).await.unwrap();
        assert_eq!(sent_since(&fake), ["internhours/status"]);
        // HR corrects one total, down; another intern is no longer active.
        tabs[0].rows = tab_rows(1, "190", &[("12/22/2026", "8")]);
        tabs.remove(1);
        share(&state, &client, &endpoints, "id-1", &tabs, now + EVERY).await.unwrap();
        assert_eq!(sent_since(&fake), ["internhours/APG-2026-101", "internhours/APG-2026-102", "internhours/status"]);
        let stored = fake.lock().unwrap().stored.clone();
        assert_eq!(stored["internhours/APG-2026-101"]["hours"]["doubleValue"], 190.0);
        assert!(!stored.contains_key("internhours/APG-2026-102"));
        close(state, temp, server).await;
    }

    #[tokio::test]
    async fn intern_hours_refused_are_not_taken_as_sent_and_a_long_list_goes_in_small_requests() {
        let (state, temp) = kiosk("hours-refused").await;
        let fake = register(vec![]);
        let (endpoints, server) = serve(fake.clone()).await;
        let client = http().unwrap();
        let now = at("2026-12-22T17:20:00+08:00");
        let tabs: Vec<InternTab> = (0..45).map(|n| found(&format!("APG-2026-{:03}", 100 + n), "SOMEONE", tab_rows(0, "8", &[]))).collect();
        fake.lock().unwrap().refuse_backup = Some(403);
        assert!(share(&state, &client, &endpoints, "id-1", &tabs, now).await.is_err());
        assert!(settings::is_due(&state.db, key::INTERN_HOURS_READ_AT, EVERY, now).await, "it is tried again on the next pass");
        fake.lock().unwrap().refuse_backup = None;
        share(&state, &client, &endpoints, "id-1", &tabs, now).await.unwrap();
        let sizes: Vec<usize> = fake.lock().unwrap().written.iter().map(Vec::len).collect();
        assert_eq!(sizes, [20, 20, 5, 1]);
        assert!(!settings::is_due(&state.db, key::INTERN_HOURS_READ_AT, EVERY, now + EVERY - chrono::Duration::seconds(1)).await);
        assert!(settings::is_due(&state.db, key::INTERN_HOURS_READ_AT, EVERY, now + EVERY).await);

        // A day written to the sheet since then makes it due at once.
        assert!(!sheet_was_written(&state).await);
        for (id, written) in [("before", now - chrono::Duration::minutes(1)), ("after", now + chrono::Duration::minutes(1))] {
            sqlx::query("INSERT INTO sync_queue (table_name, row_id, operation, payload_json, status, attempts, next_attempt_at, created_at, updated_at, idempotency_key) VALUES ('InternDtr', ?, 'UPSERT', '{}', 'SYNCED', 0, '', '', ?, ?)")
                .bind(id).bind(written.to_rfc3339()).bind(id).execute(&state.db).await.unwrap();
            assert_eq!(sheet_was_written(&state).await, id == "after");
        }
        close(state, temp, server).await;
    }

    #[tokio::test]
    async fn intern_hours_are_read_for_interns_here_or_just_gone_with_an_id_number_only() {
        let (state, temp) = kiosk("hours-who").await;
        add_user(&state, "APG-2026-101", "ABCD1234", "Juan Dela Cruz").await;
        add_user(&state, "APG-2026-102", "ABCD1235", "Ana Reyes").await;
        add_user(&state, "TEST-1", "ABCD1236", "Luis Garcia").await;
        add_user(&state, "APG-2026-104", "ABCD1237", "Admin Card").await;
        sqlx::query("UPDATE users SET status = 'INACTIVE' WHERE user_id = 'APG-2026-102'").execute(&state.db).await.unwrap();
        sqlx::query("UPDATE users SET card_type = 'ADMIN_ASSIST' WHERE user_id = 'APG-2026-104'").execute(&state.db).await.unwrap();
        let who = async |now: &str| listed_interns(&state, at(now)).await.unwrap().into_iter().map(|(id, _)| id).collect::<Vec<_>>();
        assert_eq!(who("2026-12-23T09:00:00+08:00").await, ["APG-2026-101"]);
        // Off since their last day, Dec 22: still read for 30 days. Off by an administrator: not.
        sqlx::query("UPDATE users SET off_after_last_day = 1, last_day_applied = '2026-12-22' WHERE user_id = 'APG-2026-102'").execute(&state.db).await.unwrap();
        assert_eq!(who("2027-01-21T09:00:00+08:00").await, ["APG-2026-101", "APG-2026-102"]);
        assert_eq!(who("2027-01-22T09:00:00+08:00").await, ["APG-2026-101"]);
        state.db.close().await;
        let _ = std::fs::remove_dir_all(&temp);
    }

    /// Whatever is in the cells: nothing panics, and what would be sent is always what Keystone's rules accept
    /// (firestore.rules, `internHours`). 20,000 generated tabs.
    #[test]
    fn property_intern_hours_are_always_ones_keystone_accepts() {
        let mut seed: u64 = 0x0D7_2;
        let mut next = move |n: usize| {
            seed = seed.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
            (seed >> 33) as usize % n
        };
        let cells = ["", "TOTAL HOURS:", "COMPLETED HOURS:", "Completed  hours :", "TOTAL HOURS", "12/1/2026", "2026-12-02", "2/30/2026", "8", "7.999", "-1", "1e300", "NaN", "#REF!", "1,200", "5000", "5000.01", ":", "Ñ"];
        let mut read = 0;
        for _ in 0..20_000 {
            let rows = (0..next(8)).map(|_| (0..next(11)).map(|_| cells[next(cells.len())].to_string()).collect()).collect();
            let hours = hours_of(&found("APG-2026-101", "Ñ".repeat(next(300)).as_str(), rows), day("2026-12-22"));
            let fields = hours.fields();
            for name in ["hours", "days", "required"] {
                assert!((0.0..=5000.0).contains(&fields[name].as_f64().unwrap()), "{fields}");
            }
            assert!(fields["tab"].as_str().unwrap().chars().count() <= 200);
            assert!(["", "unreadable"].contains(&hours.problem));
            let up_to = fields["upTo"].as_str().unwrap();
            assert!(up_to.is_empty() || day(up_to) <= day("2026-12-22"), "{fields}");
            read += usize::from(hours.problem.is_empty());
        }
        assert!(read > 500, "{read}");
    }
}
