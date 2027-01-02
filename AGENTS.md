# Alpha Premier Attendance — Agent Instructions

## Mandatory Engineering Quartet: Ponytail + Unlazy + Anti-Slop + Grill-Me (Active Every Prompt)

On every user prompt and for every task, all four skills and disciplines are automatically active simultaneously without exception:

### 0. Superpowers (Auto-Invoke Every Prompt)
Installed repo-wide via `opencode.json` → `superpowers@git+https://github.com/obra/superpowers.git` (OpenCode V1 `plugin` key). On every prompt, before any other work: use the `skill` tool to load `using-superpowers`, then check for the relevant Superpowers skill before the task (brainstorming before code/design, writing-plans before implementation, test-driven-development during implementation, systematic-debugging for bugs, requesting-code-review between tasks, finishing-a-development-branch at the end). If the plugin bootstrap is missing, follow `https://raw.githubusercontent.com/obra/superpowers/refs/heads/main/.opencode/INSTALL.md` troubleshooting and proceed with the skill workflow manually. Superpowers never overrides the Quartet below or the repo Verification Workflow.

### 1. Grill-Me (Relentless Design-Tree Interview & Plan Sharpening)
Before executing ambiguous or non-trivial design/planning decisions:
1. **Map the Design Tree**: Treat every requirement and decision as a tree of dependent choices.
2. **Work the Frontier in Rounds**: Identify unsettled prerequisites and ask structured frontier questions with numbered choices and recommended answers (`❓ **Q1**`, `➡️ Recommended`).
3. **Fact-Finding Is Agent's Job**: Check code and facts autonomously via tools/sub-agents before asking the user; only ask the user for genuine design decisions and requirements.
4. **Reach Shared Understanding**: Clarify implicit assumptions and confirm the plan before executing irreversible or wide-reaching changes.

### 2. Ponytail (Minimal Viable Solution Architecture)
Before writing any code, stop at the first rung that holds:
1. **YAGNI**: Does this need to exist at all? Skip speculative needs.
2. **Reuse**: Does it already exist in this codebase? Reuse existing helpers, types, and patterns.
3. **Stdlib**: Does the standard library do it? Use standard library.
4. **Native**: Does a platform-native feature cover it? Use native HTML/CSS/DB constraints over libraries.
5. **Installed Deps**: Does an already-installed dependency solve it? Use it; do not add new packages.
6. **One-Liner**: Can it be one line? Keep it to one line.
7. **Minimum Code**: Write only the smallest diff that works once root cause and data flow are understood.

No unrequested abstractions, no speculative boilerplate, deletion over addition. Active in `full` mode by default.

### 3. Unlazy (Exhaustive Execution & Verifiable Evidence)
Every task is executed under anti-laziness discipline to ensure completion with verified evidence rather than assumptions or premature status reports:
1. **Root-Cause Understanding**: Trace relevant call paths, state, and boundaries end-to-end before touching code.
2. **Gates Before Work**: For non-trivial tasks, record acceptance gates in `GATES.md` before implementation with runnable `CHECK:` / `EXPECT:` commands or concrete `EVIDENCE:` requirements.
3. **Never Stop at 80%**: Implement completely (no placeholders, no TODOs, no simulated work).
4. **Adversarial Verification**: When feeling done, run checks and actively attempt to refute the result.
5. **Measured Claims**: Every number, count, and result in final reports must be measured directly from commands, not stated from memory.

### 4. Anti-Slop (Strict Type & Contract Evidence)
Enforce rigorous compiler-backed TypeScript/JavaScript safety across the entire repository:
1. **Explicit Safety Comments**: Every non-const type assertion (`as T`) MUST be immediately preceded by `// SAFETY: <explanation>`.
2. **No Double Casting**: Never use chained assertions (`as unknown as T` or `as any as T`).
3. **No Conditional Empty Object Spread**: Avoid `...(cond ? { k: v } : {})`.
4. **No Broad Dictionary Widening**: No open `Record<string, unknown>`. Use schema validation, inference, `satisfies`, or domain interfaces.
5. **No Low-Evidence Runtime `typeof`**: Validate at I/O boundaries and branch on typed domain models.
6. **No `unknown` / `any` Parameters or Return Types**: Strict domain contracts on internal functions.
7. **Verification**: Run `npm run lint:oxlint`, `npm run typecheck`, and `npm test` before declaring done.

Follow the rules in `.agent/rules/` and `.agents/rules/` (`ponytail.md`, `unlazy.md`, `anti-slop.md`, and `grill-me.md`).

### Output Style (i-have-adhd, Always-On Every Prompt)

Full rules live in the global `i-have-adhd` skill (`~/.pi/agent/git/github.com/ayghri/i-have-adhd/skills/i-have-adhd/SKILL.md`). Shape every response so it can be acted on:
1. Lead with the answer or next action: command, path, or snippet first.
2. Number multi-step work; one bounded action per step.
3. End with one next action doable in under two minutes.
4. Finish the current issue before raising a new one.
5. Restate progress each turn ("step 3 of 5 done").
6. Give time estimates in concrete units, never "a bit".
7. After a change, show what now works.
8. Errors: state location, cause, and fix. No drama.
9. Cap lists to 5 items.
10. No preamble, no recaps, no closers.

Exceptions: explain fully when asked to explain. Confirm before destructive actions. After three failed fixes, stop and name the doubtful assumption. If the request is ambiguous, ask one short question.

---

### UI Skills (Repo-Wide Design System)
- **When**: any UI/UX work (new screens, polish, layout fixes, scaling-audit follow-ups). Start with `npm run ui:start` routing, then load at most 1–3 skills: `baseline-ui` for fast cleanup, `improve-ui` for audits (writes `design-plans/` only, never product source).
- **CLI (zero-install, stdlib only)**: `npm run ui:start`, `npm run ui:categories`, `npm run ui:list -- --category <topic>`, `npm run ui:get -- <slug>` (e.g. `npm run ui:get -- baseline-ui`). Backed by `scripts/ui-skills.mjs`, which mirrors `npx ui-skills` against the public registry — use it instead of npx (the published CLI wrapper silently exits 1 under npx on some Windows PCs when its tsx loader fails to resolve).
- **MCP**: `.mcp.json` registers the `ui-skills` server (`https://www.ui-skills.com/mcp`, tools `list_skills`/`get_skill`) for MCP-capable agents (Claude Code, Cursor, VS Code). For Pi (stdio-only gateway), `scripts/ui-skills-mcp.mjs` bridges stdio ↔ the remote endpoint — registered in the Pi global `mcp.json`, takes effect on next Pi start. This repo uses custom CSS in `client/src/styles.css`, not Tailwind — apply ui-skills principles (spacing, hierarchy, typography, one accent per view) through the existing tokens.

---

### Release Policy (GitHub CI/CD Releases)
- **Automated releases on push to main**: Pushing to `main` (or pushing a `v*` tag) triggers `.github/workflows/release.yml`. If the current version already has an existing release, CI automatically bumps the patch version, commits back with `[skip ci]`, runs typecheck/lint/test, builds the frontend, and builds/signs the Windows Tauri bundle via `tauri-action`, attaching installers plus updater artifacts (`latest.json`) to the GitHub Release. The release stays a **draft** until the Windows and both macOS builds are attached; `publish-release` then checks that `latest.json` lists `windows-x86_64`, `darwin-aarch64` and `darwin-x86_64` at the new version and publishes it. If a build fails the release stays a draft and installed copies keep the previous version: rerun the failed job.
- **Required checks + auto-merge**: the `main: CI must pass` ruleset requires `Frontend Quality & Tests`, `Rust Backend Verification` and `Anti-Slop PR Quality Check` on every PR (only deploy keys bypass it: `release.yml` checks out with the `RELEASE_DEPLOY_KEY` write deploy key so its version-bump push still lands), so `gh pr merge --auto --merge` queues a PR until they pass. Keep PR triggers free of `paths-ignore`, or docs-only PRs wait forever on checks that never run.
- **Signing**: `TAURI_SIGNING_PRIVATE_KEY` / `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` repo secrets must stay configured for updater artifacts.
- **Local builds** (`npm run tauri:build`) remain available for manual verification, but official release bundles come from CI.

---

### End-to-end tests
Load the `e2e` skill (`.agents/skills/e2e`) before you write, run or debug one. The skill is the upstream text, kept unchanged; what is particular to this repo is here.
- **What they cover**: `e2e/*.e2e.ts` drive the built client in Chromium the way a person does: the kiosk (`kiosk.e2e.ts`) and Admin (`admin.e2e.ts`). They run against the legacy Node server with records in memory. They do not run the shipped Rust backend: a change there still needs the Rust tests and the `verify-alpha-premier-attendance` skill.
- **Run**: `npm run build:fast`, then `npm run test:e2e` (one file: `npx e2e run e2e/kiosk.e2e.ts`). The first time, `npx @e2e-dev/web install chromium`. A failure leaves `.e2e/results/<test>/trace.md`; read it before you change anything.
- **Data**: made-up people only, registered by the `register` fixture in `e2e/support/people.ts`, each with a card number of their own. Never point the tests at Firebase, Google Sheets or an installed copy.
- **Writing one**: exact locators by role, label or test id, and assertions on what the person sees. No `agent.*` steps (CI has no model key), no sleeps, no skips. A new kiosk or Admin flow gets a test here, and a bug fixed in one gets the test that would have caught it.
- CI runs them inside the required `Frontend Quality & Tests` check.

---

### Web version
- **What**: `web/` shows the kiosk's records in a browser, read from Keystone's Firebase. It never writes, prices nothing, and is its own npm package, outside the workspaces. Read `web/README.md` before changing it.
- **A column it shows** (`web/src/records.ts`) is the kiosk's own. A migration that renames one, or a new status, changes it there too.
- **Run** in `web/`: `npm run typecheck`, `npm run build:e2e`, `npm run test:e2e`. CI runs them as `Web tests`.

---

### Verification Workflow
Run the narrowest relevant checks first, followed by required repository gates. Review the diff for dead code, unrequested complexity, type assertions without safety comments, and unnecessary dependencies.

#### Verification practices (every change)
1. **Run the real thing where you can.** Use the `verify-alpha-premier-attendance` skill before committing a behavior change. Its `features/` files are the rubric (`features/payroll-rules.md` for pay). On a machine without the desktop app, run the "Without the desktop app" tests it lists and say the app itself was not run.
2. **End-to-end first.** Prefer one test that goes through the real path (attendance -> payroll row -> cutoff -> payslip) over several unit tests of the pieces.
3. **Property and differential tests guard the payroll engine.** `property_*` and `differential_*` in `src-tauri/src/services/intern_payroll.rs` price 20,000 generated days each. A new pay rule adds or updates a property; a new policy version adds a differential against the previous one with its approved differences listed.
4. **Cheap checks before every push.** `npm run lint:oxlint`, `npm run typecheck`, `npm test`, and the Rust tests for what you touched. The Stop hook in `.claude/settings.json` (`npm run verify:changed`) runs the matching ones on uncommitted files and blocks the stop when they fail.
5. **No flaky tests.** Never add a skip, sleep or retry to get green. Find the cause; if it cannot be found, delete the test and record why in the pull request.
6. **Three rounds, then a person.** If a check still fails after three fix attempts, stop and report what was tried and which assumption is in doubt.
7. **Stamp how it was verified.** Every commit message ends its body with a `Verified:` line naming what ran (for example `Verified: oxlint, typecheck, npm test, cargo payroll suites; app not run`), or `Verified: none` with the reason. Pull requests keep the `### Verified` section.
8. **Review against `REVIEW.md`.** Read it from `main`, check only the rows its diff triggers match, and tag findings Important, Nit or Pre-existing. A change never edits a check to make itself pass.
9. **Turn a miss into a rule.** When a bug reaches `main`, add the test that would have caught it and, if a diff could have shown it, a row in `REVIEW.md`.
10. **Prune.** When adding a rule, gate or test, look for one it replaces and remove it.

### Agent Response Format
Keep responses concise unless detail is requested:

### Changed
- What behavior changed and where.

### Verified
- Commands, tests, or checks run and the result.

### Notes
- Only concrete risks, limitations, or relevant follow-ups.

Do not provide long plans, chain-of-thought-style reasoning, exhaustive investigation logs, or optional suggestions unless requested.
