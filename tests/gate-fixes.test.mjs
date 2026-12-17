import test from 'node:test';
import assert from 'node:assert';
import {mkdtempSync, writeFileSync, appendFileSync, readFileSync, existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runFixer, fixerPrompt, headSha, validCandidateName} from '../src/fixer.mjs';
import {gateStatus, sonarIssues} from '../src/sonar.mjs';
import {classify, score, loadState, validState, repairTail, runCycle, runSeededCycle} from '../src/runner.mjs';
import {unattended} from '../src/unattended.mjs';
import {renderReport} from '../src/report.mjs';
import {omegaDecision, parseDecision} from '../src/omega-model.mjs';

const tmp = () => mkdtempSync(join(tmpdir(), 'fn-'));
const cand = {name: 'flake-timing', pass: 16, fail: 4, flips: 3};

// Fake exec dispatching on git subcommand / gh / tirion, recording calls.
function fakeExec(overrides = {}) {
  const calls = [];
  const exec = (cmd, args) => {
    calls.push([cmd, ...args]);
    const key = cmd === 'git' ? `git ${args[0]}` : cmd;
    if (key in overrides) return overrides[key];
    if (key === 'git rev-parse') return {status: 0, stdout: 'abc123\n'};
    if (key === 'git status') return {status: 0, stdout: ' M src/runner.mjs\n'};
    if (cmd === 'gh') return {status: 0, stdout: 'https://example.test/pr/1\n'};
    return {status: 0, stdout: 'ok', stderr: ''};
  };
  return {exec, calls};
}
const okGate = async ({sha}) => ({status: 'OK', sha, analysedSha: sha, conditions: []});

test('candidate name allowlist rejects argv/path injection shapes', async () => {
  assert.equal(validCandidateName('flake-timing_2'), 'flake-timing_2');
  for (const bad of ['x; rm -rf /', '--upload-pack=touch', '../etc', 'a b', '', '-x', 'a'.repeat(65), null]) {
    assert.throws(() => validCandidateName(bad), /unsafe candidate name/);
    assert.throws(() => fixerPrompt({name: bad, pass: 1, fail: 1, flips: 1}), /unsafe candidate name/);
  }
  await assert.rejects(runFixer({candidate: {name: 'x;id', pass: 1, fail: 1, flips: 1}, dir: tmp(), live: false}),
    /unsafe candidate name/);
  await assert.rejects(runFixer({candidate: cand, dir: '../escape', live: false}), /unsafe dir/);
  // counts are coerced to integers in the prompt, never interpolated raw
  assert.match(fixerPrompt({name: 'x', pass: '16;id', fail: -2, flips: 3.9}), /pass=0 fail=0 flips=3/);
});

test('headSha success and failure', () => {
  assert.equal(headSha(() => ({status: 0, stdout: ' deadbeef \n'})), 'deadbeef');
  assert.equal(headSha(() => ({status: 1, stdout: ''})), null);
});

test('fixer live happy path: branch, tirion, commit, push, gate OK, PR', async () => {
  const {exec, calls} = fakeExec();
  const d = tmp();
  const o = await runFixer({candidate: cand, dir: d, live: true, sha: 'abc123', exec, gateFn: okGate});
  assert.equal(o.pr, true);
  assert.equal(o.prUrl, 'https://example.test/pr/1');
  assert.match(o.reason, /gate OK/);
  assert.ok(calls.some(c => c.join(' ') === 'git switch -c flakenight/fix-flake-timing'));
  assert.ok(calls.some(c => c[0] === 'git' && c[1] === 'commit' && c[3] === 'fix: flake-timing (FlakeNight Tirion)'));
  assert.ok(calls.some(c => c[0] === 'gh' && c.includes('flakenight/fix-flake-timing')));
  assert.ok(existsSync(join(d, 'gate.json')));
});

test('fixer live fail-closed branches', async () => {
  const cases = [
    [{'git switch': {status: 1}}, /branch create failed/],
    [{tirion: {status: 2, stdout: '', stderr: 'boom'}}, /tirion nonzero/],
    [{'git status': {status: 0, stdout: '  \n'}}, /no diff/],
    [{'git commit': {status: 1}}, /commit failed/],
    [{'git rev-parse': {status: 1, stdout: ''}}, /no tirion sha/],
    [{'git push': {status: 1}}, /branch push failed/],
  ];
  for (const [overrides, reason] of cases) {
    const {exec, calls} = fakeExec(overrides);
    const o = await runFixer({candidate: cand, dir: tmp(), live: true, sha: 'abc123', exec, gateFn: okGate});
    assert.equal(o.pr, false, String(reason));
    assert.match(o.reason, reason);
    assert.ok(!calls.some(c => c[0] === 'gh'), 'no PR attempt when blocked');
  }
});

test('fixer live gate ERROR blocks PR; poll waits for exact analysed SHA', async () => {
  const blocked = fakeExec();
  const o1 = await runFixer({candidate: cand, dir: tmp(), live: true, sha: 'abc123',
    exec: blocked.exec, gateFn: async ({sha}) => ({status: 'ERROR', sha, analysedSha: sha})});
  assert.equal(o1.pr, false);
  assert.match(o1.reason, /blocked: gate not OK/);
  assert.ok(!blocked.calls.some(c => c[0] === 'gh'));

  let polls = 0;
  const polled = fakeExec();
  const o2 = await runFixer({candidate: cand, dir: tmp(), live: true, sha: 'abc123', gatePollMs: 1,
    exec: polled.exec,
    gateFn: async ({sha}) => (++polls < 3
      ? {status: 'ERROR', sha, analysedSha: 'stale'}
      : {status: 'OK', sha, analysedSha: sha})});
  assert.equal(polls, 3);
  assert.equal(o2.pr, true);
});

test('gateStatus exact-SHA OK, mismatch, HTTP error, fetch throw', async () => {
  const seq = bodies => {
    let i = 0;
    return async () => ({ok: true, status: 200, json: async () => bodies[i++]});
  };
  const ok = await gateStatus({projectKey: 'p', token: 't', sha: 'abc',
    fetchImpl: seq([{analyses: [{revision: 'abc'}]},
      {projectStatus: {status: 'OK', conditions: [{metricKey: 'new_coverage'}]}}])});
  assert.equal(ok.status, 'OK');
  assert.equal(ok.analysedSha, 'abc');
  assert.equal(ok.conditions.length, 1);

  const mismatch = await gateStatus({projectKey: 'p', token: 't', sha: 'abc',
    fetchImpl: seq([{analyses: [{revision: 'other'}]}])});
  assert.equal(mismatch.status, 'ERROR');
  assert.match(mismatch.reason, /does not match/);

  const http = await gateStatus({projectKey: 'p', token: 't', sha: 'abc',
    fetchImpl: async () => ({ok: false, status: 503})});
  assert.equal(http.status, 'ERROR');
  assert.match(http.reason, /sonar http 503/);

  const thrown = await gateStatus({projectKey: 'p', token: 't', sha: 'abc',
    fetchImpl: async () => { throw new Error('net down'); }});
  assert.equal(thrown.status, 'ERROR');
  assert.match(thrown.reason, /net down/);

  const issuesErr = await sonarIssues({projectKey: 'p', token: 't',
    fetchImpl: async () => { throw new Error('dns'); }});
  assert.deepEqual(issuesErr, {error: 'dns', issues: []});
});

test('validState/loadState schema-sanitizes untrusted state.json', () => {
  assert.deepEqual(validState(null), {lastCycle: 0, stats: {}});
  assert.deepEqual(validState('secret'), {lastCycle: 0, stats: {}});
  const v = validState({lastCycle: '7; DROP', stats: {
    'flake-timing': {pass: '16', fail: -1, flips: 3.7, last: 'fail'},
    'bad;name': {pass: 1, fail: 1, flips: 1, last: 'pass'},
    other: {pass: 2, fail: 0, flips: 0, last: 'bogus'},
  }});
  assert.equal(v.lastCycle, 0); // non-numeric string coerces to 0, never logged raw
  assert.equal(validState({lastCycle: '7', stats: {}}).lastCycle, 7);
  assert.deepEqual(v.stats['flake-timing'], {pass: 16, fail: 0, flips: 3, last: 'fail'});
  assert.ok(!('bad;name' in v.stats));
  assert.equal(v.stats.other.last, null);

  const d = tmp();
  writeFileSync(join(d, 'state.json'), JSON.stringify({lastCycle: 5, stats: {x: {pass: 3, fail: 1, flips: 1, last: 'pass'}}}));
  assert.equal(loadState(d).lastCycle, 5);
  writeFileSync(join(d, 'state.json'), '{torn');
  assert.deepEqual(loadState(d), {lastCycle: 0, stats: {}});
});

test('classify/score edges', () => {
  assert.equal(classify({pass: 10, fail: 1, flips: 5}), false); // n < 20
  assert.equal(classify({pass: 100, fail: 1, flips: 1}), false); // rate < 2%, flips < 2
  assert.equal(classify({pass: 49, fail: 1, flips: 0}), true); // rate exactly 2%
  assert.equal(classify({pass: 0, fail: 30, flips: 0}), false); // never passes: broken, not flaky
  const s = score(
    {a: {pass: 19, fail: 1, flips: 2}, b: {pass: 19, fail: 1, flips: 2}, c: {pass: 20, fail: 0, flips: 0}},
    {a: true, c: true});
  assert.deepEqual([s.tp, s.fp, s.fn], [1, 1, 1]);
  assert.equal(s.precision, 0.5);
  assert.deepEqual(score({}, {}), {tp: 0, fp: 0, fn: 0, precision: null, recall: null});
});

test('repairTail truncates torn final line only', () => {
  const d = tmp();
  assert.equal(repairTail(d), 0); // no log yet
  runCycle(d, 1, [{name: 'a', status: 'pass'}]);
  assert.equal(repairTail(d), 0); // ends with newline
  appendFileSync(join(d, 'cycles.jsonl'), '{"cycleId":2,"resu');
  assert.ok(repairTail(d) > 0);
  assert.ok(readFileSync(join(d, 'cycles.jsonl'), 'utf8').endsWith('\n'));
  assert.equal(loadState(d).lastCycle, 1);
  // malformed / duplicate / non-integer rows in the log are ignored on load
  appendFileSync(join(d, 'cycles.jsonl'), 'not json\n{"cycleId":1,"results":[]}\n{"cycleId":"x","results":[]}\n');
  assert.equal(loadState(d).lastCycle, 1);
});

test('runSeededCycle executes the seeded suite and checkpoints 12 tests', () => {
  const d = tmp();
  const r = runSeededCycle(d);
  assert.equal(r.aborted, undefined);
  assert.equal(r.cycleId, 1);
  assert.equal(r.skipped, false);
  assert.equal(Object.keys(loadState(d).stats).length, 12);
  const r2 = runSeededCycle(d);
  assert.equal(r2.cycleId, 2);
});

test('unattended: workflow hook, workflow error logged, unsafe dir rejected', async () => {
  const d = tmp();
  let n = 0, workflowCalls = 0;
  const r = await unattended({dir: d, cycles: 2, intervalMs: 1, log: () => {},
    cycleFn: dir => runCycle(dir, ++n, [{name: 'a', status: 'pass'}]) && {cycleId: n},
    workflowFn: async () => { workflowCalls++; }});
  assert.equal(r.completed, 2);
  assert.equal(workflowCalls, 1); // final cycle only (cycleId < 20)
  assert.match(readFileSync(join(d, 'UNATTENDED.log'), 'utf8'), /"event":"complete"/);

  const d2 = tmp();
  let m = 0;
  const rows = [];
  await unattended({dir: d2, cycles: 1, intervalMs: 0, log: row => rows.push(row),
    cycleFn: dir => runCycle(dir, ++m, [{name: 'a', status: 'pass'}]) && {cycleId: m},
    workflowFn: async () => { throw new Error('omega down'); }});
  assert.ok(rows.some(row => row.includes('workflow_error') && row.includes('omega down')));

  await assert.rejects(unattended({dir: '../escape', cycles: 1, log: () => {}}), /unsafe dir/);
});

test('renderReport from checkpointed state; labels sanitized; unsafe dir rejected', () => {
  const d = tmp();
  for (let i = 1; i <= 20; i++) runCycle(d, i, [{name: 'flake-timing', status: i % 5 ? 'pass' : 'fail'}]);
  const labels = join(d, 'labels.json');
  writeFileSync(labels, JSON.stringify({'flake-timing': true, 'bad;name': 'secret'}));
  const out = renderReport(d, labels);
  assert.match(out, /Cycles: 20/);
  assert.match(out, /flake-timing: .*flaky=true/);
  assert.ok(!out.includes('secret'));
  assert.match(renderReport(d, join(d, 'missing.json')), /Morning Report/);
  assert.throws(() => renderReport('../escape'), /unsafe dir/);
});

test('omega model fetch throw / invalid content fall back; parseDecision edges', async () => {
  const cand1 = [{name: 'x', pass: 16, fail: 4, flips: 3}];
  const thrown = await omegaDecision({candidates: cand1, apiKey: 'k',
    fetchFn: async () => { throw Object.assign(new Error('x'), {name: 'TimeoutError'}); }});
  assert.equal(thrown.decision.handOffToTirion, true);
  assert.match(thrown.receipt.reason, /TimeoutError/);

  const invalid = await omegaDecision({candidates: cand1, apiKey: 'k',
    fetchFn: async () => ({ok: true, status: 200,
      json: async () => ({choices: [{message: {content: 'no json here'}}]})})});
  assert.equal(invalid.receipt.live, true);
  assert.equal(invalid.receipt.source, 'fallback');

  assert.equal(parseDecision(''), null);
  assert.equal(parseDecision('{"handOffToTirion":true}'), null);
  const embedded = parseDecision('prefix {"handOffToTirion":false,"reason":"' + 'r'.repeat(400) + '"} suffix');
  assert.equal(embedded.handOffToTirion, false);
  assert.equal(embedded.reason.length, 300);
});

test('cycles.jsonl names allowlisted: __proto__/bad names dropped, no pollution', () => {
  const d = tmp();
  runCycle(d, 1, [{name: '__proto__', status: 'pass'}, {name: 'bad;name', status: 'fail'},
    {name: 'flake-timing', status: 'pass'}, {name: 'x', status: 'bogus'}]);
  const s = loadState(d);
  assert.deepEqual(Object.keys(s.stats), ['flake-timing']);
  assert.equal({}.polluted, undefined);
  assert.equal(Object.prototype.pass, undefined);
});

test('workflow fixer throw is fail-closed and reporter still writes report', async () => {
  const {runWorkflow} = await import('../src/omega-workflow.mjs');
  const d = tmp();
  for (let i = 1; i <= 20; i++) runCycle(d, i, [{name: 'x', status: i % 5 ? 'pass' : 'fail'}]);
  const r = await runWorkflow({dir: d,
    modelFn: async () => ({decision: {handOffToTirion: true, reason: 'r'}, receipt: {live: false}}),
    fixerFn: async () => { throw new Error('unsafe candidate name'); }});
  assert.equal(r.fixer.pr, false);
  assert.match(r.fixer.reason, /unsafe candidate name/);
  assert.ok(existsSync(join(d, 'MORNING-REPORT.md')));
});
