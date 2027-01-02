# Attendance on the web

The kiosk's records in any browser: each day's times, the bathroom key log and the payroll by cutoff. It shows them and changes nothing. The kiosk is their one writer, and corrections are made there.

- **Who gets in:** the CEO, and whoever the CEO made an attendance admin in Keystone (User Accounts). They sign in with their own Keystone email and password. Taking the tick away closes the page, even one that is open.
- **Where the records are:** Keystone's Firebase project, which the kiosk sends every change to ([docs/shared-backend.md](../docs/shared-backend.md)). The page reads them from there and keeps them up to date while it is open. It is as fresh as the kiosk's last pass, every two minutes.
- **What decides it:** `firestore.rules` in `Deign86/apg-keystone` (docs/adr/0112), not this page. An attendance admin can read `att_attendance`, `att_bathroom_log` and `att_payroll_cutoffs`. TINs, bank account numbers, the people list, the audit log and photos are not read here.
- **No pay rule is here.** Every amount is the one the kiosk stored. The page only adds up the lines it shows.

## Working on it

Node 22. In `web/`:

```
npm ci
cp .env.example .env.local   # Keystone's Firebase web config
npm run dev
npm run typecheck
npm run build
```

End-to-end tests run the built page against the Firebase emulators, on made-up people, and never reach a real project. They need Java 21, and ports 8085 and 9099 free:

```
npx @e2e-dev/web install chromium   # the first time
npm run build:e2e
npm run test:e2e
```

`e2e/firestore.rules` is a short copy for these tests. The live rules are Keystone's: change those there first, and never deploy this file.

The dates, statuses, logo and typefaces come from `client/` and `shared/`, so a change to them changes this page too.

## Publishing

`npm run build` makes a folder of plain files, `dist/`. Any host that serves files over HTTPS will do, on a company address. It is not published yet, and these hold for whichever host is chosen:

1. Build with the three values in `.env.example`, the ones Keystone's own website is built with. They name the project; they are not secrets.
2. Send the headers in `headers.json` with every file. Send `Cache-Control: public, max-age=31536000, immutable` instead for `/assets/`.
3. Add the address to Firebase Authentication's authorized domains.
4. Publish Keystone's rules from docs/adr/0112 first, or attendance admins are refused.
5. Publish each merge to `main` once **Web tests** has passed on it.

Each build has the name of its commit, also in `version.json`. An open page looks for a newer one when it opens and every four hours, and offers it: **Later**, or **Update and restart**. It never restarts by itself.
