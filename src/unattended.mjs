// Unattended pacing: target total cycles (resume finishes remainder, not
// another full count). 76 cycles x 5min = >6h wall incl. pacing gaps.
// Usage: CYCLES=76 INTERVAL_MS=300000 node src/unattended.mjs runs/proof < /dev/null
import {appendFileSync, mkdirSync} from 'node:fs';
import {runSeededCycle, loadState, safeDir} from './runner.mjs';
export async function unattended({dir='runs/local', cycles=+(process.env.CYCLES||76),
  intervalMs=+(process.env.INTERVAL_MS||300000), cycleFn=runSeededCycle,
  sleep=ms=>new Promise(r=>setTimeout(r,ms)), log=console.log, workflowFn=null}={}) {
  dir=safeDir(dir); mkdirSync(dir,{recursive:true});
  const started=Date.now(); let stopped=false, wake=null;
  const onTerm=()=>{stopped=true; wake?.();};
  process.once('SIGTERM',onTerm); process.once('SIGINT',onTerm);
  const emit=row=>{appendFileSync(`${dir}/UNATTENDED.log`,JSON.stringify(row)+'\n');log(JSON.stringify(row));};
  emit({ts:new Date().toISOString(),event:'start',pid:process.pid,fromCycle:loadState(dir).lastCycle,target:cycles});
  const done=[];
  try{
    for(;;){if(stopped||loadState(dir).lastCycle>=cycles)break;
      const r=cycleFn(dir);
      const last=loadState(dir).lastCycle>=cycles;
      const row={ts:new Date().toISOString(),cycleId:r.cycleId,skipped:!!r.skipped,
        elapsedMs:Date.now()-started,
        wait_reason:last?'final cycle':`pacing ${intervalMs}ms between rerun cycles`};
      emit(row); done.push(row);
      if(workflowFn && !stopped && ((r.cycleId>=20 && r.cycleId%10===0)||last)){try{await workflowFn({dir,live:false})}catch(e){emit({ts:new Date().toISOString(),event:'workflow_error',error:String(e.message||e)})}}
      if(!last && intervalMs>0 && !stopped)
        await Promise.race([sleep(intervalMs),new Promise(r=>wake=r)]);
    }
  } finally { process.off('SIGTERM',onTerm); process.off('SIGINT',onTerm); }
  emit({ts:new Date().toISOString(),event:stopped?'stop':'complete',elapsedMs:Date.now()-started,lastCycle:loadState(dir).lastCycle});
  return {completed:done.length,stopped,elapsedMs:Date.now()-started};
}
if(import.meta.url===`file://${process.argv[1]}`){
  const {runWorkflow}=await import('./omega-workflow.mjs');
  console.log(await unattended({dir:process.argv[2]||'runs/local',workflowFn:runWorkflow}));
}
