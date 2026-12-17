import {appendFileSync, existsSync, readFileSync, writeFileSync, renameSync, mkdirSync, openSync, fsyncSync, closeSync, readFileSync as rf, ftruncateSync, statSync} from 'node:fs';
import {spawnSync} from 'node:child_process';

export function safeDir(dir){const d=String(dir||'runs/local');if(d.includes('..')||!/^[A-Za-z0-9/_.-]+$/.test(d))throw new Error('unsafe dir');return d;}
export function classify(s) {
  const n = s.pass + s.fail;
  return n >= 20 && s.pass > 0 && s.fail > 0 && (s.flips >= 2 || s.fail / n >= 0.02);
}
export function score(stats, labels) {
  let tp = 0, fp = 0, fn = 0;
  for (const [k, v] of Object.entries(stats)) {
    const f = classify(v), l = labels[k];
    if (f && l) tp++; else if (f && !l) fp++; else if (!f && l) fn++;
  }
  return {tp, fp, fn, precision: tp + fp ? tp / (tp + fp) : null, recall: tp + fn ? tp / (tp + fn) : null};
}
export function checkpoint(dir, state) { dir=safeDir(dir);
  mkdirSync(dir, {recursive: true});
  const t = `${dir}/state.json.tmp`;
  writeFileSync(t, JSON.stringify(state, null, 2));
  renameSync(t, `${dir}/state.json`);
}
function applyResults(stats, results) {
  for (const r of results) {
    if (r.status !== 'pass' && r.status !== 'fail') continue;
    // Same allowlist as validState: drops '__proto__' and any name that
    // could not safely reach argv/logs downstream.
    if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(String(r.name ?? ''))) continue;
    const st = stats[r.name] ??= {pass: 0, fail: 0, flips: 0, last: null};
    if (st.last && st.last !== r.status) st.flips++;
    st[r.status]++; st.last = r.status;
  }
}
// cycles.jsonl is source of truth: a kill between append and state rename
// never re-executes a completed cycle.
export function loadState(dir) { dir=safeDir(dir);
  const log = `${dir}/cycles.jsonl`;
  if (existsSync(log)) {
    const stats = {}, seen = new Set();
    let lastCycle = 0;
    for (const line of readFileSync(log, 'utf8').split('\n')) {
      if (!line.trim()) continue;
      let row; try { row = JSON.parse(line); } catch { continue; }
      if (!Number.isInteger(row.cycleId) || seen.has(row.cycleId)) continue;
      seen.add(row.cycleId);
      lastCycle = Math.max(lastCycle, row.cycleId);
      applyResults(stats, row.results || []);
    }
    if (lastCycle > 0) return validState({lastCycle, stats});
  }
  try { return validState(JSON.parse(readFileSync(`${dir}/state.json`, 'utf8'))); }
  catch { return {lastCycle: 0, stats: {}}; }
}
// state.json is untrusted input (hand-edited / torn): keep only the known
// schema, coercing every count to a non-negative integer and dropping any
// test name outside the allowlist, so nothing arbitrary reaches logs/args.
export function validState(parsed) {
  if (!parsed || typeof parsed !== 'object') return {lastCycle: 0, stats: {}};
  const count = n => Math.max(0, Math.trunc(Number(n) || 0));
  const stats = {};
  for (const [name, v] of Object.entries(parsed.stats || {})) {
    if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(name)) continue;
    stats[name] = {pass: count(v?.pass), fail: count(v?.fail), flips: count(v?.flips),
      last: v?.last === 'pass' || v?.last === 'fail' ? v.last : null};
  }
  return {lastCycle: count(parsed.lastCycle), stats};
}
export function repairTail(dir){dir=safeDir(dir);const log=`${dir}/cycles.jsonl`;if(!existsSync(log))return 0;const buf=rf(log);if(!buf.length||buf[buf.length-1]===10)return 0;const cut=buf.lastIndexOf(10)+1;const fd=openSync(log,'r+');try{ftruncateSync(fd,cut);fsyncSync(fd)}finally{closeSync(fd)}return buf.length-cut}
export function runCycle(dir, cycleId, results) { dir=safeDir(dir); repairTail(dir);
  const s = loadState(dir);
  if (cycleId <= s.lastCycle) return {skipped: true};
  mkdirSync(dir, {recursive: true});
  const fd = openSync(`${dir}/cycles.jsonl`, 'a');
  try {
    appendFileSync(fd, JSON.stringify({cycleId, ts: new Date().toISOString(), seed: cycleId, results}) + '\n');
    fsyncSync(fd);
  } finally { closeSync(fd); }
  applyResults(s.stats, results);
  s.lastCycle = cycleId;
  checkpoint(dir, s);
  return {skipped: false, stats: s.stats};
}
export function runSeededCycle(dir) { dir=safeDir(dir);
  const cycleId = loadState(dir).lastCycle + 1;
  const started = Date.now();
  const out = spawnSync(process.execPath,
    // Pin the reporter: default is TAP under CI / non-TTY, spec otherwise,
    // and the parser below reads spec output.
    ['--test', '--test-reporter=spec', 'tests/seeded.test.mjs'], {
    encoding: 'utf8', timeout: 60000, input: '',
    // Strip test-runner markers: if the runner itself is invoked from a
    // test harness, inheriting them changes the child's reporter/output.
    env: {...process.env, FLAKE_SEED: String(cycleId),
      NODE_TEST_CONTEXT: undefined, NODE_TEST_WORKER_ID: undefined,
      // Colour codes (CI sets FORCE_COLOR) would break result parsing.
      FORCE_COLOR: '0', NO_COLOR: '1'},
  });
  const seen = new Set();
  const results = [...(out.stdout || '').split('failing tests:')[0].matchAll(/^[✔✖] (.+?)(?: \(|$)/gm)]
    .map(m => ({name: m[1].trim(), status: m[0][0] === '✔' ? 'pass' : 'fail'}))
    .filter(r => !seen.has(r.name) && seen.add(r.name));
  if (out.error || out.signal || ![0,1].includes(out.status) || results.length!==12) return {aborted:true,cycleId,durationMs:Date.now()-started,seed:cycleId};
  return {...runCycle(dir, cycleId, results), cycleId, durationMs: Date.now() - started, seed: cycleId};
}
if (import.meta.url === `file://${process.argv[1]}`) {
  const dir = process.argv[2] || 'runs/local';
  for (let i = 0; i < +(process.env.CYCLES || 1); i++) console.log(runSeededCycle(dir));
}
