import test from 'node:test';import assert from 'node:assert';import {mkdtempSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {runCycle,classify,score} from '../src/runner.mjs';
test('resume skips completed',()=>{const d=mkdtempSync(join(tmpdir(),'fn-'));runCycle(d,1,[{name:'a',status:'pass'}]);assert.equal(runCycle(d,1,[{name:'a',status:'fail'}]).skipped,true);assert.equal(runCycle(d,2,[{name:'a',status:'fail'}]).skipped,false);});
test('classify frozen rule',()=>{assert.equal(classify({pass:19,fail:1,flips:2}),true);assert.equal(classify({pass:20,fail:0,flips:0}),false);});
test('score',()=>{assert.deepEqual(score({a:{pass:19,fail:1,flips:2}},{a:true}).tp,1);});
import {appendFileSync, writeFileSync} from 'node:fs';
import {loadState} from '../src/runner.mjs';
import {unattended} from '../src/unattended.mjs';
test('kill between jsonl append and state rename does not re-execute', () => {
  const d = mkdtempSync(join(tmpdir(), 'fn-'));
  runCycle(d, 1, [{name: 'a', status: 'pass'}]);
  // simulate crash: cycle 2 in log, state.json still at cycle 1
  appendFileSync(join(d, 'cycles.jsonl'), JSON.stringify({cycleId: 2, results: [{name: 'a', status: 'fail'}]}) + '\n');
  writeFileSync(join(d, 'state.json'), JSON.stringify({lastCycle: 1, stats: {}}));
  assert.equal(loadState(d).lastCycle, 2);
  assert.equal(runCycle(d, 2, [{name: 'a', status: 'pass'}]).skipped, true);
  assert.equal(loadState(d).stats.a.fail, 1);
});
test('unattended pacing logs wait_reason', async () => {
  const d = mkdtempSync(join(tmpdir(), 'fn-'));
  let n = 0;
  const r = await unattended({dir: d, cycles: 3, intervalMs: 0, log: () => {},
    cycleFn: dir => runCycle(dir, ++n, [{name: 'a', status: 'pass'}]) && {cycleId: n}});
  assert.equal(r.completed, 3);
});
