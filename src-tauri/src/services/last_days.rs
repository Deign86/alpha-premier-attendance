//! Interns' last days, which HR sets in APG Onboard.
//!
//! Onboard shares each one as `keystone/apg/internended/{ID number}` with the
//! day in `endedOn` (Keystone's ADR 0083). Once that day has passed in Manila
//! this kiosk turns the intern's card off.
//!
//! - Never sooner, and never because of hours: interns stay on past theirs.
//! - Once for each day. An administrator who turns the card on again is not
//!   overruled, unless HR sets another day.
//! - When the day moves ahead or is removed, only a card this turned off is
//!   turned on again.
//! - A list that could not be read changes nothing.
//! - Read every 15 minutes, not on every pass: each reading costs one read for
//!   every intern who ever left.

use crate::services::firebase::{self, Answer, Endpoints};
use crate::services::settings::{self, key};
use crate::services::users;
use crate::state::AppState;
use chrono::{DateTime, NaiveDate, Utc};
use chrono_tz::Asia::Manila;
use std::collections::BTreeMap;

const EVERY: chrono::Duration = chrono::Duration::minutes(15);

#[derive(Debug, PartialEq, Eq)]
enum Step {
    Nothing,
    TurnOff(NaiveDate),
    /// Already off for another reason: only remember that the day was seen.
    Note(NaiveDate),
    TurnOn,
    /// The day is no longer past, and the card is not one this turned off.
    Forget,
}

fn step(active: bool, off_for_this: bool, applied: Option<NaiveDate>, last_day: Option<NaiveDate>, today: NaiveDate) -> Step {
    match last_day.filter(|day| *day < today) {
        Some(day) if applied == Some(day) => Step::Nothing,
        Some(day) if active => Step::TurnOff(day),
        Some(day) => Step::Note(day),
        None if off_for_this => Step::TurnOn,
        None if applied.is_some() => Step::Forget,
        None => Step::Nothing,
    }
}

/// One reading of the list, when it is due.
pub(crate) async fn apply(
    state: &AppState,
    client: &reqwest::Client,
    endpoints: &Endpoints,
    id_token: &str,
    now: DateTime<Utc>,
) -> Result<(), String> {
    if !settings::is_due(&state.db, key::LAST_DAYS_READ_AT, EVERY, now).await {
        return Ok(());
    }
    let listed = firebase::documents(client, endpoints, id_token, "internended").await.map_err(|answer| match answer {
        Answer::Refused(code, message) => format!("Firebase refused the list ({code} {message})"),
        Answer::Ok(_) | Answer::Unreachable => "Firebase could not be reached".to_string(),
    })?;
    // A day that does not read as one is kept as such, so its intern is left as they are.
    let last_days: BTreeMap<String, Option<NaiveDate>> = listed
        .into_iter()
        .map(|(number, fields)| {
            let day = fields.pointer("/endedOn/stringValue").and_then(|v| v.as_str()).and_then(|day| NaiveDate::parse_from_str(day, "%Y-%m-%d").ok());
            (number, day)
        })
        .collect();
    let today = now.with_timezone(&Manila).date_naive();
    let interns: Vec<(String, String, bool, Option<String>)> = sqlx::query_as(
        "SELECT user_id, status, off_after_last_day, last_day_applied FROM users WHERE employee_type = 'INTERN' AND COALESCE(card_type, 'EMPLOYEE') <> 'ADMIN_ASSIST' ORDER BY user_id",
    )
    .fetch_all(&state.db)
    .await
    .map_err(|e| e.to_string())?;
    for (user_id, status, off_for_this, applied) in interns {
        let last_day = match last_days.get(&user_id) {
            Some(None) => {
                log::warn!("last days: the day shared for {user_id} cannot be read");
                continue;
            }
            Some(day) => *day,
            None => None,
        };
        let applied = applied.and_then(|day| day.parse().ok());
        let done = match step(status == "ACTIVE", off_for_this, applied, last_day, today) {
            Step::Nothing => continue,
            Step::TurnOff(day) => users::turn_card_for_last_day(state, &user_id, Some(&day.to_string()), now).await.map(|_| ()),
            Step::TurnOn => users::turn_card_for_last_day(state, &user_id, None, now).await.map(|_| ()),
            Step::Note(day) => remember(state, &user_id, Some(day)).await,
            Step::Forget => remember(state, &user_id, None).await,
        };
        if let Err(error) = done {
            // Still timed in, or holding a bathroom key: tried again at the next reading.
            log::info!("last days: {user_id} left as they are for now: {error}");
        }
    }
    let at = now.to_rfc3339();
    settings::put(&state.db, key::LAST_DAYS_READ_AT, &at, &at).await
}

async fn remember(state: &AppState, user_id: &str, day: Option<NaiveDate>) -> Result<(), String> {
    sqlx::query("UPDATE users SET last_day_applied = ? WHERE user_id = ?")
        .bind(day.map(|d| d.to_string()))
        .bind(user_id)
        .execute(&state.db)
        .await
        .map(|_| ())
        .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::commands::bathroom::process_bathroom_scan;
    use crate::commands::kiosk::scan_rfid_at;
    use crate::services::cloud_mirror::tests::add_user;
    use crate::services::firebase::fake::{close, kiosk, nowhere, register, serve, Fake};
    use crate::services::firebase::http;
    use std::sync::{Arc, Mutex};

    const CARD: &str = "ABCD1234";
    const WHO: &str = "APG-2026-101";

    fn at(text: &str) -> DateTime<Utc> {
        DateTime::parse_from_rfc3339(text).unwrap().to_utc()
    }

    fn share(fake: &Arc<Mutex<Fake>>, number: &str, day: Option<&str>) {
        let name = format!("internended/{number}");
        let stored = &mut fake.lock().unwrap().stored;
        match day {
            Some(day) => stored.insert(name, serde_json::json!({"id": {"stringValue": number}, "endedOn": {"stringValue": day}})),
            None => stored.remove(&name),
        };
    }

    async fn person(state: &AppState) -> (String, bool, Option<String>) {
        sqlx::query_as("SELECT status, off_after_last_day, last_day_applied FROM users WHERE user_id = ?").bind(WHO).fetch_one(&state.db).await.unwrap()
    }

    async fn tap(state: &AppState, now: DateTime<Utc>) -> serde_json::Value {
        scan_rfid_at(None, state, serde_json::json!({"rfidUid": CARD, "source": "RFID"}), now).await.unwrap()
    }

    /// An administrator's save from Admin → Users.
    async fn save(state: &AppState, status: &str) {
        users::save_user(state, serde_json::json!({"userId": WHO, "rfidUid": CARD, "fullName": "Juan Dela Cruz", "status": status, "employeeType": "INTERN"}), users::SaveOrigin::Administrator).await.unwrap();
    }

    #[tokio::test]
    async fn last_day_turns_the_card_off_only_once_it_has_passed_and_says_so_on_a_tap() {
        let (state, temp) = kiosk("last-day").await;
        add_user(&state, WHO, CARD, "Juan Dela Cruz").await;
        sqlx::query("UPDATE users SET photo_url = 'photo', tin = '123' WHERE user_id = ?").bind(WHO).execute(&state.db).await.unwrap();
        let fake = register(vec![]);
        let (endpoints, server) = serve(fake.clone()).await;
        let client = http().unwrap();
        share(&fake, WHO, Some("2026-12-22"));
        // Someone this kiosk does not have changes nothing.
        share(&fake, "APG-2026-999", Some("2026-12-01"));

        // The last minute of the last day in Manila, then the first of the next.
        apply(&state, &client, &endpoints, "id-1", at("2026-12-22T23:59:00+08:00")).await.unwrap();
        assert_eq!(person(&state).await, ("ACTIVE".into(), false, None));
        let after = at("2026-12-23T00:14:00+08:00");
        apply(&state, &client, &endpoints, "id-1", after).await.unwrap();
        assert_eq!(person(&state).await, ("INACTIVE".into(), true, Some("2026-12-22".into())));

        let kept: (Option<String>, Option<String>, Option<i64>) =
            sqlx::query_as("SELECT photo_url, tin, daily_rate_centavos FROM users WHERE user_id = ?").bind(WHO).fetch_one(&state.db).await.unwrap();
        assert_eq!(kept, (Some("photo".into()), Some("123".into()), Some(50000)), "nothing else about them changes");
        let why: String = sqlx::query_scalar("SELECT message FROM audit_logs WHERE event_type = 'LAST_DAY_CARD_OFF' AND user_id = ?").bind(WHO).fetch_one(&state.db).await.unwrap();
        assert!(why.contains("2026-12-22"), "{why}");
        let queued: String = sqlx::query_scalar("SELECT payload_json FROM sync_queue WHERE table_name = 'Users' AND row_id = ?").bind(WHO).fetch_one(&state.db).await.unwrap();
        assert!(queued.contains(r#""status":"INACTIVE""#) && queued.contains("Juan Dela Cruz"), "{queued}");

        let answer = tap(&state, after).await;
        assert_eq!(answer["error"]["code"], "INTERNSHIP_FINISHED");
        assert_eq!(answer["error"]["message"], "Internship finished. This card no longer records time. Please see HR if that isn't right.");
        assert_eq!(process_bathroom_scan(&state, CARD).await.unwrap()["error"]["code"], "INTERNSHIP_FINISHED");
        let days: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM attendance").fetch_one(&state.db).await.unwrap();
        assert_eq!(days, 0);
        close(state, temp, server).await;
    }

    #[tokio::test]
    async fn last_day_moved_ahead_or_removed_turns_on_only_a_card_this_turned_off() {
        let (state, temp) = kiosk("last-day-moved").await;
        add_user(&state, WHO, CARD, "Juan Dela Cruz").await;
        let fake = register(vec![]);
        let (endpoints, server) = serve(fake.clone()).await;
        let client = http().unwrap();
        let mut now = at("2026-12-23T09:00:00+08:00");
        // Each step below is one reading, 15 minutes after the last.
        macro_rules! read {
            () => {{
                now += EVERY;
                apply(&state, &client, &endpoints, "id-1", now).await.unwrap();
                person(&state).await
            }};
        }
        let on = |applied: Option<&str>| ("ACTIVE".to_string(), false, applied.map(str::to_string));
        let off = |by_this: bool, applied: Option<&str>| ("INACTIVE".to_string(), by_this, applied.map(str::to_string));

        share(&fake, WHO, Some("2026-12-20"));
        assert_eq!(read!(), off(true, Some("2026-12-20")));
        // Corrected to another day that has passed: still off, and still this one's.
        share(&fake, WHO, Some("2026-12-21"));
        assert_eq!(read!(), off(true, Some("2026-12-21")));
        share(&fake, WHO, Some("2027-01-15"));
        assert_eq!(read!(), on(None));
        assert_eq!(tap(&state, now).await["success"], true, "the card records time again");
        sqlx::query("DELETE FROM attendance").execute(&state.db).await.unwrap();

        share(&fake, WHO, Some("2026-12-21"));
        assert_eq!(read!(), off(true, Some("2026-12-21")));
        share(&fake, WHO, None);
        assert_eq!(read!(), on(None));

        // Turned on again by an administrator: their word stands for that day, not for a new one.
        share(&fake, WHO, Some("2026-12-21"));
        assert_eq!(read!(), off(true, Some("2026-12-21")));
        save(&state, "INACTIVE").await;
        assert!(person(&state).await.1, "saving them as they are does not make it the administrator's");
        save(&state, "ACTIVE").await;
        assert_eq!(read!(), on(Some("2026-12-21")));
        // Turned off by an administrator: stays off, whatever HR does with the day, and a tap says only that it is off.
        save(&state, "INACTIVE").await;
        assert_eq!(tap(&state, now).await["error"]["code"], "INACTIVE_USER");
        share(&fake, WHO, Some("2027-01-15"));
        assert_eq!(read!(), off(false, None));
        share(&fake, WHO, Some("2026-12-22"));
        assert_eq!(read!(), off(false, Some("2026-12-22")));
        share(&fake, WHO, None);
        assert_eq!(read!(), off(false, None));
        close(state, temp, server).await;
    }

    #[tokio::test]
    async fn last_day_waits_for_someone_still_timed_in_or_holding_a_key() {
        let (state, temp) = kiosk("last-day-busy").await;
        add_user(&state, WHO, CARD, "Juan Dela Cruz").await;
        let fake = register(vec![]);
        let (endpoints, server) = serve(fake.clone()).await;
        let client = http().unwrap();
        let now = at("2026-12-23T08:00:00+08:00");
        assert_eq!(tap(&state, now).await["action"], "TIME_IN");
        share(&fake, WHO, Some("2026-12-22"));
        apply(&state, &client, &endpoints, "id-1", now).await.unwrap();
        assert_eq!(person(&state).await, ("ACTIVE".into(), false, None));
        sqlx::query("UPDATE attendance SET time_out = '2026-12-23T08:10:00+08:00', status = 'COMPLETED'").execute(&state.db).await.unwrap();
        apply(&state, &client, &endpoints, "id-1", now + EVERY).await.unwrap();
        assert_eq!(person(&state).await.0, "INACTIVE");
        close(state, temp, server).await;
    }

    #[tokio::test]
    async fn last_day_list_that_cannot_be_read_changes_nothing_and_is_asked_for_again() {
        let (state, temp) = kiosk("last-day-refused").await;
        add_user(&state, WHO, CARD, "Juan Dela Cruz").await;
        let fake = register(vec![]);
        let (endpoints, server) = serve(fake.clone()).await;
        let client = http().unwrap();
        share(&fake, WHO, Some("2026-12-22"));
        let now = at("2026-12-23T09:00:00+08:00");
        apply(&state, &client, &endpoints, "id-1", now).await.unwrap();
        assert_eq!(person(&state).await.0, "INACTIVE");

        // A failed reading must not pass for an empty list, which would turn every card on again.
        let later = now + EVERY;
        fake.lock().unwrap().refuse_reading_back = Some(403);
        assert!(apply(&state, &client, &endpoints, "id-1", later).await.is_err());
        assert!(apply(&state, &client, &nowhere().await, "id-1", later).await.is_err());
        assert_eq!(person(&state).await.0, "INACTIVE");
        fake.lock().unwrap().refuse_reading_back = None;
        share(&fake, WHO, Some("soon"));
        apply(&state, &client, &endpoints, "id-1", later).await.unwrap();
        assert_eq!(person(&state).await.0, "INACTIVE", "a day that cannot be read is not a day removed");

        // Read a moment ago: not asked again yet.
        fake.lock().unwrap().asked.clear();
        apply(&state, &client, &endpoints, "id-1", later + chrono::Duration::minutes(14)).await.unwrap();
        assert!(fake.lock().unwrap().asked.is_empty());
        close(state, temp, server).await;
    }

    /// Whatever HR and an administrator do in whatever order: a card is never turned off before its day has passed, is
    /// turned off at most once for a day, and is never turned on unless this turned it off. 20,000 generated steps.
    #[test]
    fn property_last_day_never_acts_early_twice_or_on_an_administrators_choice() {
        let mut seed: u64 = 0x1A57_DA1;
        let mut next = move |n: u64| {
            seed = seed.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
            (seed >> 33) % n
        };
        let day = |n: u64| NaiveDate::from_ymd_opt(2026, 12, 1 + n as u32).unwrap();
        let (mut active, mut ours, mut applied, mut last_day) = (true, false, None, None);
        let mut offs = 0;
        for _ in 0..20_000 {
            let today = day(next(28));
            match next(4) {
                0 => last_day = (next(4) > 0).then(|| day(next(28))),
                1 => {
                    // An administrator's save: a changed status is theirs.
                    let to = next(2) == 0;
                    ours = ours && to == active;
                    active = to;
                }
                _ => {}
            }
            let before = (active, ours, applied);
            match step(active, ours, applied, last_day, today) {
                Step::Nothing => {}
                Step::TurnOff(d) => {
                    assert!(active && d < today && Some(d) == last_day && applied != Some(d), "{before:?} {last_day:?} {today}");
                    (active, ours, applied) = (false, true, Some(d));
                    offs += 1;
                }
                Step::Note(d) => {
                    assert!(!active && d < today);
                    applied = Some(d);
                }
                Step::TurnOn => {
                    assert!(!active && ours && last_day.is_none_or(|d| d >= today), "{before:?} {last_day:?} {today}");
                    (active, ours, applied) = (true, false, None);
                }
                Step::Forget => applied = None,
            }
            assert_eq!(step(active, ours, applied, last_day, today), Step::Nothing, "a second reading has nothing left to do");
        }
        assert!(offs > 500, "{offs}");
    }
}
