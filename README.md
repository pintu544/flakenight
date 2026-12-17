# FlakeNight
Overnight flaky-test crew for WeMakeDevs Night Shift. Omega runner/analyst/reporter, Tirion fixer (Vercel route), SonarQube gate (GitHub Actions, fail-closed gate.json). Seeded suite disclosed synthetic: 8 stable + 4 labelled flakes, labels scorer-only.
Run: `npm test` · `CYCLES=72 node src/runner.mjs runs/local` (5-min pacing in unattended wrapper) · `node src/report.mjs runs/local`
Pull-the-plug: kill mid-run, restart; completed cycle_ids in cycles.jsonl never re-execute (state.json tmp+rename after jsonl flush).
Tools: Tirion, Omega (@future-agi), SonarQube Cloud, Codex/Kiro/Grok/Cursor review seats.
Tirion build ledger: scaffold 2026-12-17 (SHA in git log).
