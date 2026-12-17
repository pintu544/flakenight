// Omega workflow: Runner -> Analyst -> Fixer -> Reporter as explicit steps.
// Analyst is blind to labels; bounded decisions logged to decisions.jsonl.
import {appendFileSync,mkdirSync,writeFileSync} from 'node:fs';
import {loadState,classify,score} from './runner.mjs';
import {runFixer} from './fixer.mjs';
import {omegaDecision} from './omega-model.mjs';
export const STEPS=['runner','analyst','fixer','reporter'];
export function analyst(state){
  const ranked=Object.entries(state.stats).map(([name,s])=>({name,...s,flaky:classify(s),failRate:s.pass+s.fail?s.fail/(s.pass+s.fail):0}))
    .sort((a,b)=>b.flips-a.flips||b.failRate-a.failRate);
  const candidates=ranked.filter(r=>r.flaky);
  return {ranked,candidates,decision:{rerunFollowUp:candidates.length>0,handOffToTirion:candidates.length>0,reason:candidates.length?`${candidates.length} flaky by frozen rule`:'none flaky yet'}};
}
export async function runWorkflow({dir='runs/local',labels={},fixerFn=runFixer,modelFn=omegaDecision}={}){
  mkdirSync(dir,{recursive:true});
  const state=loadState(dir); // runner step output (cycles already checkpointed)
  const a=analyst(state);
  const m=await modelFn({candidates:a.candidates,ranked:a.ranked});
  a.decision={...a.decision,...m.decision};
  appendFileSync(`${dir}/decisions.jsonl`,JSON.stringify({ts:new Date().toISOString(),step:'analyst',...a.decision,candidates:a.candidates.map(c=>c.name),model:m.receipt})+'\n');
  // omega-memory: per-test flake history snapshot
  writeFileSync(`${dir}/memory.json`,JSON.stringify({updated:new Date().toISOString(),history:a.ranked},null,2));
  let fixer=null;
  if(a.decision.handOffToTirion) fixer=await fixerFn({candidate:a.candidates[0],dir});
  const report={cycles:state.lastCycle,score:score(state.stats,labels),ranked:a.ranked,decision:a.decision,fixer,
    honestFailures:a.ranked.filter(r=>r.fail>0).map(r=>r.name)};
  writeFileSync(`${dir}/MORNING-REPORT.md`,`# Morning Report\nCycles: ${report.cycles}\nScore: ${JSON.stringify(report.score)}\nDecision: ${JSON.stringify(a.decision)}\nFixer: ${JSON.stringify(fixer)}\nHonest failures: ${report.honestFailures.join(', ')||'none'}\n`+
    a.ranked.map(r=>`- ${r.name}: pass=${r.pass} fail=${r.fail} flips=${r.flips} flaky=${r.flaky}`).join('\n')+'\n');
  return report;
}
if(import.meta.url===`file://${process.argv[1]}`){let labels={};try{labels=JSON.parse((await import('node:fs')).readFileSync('tests/labels.json','utf8'))}catch{}console.log(JSON.stringify(await runWorkflow({dir:process.argv[2]||'runs/local',labels}),null,2));}
