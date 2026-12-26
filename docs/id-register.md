# New interns from the ID register

The Alpha Premier ID Maker records every card it issues in a shared register (Keystone's Firebase project, `keystone/apg/idreg/{number}`). When the card is an intern's, this kiosk adds the person to Users on its own, waiting for a card. Employees are left out: this app is for interns.

The apps stay separate and share one backend. With the same sign-in the kiosk also keeps a copy of its own records there: see [shared-backend.md](shared-backend.md).

## What the kiosk does

- Every two minutes it asks the register how many intern cards there are (one read). Only when that number has changed does it read the list.
- Each new intern becomes an Active user named by their ID number (for example `APG-2026-126`), with the name and title printed on the card. Their card shows as **Waiting for a card**.
- A person the kiosk already has is never changed. A person an administrator deleted is never added again.
- No photo is copied. Photos stay on the computer that made the card.

## Giving a waiting person a card

1. Admin → Users. The person shows **Waiting for a card**.
2. Edit. The RFID UID field is empty: click it and tap the card.
3. Save. Their next tap records time-in.

Until then no tap or typed scan can stand in for them: a waiting user's stored UID is `PENDING-<user id>`, and scans are hex only.

## Setting it up (once per kiosk)

1. **Owner, in the Firebase console** (project `apg-keystone`): Authentication → Add user, with an email and password for this kiosk. Copy the new user's UID.
2. **Owner, in Firestore**: add the document `keystone/apg/devices/<that UID>` with a `name` field (for example `Attendance kiosk`). This account can then read the ID register and the interns' last days, and write the kiosk's backup and the interns' hours, and nothing else. It is not a Keystone member. (Rules: `Deign86/apg-keystone`, `firestore.rules`.)
3. **On the kiosk**: Admin → System → ID register. Enter that email and password and sign in. The password is used once and not kept; the kiosk keeps a sign-in token in its own database.

To stop a kiosk: delete its `devices` document, or disable the account. The kiosk says so under ID register and stops asking.

## The interns' hours and last days

On the same pass, with the same sign-in, the kiosk joins two lists that connect it to APG Onboard (Keystone's ADR 0083):

- **Hours, sent.** Each intern's COMPLETED HOURS is read back from the INTERN DTR sheet, HR's corrections included, and shared as `keystone/apg/internhours/{ID number}`. This happens after a day was written to the sheet, and every 15 minutes. Only hours go, never pay. The sheet is only read. A tab that is missing, there twice, or has no total that can be read is sent as a problem, not as 0 hours.
- **Last days, read.** Every 15 minutes the kiosk reads `keystone/apg/internended`. The day after an intern's last day (Manila) their card is turned off. A tap then says: "Internship finished. This card no longer records time. Please see HR if that isn't right."

What to know at the desk:

- Only a last day HR sets in APG Onboard does this. Reaching the required hours never does.
- When HR moves the day ahead or removes it, the card is turned on again within 15 minutes. A card an administrator turned off stays off.
- An administrator can turn such a card on again in Admin → Users. The kiosk leaves it on, unless HR sets another day.
- Someone still timed in or holding a bathroom key is left on until that is settled.
- Each change is in the audit log (`LAST_DAY_CARD_OFF`, `LAST_DAY_CARD_ON`).
- A finished intern's hours are still sent for 30 days, for their last day and HR's late corrections.
- Interns whose user ID is not an ID number (`APG-2026-126`) are in neither list.

A problem with either is in the app's log. It never holds up a tap, the register or the backup.

## Building

The project is baked in at build time from two repository secrets, so neither is in the source:

- `ALPHA_PREMIER_FIREBASE_PROJECT_ID`
- `ALPHA_PREMIER_FIREBASE_API_KEY`

A release fails without them. A copy built by hand without them has no register: Admin → System says so and the kiosk asks nothing.

## What is kept on the kiosk

In `app_settings`: the account's email, its refresh token, the count last seen, the numbers already seen, when it last checked and the last problem; for the two lists, the hours last sent and when each was last read. The refresh token is in the database file and in its backups; it can read the register and write the kiosk's backup, nothing more. Signing out removes the token.
