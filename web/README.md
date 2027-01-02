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

It is hosted on Cloudflare, as a Worker named `apg-attendance` that only serves files. Cloudflare builds and publishes it from this repository by itself, so no key is kept here. Set up once:

1. Publish Keystone's rules from its docs/adr/0112, or attendance admins are refused.
2. In Firebase, under **Authentication → Settings → Authorized domains**, add the site's own address.
3. On Cloudflare, under **Workers & Pages**, create a Worker with that name from the Hello World template.
4. On the Worker, under **Settings → Build**, connect this repository: branch `main`, root directory `web`, build command `npm run build`, deploy command `npx wrangler deploy`. Turn off builds for other branches.
5. In the same place, add the build variables `NODE_VERSION` with the value `22`, and `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_PROJECT_ID` and `VITE_FIREBASE_APP_ID`, the ones Keystone's own website is built with. They name the project; they are not secrets.
6. Merge something to `main`. Connecting alone publishes nothing.
7. On the Worker, under **Settings → Domains & Routes**, add the address as a custom domain.

From then on it updates itself with each merge to `main`. **Cloudflare does not wait for the tests**, so merge only when **Web tests** has passed on the pull request. Each build, and what went wrong in one, is on the Worker under **Deployments**. To go back to an earlier version, choose it there and roll back.

Each build has the name of its commit, also in `version.json`. An open page looks for a newer one when it opens and every four hours, and offers it: **Later**, or **Update and restart**. It never restarts by itself.

A merge that changes only `web/` releases no desktop app (`.github/workflows/release.yml`). So leave `[skip ci]` out of its title: that would stop the website's publishing too.
