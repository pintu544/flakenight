// Tirion fixer slice: Omega decision -> Tirion headless branch -> Sonar gate -> PR only if OK.
// Dry-run by default; live requires FLAKENIGHT_LIVE=1. Human merges, never auto-merge.
import {spawnSync} from 'node:child_process';
import {writeFileSync,mkdirSync} from 'node:fs';
import {gateStatus,gateAllowsPR} from './sonar.mjs';
export function fixerPrompt(candidate){return `Fix flaky test "${candidate.name}" (pass=${candidate.pass} fail=${candidate.fail} flips=${candidate.flips}). Smallest change, add regression test, do not weaken assertions. Report files changed.`;}
export async function runFixer({candidate,dir='runs/local',live=process.env.FLAKENIGHT_LIVE==='1',sha='HEAD',exec=spawnSync,gateFn=gateStatus}={}){
  mkdirSync(dir,{recursive:true});
  const branch=`flakenight/fix-${candidate.name.replace(/[^a-z0-9-]/gi,'-')}`;
  let tirion={skipped:!live,branch};
  if(live){
    const r=exec('tirion',['--prompt',fixerPrompt(candidate)],{encoding:'utf8',timeout:600000,input:'',env:process.env});
    tirion={branch,status:r.status,stdout:(r.stdout||'').slice(-2000),stderr:(r.stderr||'').slice(-2000)};
    if(r.status!==0){const out={candidate:candidate.name,tirion,pr:false,reason:'tirion nonzero'};writeFileSync(`${dir}/gate.json`,JSON.stringify(out,null,2));return out;}
  }
  const gate=await gateFn({projectKey:process.env.SONAR_PROJECT_KEY||'pintu544_flakenight',token:process.env.SONAR_TOKEN,sha});
  const pr=live&&gateAllowsPR(gate,sha);
  const out={candidate:candidate.name,tirion,gate,pr,reason:pr?'gate OK, PR allowed (human merges)':'blocked: gate not OK for exact SHA (fail-closed)'};
  writeFileSync(`${dir}/gate.json`,JSON.stringify(out,null,2));
  return out;
}
if(import.meta.url===`file://${process.argv[1]}`){console.log(await runFixer({candidate:JSON.parse(process.argv[2]||'{"name":"flake-timing","pass":16,"fail":4,"flips":3}')}));}
