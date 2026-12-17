// Unattended pacing wrapper: stdin closed by caller, heartbeat + wait_reason logged.
// Usage: CYCLES=72 INTERVAL_MS=300000 node src/unattended.mjs runs/proof < /dev/null
import {appendFileSync, mkdirSync} from 'node:fs';
import {runSeededCycle} from './runner.mjs';
export async function unattended({dir = 'runs/local', cycles = +(process.env.CYCLES || 72),
  intervalMs = +(process.env.INTERVAL_MS || 300000), cycleFn = runSeededCycle,
  sleep = ms => new Promise(r => setTimeout(r, ms)), log = console.log} = {}) {
  mkdirSync(dir, {recursive: true});
  let stopped = false;
  const onTerm = () => { stopped = true; };
  process.once('SIGTERM', onTerm); process.once('SIGINT', onTerm);
  const done = [];
  try {
    for (let i = 0; i < cycles && !stopped; i++) {
      const r = cycleFn(dir);
      const row = {ts: new Date().toISOString(), cycleId: r.cycleId, skipped: !!r.skipped,
        wait_reason: i + 1 < cycles ? `pacing ${intervalMs}ms between rerun cycles` : 'final cycle'};
      appendFileSync(`${dir}/UNATTENDED.log`, JSON.stringify(row) + '\n');
      log(JSON.stringify(row));
      done.push(row);
      if (i + 1 < cycles && intervalMs > 0) await sleep(intervalMs);
    }
  } finally { process.off('SIGTERM', onTerm); process.off('SIGINT', onTerm); }
  return {completed: done.length, stopped};
}
if (import.meta.url === `file://${process.argv[1]}`) {
  console.log(await unattended({dir: process.argv[2] || 'runs/local'}));
}
