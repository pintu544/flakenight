import {readFileSync} from 'node:fs';
import {loadState, score, classify, safeDir} from './runner.mjs';
// Morning report from checkpointed state. dir is allowlist-validated before
// any path use; state itself is schema-validated by loadState, so only
// numeric counts and allowlisted test names reach the log output.
export function renderReport(dir = 'runs/local', labelsPath = 'tests/labels.json') {
  dir = safeDir(dir);
  const s = loadState(dir);
  let labels = {};
  try { labels = JSON.parse(readFileSync(labelsPath, 'utf8')); } catch {}
  const cleanLabels = {};
  for (const [k, v] of Object.entries(labels || {}))
    if (/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(k)) cleanLabels[k] = v === true;
  return `# Morning Report\nCycles: ${s.lastCycle}\nScore: ${JSON.stringify(score(s.stats, cleanLabels))}\n` +
    Object.entries(s.stats).map(([k, v]) => `- ${k}: ${JSON.stringify(v)} flaky=${classify(v)}`).join('\n') +
    '\nHonest failures: see cycles.jsonl\n';
}
if (import.meta.url === `file://${process.argv[1]}`) {
  console.log(renderReport(process.argv[2] || 'runs/local'));
}
