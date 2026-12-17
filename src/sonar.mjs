// SonarQube Cloud gate: fail-closed. ERROR/timeout/5xx/429/no-token => no PR.
export async function gateStatus({projectKey, token, sha, fetchImpl=fetch, timeoutMs=15000}={}){
  if(!token) return {status:'ERROR',reason:'no SONAR_TOKEN',sha};
  const url=`https://sonarcloud.io/api/qualitygates/project_status?projectKey=${encodeURIComponent(projectKey)}`;
  try{
    const r=await fetchImpl(url,{headers:{Authorization:`Basic ${Buffer.from(token+':').toString('base64')}`},signal:AbortSignal.timeout(timeoutMs)});
    if(!r.ok) return {status:'ERROR',reason:`sonar http ${r.status}`,sha};
    const j=await r.json(); const s=j?.projectStatus?.status||'ERROR';
    return {status:s,sha,conditions:j?.projectStatus?.conditions||[]};
  }catch(e){return {status:'ERROR',reason:String(e.message||e),sha};}
}
export function gateAllowsPR(gate,sha){return gate?.status==='OK'&&gate.sha===sha;}
