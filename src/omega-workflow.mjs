// Omega workflow via @future-agi/omega-core SDK: Runner -> Analyst ->
// Fixer -> Reporter as explicit toolSteps run by createOmega().runWorkflow.
// Analyst is blind to labels; bounded decisions logged to decisions.jsonl.
import {appendFileSync,mkdirSync,writeFileSync} from 'node:fs';
import {createOmega,defineWorkflow,toolStep} from '@future-agi/omega-core';
import {loadState,classify} from './runner.mjs';
import {runFixer} from './fixer.mjs';
import {omegaDecision} from './omega-model.mjs';
export const STEPS=['runner','analyst','fixer','reporter'];
export function analyst(state){
  const ranked=Object.entries(state.stats).map(([name,s])=>({name,...s,flaky:classify(s),failRate:s.pass+s.fail?s.fail/(s.pass+s.fail):0}))
    .sort((a,b)=>b.flips-a.flips||b.failRate-a.failRate);
  const candidates=ranked.filter(r=>r.flaky);
  return {ranked,candidates,decision:{rerunFollowUp:candidates.length>0,handOffToTirion:candidates.length>0,reason:candidates.length?`${candidates.length} flaky by frozen rule`:'none flaky yet'}};
}
const tool=(name,description,execute)=>({name,description,mutating:true,
  inputSchema:{type:'object',properties:{dir:{type:'string'}},additionalProperties:true},execute});
export function buildOmegaWorkflow({dir='runs/local',fixerFn=runFixer,modelFn=omegaDecision,live=false}={}){
  const ctx={};
  const steps=[
    toolStep('runner',tool('flakenight_runner','Load checkpointed runner cycles',()=>{
      mkdirSync(dir,{recursive:true});ctx.state=loadState(dir);
      return {cycles:ctx.state.lastCycle,tests:Object.keys(ctx.state.stats).length};
    })),
    toolStep('analyst',tool('flakenight_analyst','Rank flakes blind to labels, bounded model decision',async()=>{
      const a=analyst(ctx.state);const m=await modelFn({candidates:a.candidates,ranked:a.ranked});
      a.decision={...a.decision,...m.decision};ctx.analysis=a;
      appendFileSync(`${dir}/decisions.jsonl`,JSON.stringify({ts:new Date().toISOString(),step:'analyst',...a.decision,candidates:a.candidates.map(c=>c.name),model:m.receipt})+'\n');
      writeFileSync(`${dir}/memory.json`,JSON.stringify({updated:new Date().toISOString(),history:a.ranked},null,2));
      return {candidates:a.candidates.map(c=>c.name),decision:a.decision};
    })),
    toolStep('fixer',tool('flakenight_fixer','Hand candidate to Tirion fixer, Sonar gate fail-closed',async()=>{
      const a=ctx.analysis;ctx.fixer=null;
      if(a.decision.handOffToTirion){try{ctx.fixer=await fixerFn({candidate:a.candidates[0],dir,live});}
        catch(e){ctx.fixer={pr:false,reason:e.message==='unsafe candidate name'?'unsafe candidate name (fail-closed)':'fixer error (fail-closed)'};}}
      return {fixer:ctx.fixer};
    })),
    toolStep('reporter',tool('flakenight_reporter','Write honest MORNING-REPORT.md',()=>{
      const a=ctx.analysis,state=ctx.state;
      const report={cycles:state.lastCycle,ranked:a.ranked,decision:a.decision,fixer:ctx.fixer,
        honestFailures:a.ranked.filter(r=>r.fail>0).map(r=>r.name)};
      writeFileSync(`${dir}/MORNING-REPORT.md`,`# Morning Report\nCycles: ${report.cycles}\nDecision: ${JSON.stringify(a.decision)}\nFixer: ${JSON.stringify(ctx.fixer)}\nHonest failures: ${report.honestFailures.join(', ')||'none'}\n`+
        a.ranked.map(r=>`- ${r.name}: pass=${r.pass} fail=${r.fail} flips=${r.flips} flaky=${r.flaky}`).join('\n')+'\n');
      ctx.report=report;return report;
    })),
  ];
  return {workflow:defineWorkflow({id:'flakenight',name:'FlakeNight',steps}),ctx};
}
export async function runWorkflow(opts={}){
  const {workflow,ctx}=buildOmegaWorkflow(opts);
  const out=await createOmega().runWorkflow(workflow,{dir:opts.dir||'runs/local'});
  if(out.status!=='succeeded')throw new Error(`Omega workflow ${out.status}`);
  return {...ctx.report,omega:{runId:out.id,status:out.status,
    steps:out.steps.filter(s=>STEPS.includes(s.nodeId)).map(s=>({id:s.nodeId,status:s.status}))}};
}
if(import.meta.url===`file://${process.argv[1]}`){console.log(JSON.stringify(await runWorkflow({dir:process.argv[2]||'runs/local'}),null,2));}
