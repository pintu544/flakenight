# Feedback draft (Tirion + Omega) — expanded 17 Dec, file at submission
Re-check form fields/limits at filing. No new claims beyond below.

## Tirion
Used: headless `--prompt` fixer on its own branch (Vercel qwen-3-32b;
live smoke ~$0.01, 17 Dec). Live smoke run worked; upgrade this
wording only if the 6h run actually invokes Tirion.
Asks: (1) machine-readable diff/session receipt (files touched, model,
tokens/cost, exit status) so an orchestrator can gate on it without
parsing prose; (2) branch-safety guarantees — never write to main, fail
loudly if the target branch already exists.

## Omega
Used: @future-agi/omega-core 1.4.2 SDK — Runner/Analyst/Fixer/Reporter
as defineWorkflow toolSteps via createOmega().runWorkflow, Nebius model
adapter, decisions.jsonl receipts + memory.json history. Receipts made
the bounded analyst decision auditable, which the demo leans on.
Asks: (1) pinned SDK examples for the Nebius backend (versions that are
known-good together); (2) durable run-resume docs for multi-hour
unattended runs; (3) a deprecation-notice path for backend models
(gemma-3-27b-it leaves Nebius Serverless 21 Dec, so the run model
must switch to GLM-5.3-Flash — confirm from run artifacts before filing).

## SonarQube Cloud
Exact-SHA fail-closed gate blocks the PR in tests when the gate
errors, is red, or analysed SHA ≠ HEAD SHA (gate-fixes tests); add a
live instance only if one occurs in the 6h run.
That property is what makes an autonomous fixer safe to run overnight.
