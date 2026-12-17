import test from 'node:test';import assert from 'node:assert';
import {mkdtempSync,readFileSync,existsSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {runCycle} from '../src/runner.mjs';import {analyst,runWorkflow,STEPS} from '../src/omega-workflow.mjs';
import {runFixer,fixerPrompt} from '../src/fixer.mjs';import {gateStatus,gateAllowsPR} from '../src/sonar.mjs';
test('steps order',()=>assert.deepEqual(STEPS,['runner','analyst','fixer','reporter']));
test('analyst blind + decision',()=>{const a=analyst({stats:{x:{pass:16,fail:4,flips:3},y:{pass:20,fail:0,flips:0}}});assert.equal(a.candidates[0].name,'x');assert.equal(a.decision.handOffToTirion,true);});
test('workflow writes decision/memory/report, fixer blocked fail-closed',async()=>{const d=mkdtempSync(join(tmpdir(),'fn-'));for(let i=1;i<=20;i++)runCycle(d,i,[{name:'x',status:i%5?'pass':'fail'}]);const r=await runWorkflow({dir:d,labels:{x:true}});assert.equal(r.fixer.pr,false);assert.ok(existsSync(join(d,'decisions.jsonl')));assert.ok(existsSync(join(d,'memory.json')));assert.match(readFileSync(join(d,'MORNING-REPORT.md'),'utf8'),/Honest failures/);});
test('gate fail-closed no token / ERROR / sha mismatch',async()=>{assert.equal((await gateStatus({projectKey:'p'})).status,'ERROR');assert.equal(gateAllowsPR({status:'OK',sha:'a'},'b'),false);assert.equal(gateAllowsPR({status:'OK',sha:'a'},'a'),true);});
test('fixer dry-run no PR, prompt bounded',async()=>{assert.match(fixerPrompt({name:'x',pass:1,fail:1,flips:2}),/do not weaken/);const d=mkdtempSync(join(tmpdir(),'fn-'));const o=await runFixer({candidate:{name:'x',pass:16,fail:4,flips:3},dir:d,live:false});assert.equal(o.pr,false);assert.ok(existsSync(join(d,'gate.json')));});
