# FlakeNight 6h unattended run plan (not started)

Preflight (verified 17 Dec): tests 15/15, Sonar gate OK exact SHA,
Omega Nebius gemma live (182 tokens), Tirion Vercel qwen-3-32b live ($0.01).
Note: Nebius gemma-3-27b-it leaves Serverless 2026-12-21; set
OMEGA_MODEL=zai-org/GLM-5.3-Flash after that date.

Command (VM, stdin closed):
`CYCLES=76 INTERVAL_MS=300000 node src/unattended.mjs runs/proof < /dev/null`
= 76 cycles x 5min pacing = >6h wall, heartbeat UNATTENDED.log each cycle.

Insurance run: 21->22 Dec overnight. Primary: 22->23 Dec overnight.
Retry slot: 23 Dec morning (shorter, only if insurance log exists).
Pull-the-plug: kill mid-run once, restart same command; cycles.jsonl
source of truth, completed cycle_ids never re-execute; log both segments.
After: omega-workflow (model decision logged), fixer live only if
FLAKENIGHT_LIVE=1 + Sonar OK exact SHA, morning report, demo <=3min.
Spend: model only analyst/fixer; Tirion cap $5, Nebius token budget.
Do not start without Pintu go (machine + timing).
