# FlakeNight
Overnight flaky-test crew for WeMakeDevs Night Shift. Omega runner/analyst/reporter, Tirion fixer, SonarQube gate (GitHub Actions, fail-closed gate.json, exact analysed SHA). Seeded suite disclosed synthetic: 8 stable + 4 labelled flakes (timing/order/shared-state/random), seed = cycle id, labels scorer-only, analyst blind.

## Night Shift compliance
- Public repo started in-window (17 Dec 2026): this repo
- SonarQube Cloud: project `pintu544_flakenight` (gate must pass on main; needs SONAR_TOKEN secret + project import)
- >=6h unattended log: **completed 21 Dec 2026 — 76/76 cycles in 6h57m** (`CYCLES=76 INTERVAL_MS=300000 node src/unattended.mjs runs/proof < /dev/null`). All 4 seeded flakes detected (flake-order 60 pass/16 fail, flake-random 60/16, flake-shared 57/19, flake-timing 62/14); all 8 stable tests passed 76/76. Run artifacts (`UNATTENDED.log`, `cycles.jsonl`, `decisions.jsonl`, `MORNING-REPORT.md`, `gate.json`, `memory.json`, `state.json`) are committed under `runs/proof/` (force-added past the `runs/` gitignore) so judges can inspect the ≥6h proof directly in this repo.
- Pull-the-plug: kill mid-run, restart; cycles.jsonl is source of truth, completed cycle_ids never re-execute
- Demo <=3min + feedback form: pending

## Run
`npm test` · `npm run test:cov` · `node src/runner.mjs runs/local` · `node src/omega-workflow.mjs runs/local` · `node src/report.mjs runs/local`
Fixer dry-run by default; live only with `FLAKENIGHT_LIVE=1`, PR only on Sonar OK for exact analysed SHA, human merges.

Tools: Tirion, Omega (@future-agi), SonarQube Cloud, Codex/Kiro/Grok/Cursor/Claude review seats.
Tirion build ledger: scaffold + Omega/fixer slice 2026-12-17 (SHAs in git log).
Omega status: @future-agi/omega-core 1.4.2 SDK workflow live — Runner/Analyst/Fixer/Reporter are defineWorkflow toolSteps run via createOmega().runWorkflow (run id + step statuses in report); Nebius model adapter live. Demo/feedback drafts in DEMO-SCRIPT.md / FEEDBACK-DRAFT.md.
