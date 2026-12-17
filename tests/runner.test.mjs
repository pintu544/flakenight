import test from 'node:test';import assert from 'node:assert';import {mkdtempSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {runCycle,classify,score} from '../src/runner.mjs';
test('resume skips completed',()=>{const d=mkdtempSync(join(tmpdir(),'fn-'));runCycle(d,1,[{name:'a',status:'pass'}]);assert.equal(runCycle(d,1,[{name:'a',status:'fail'}]).skipped,true);assert.equal(runCycle(d,2,[{name:'a',status:'fail'}]).skipped,false);});
test('classify frozen rule',()=>{assert.equal(classify({pass:19,fail:1,flips:2}),true);assert.equal(classify({pass:20,fail:0,flips:0}),false);});
test('score',()=>{assert.deepEqual(score({a:{pass:19,fail:1,flips:2}},{a:true}).tp,1);});
