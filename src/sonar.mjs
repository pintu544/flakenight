// SonarQube Cloud gate: fail-closed. The analysed revision must match the
// requested SHA exactly, otherwise the verdict is ERROR (no PR).
export async function gateStatus({projectKey, token, sha, fetchImpl = fetch, timeoutMs = 15000} = {}) {
  if (!token) return {status: 'ERROR', reason: 'no SONAR_TOKEN', sha, analysedSha: null};
  const headers = {Authorization: `Basic ${Buffer.from(token + ':').toString('base64')}`};
  const get = async path => {
    const r = await fetchImpl(`https://sonarcloud.io${path}`, {headers, signal: AbortSignal.timeout(timeoutMs)});
    if (!r.ok) throw new Error(`sonar http ${r.status}`);
    return r.json();
  };
  try {
    const analyses = await get(`/api/project_analyses/search?project=${encodeURIComponent(projectKey)}&ps=1`);
    const analysedSha = analyses?.analyses?.[0]?.revision || null;
    if (!analysedSha || analysedSha !== sha) {
      return {status: 'ERROR', reason: 'analysed revision does not match requested SHA', sha, analysedSha};
    }
    const j = await get(`/api/qualitygates/project_status?projectKey=${encodeURIComponent(projectKey)}`);
    return {status: j?.projectStatus?.status || 'ERROR', sha, analysedSha,
      conditions: j?.projectStatus?.conditions || []};
  } catch (e) {
    return {status: 'ERROR', reason: String(e.message || e), sha, analysedSha: null};
  }
}
export function gateAllowsPR(gate, sha) {
  return gate?.status === 'OK' && gate.sha === sha && gate.analysedSha === sha;
}
export async function sonarIssues({projectKey, token, fetchImpl = fetch} = {}) {
  if (!token) return {error: 'no SONAR_TOKEN', issues: []};
  try {
    const r = await fetchImpl(
      `https://sonarcloud.io/api/issues/search?componentKeys=${encodeURIComponent(projectKey)}&resolved=false&ps=20`,
      {headers: {Authorization: `Basic ${Buffer.from(token + ':').toString('base64')}`},
       signal: AbortSignal.timeout(15000)});
    if (!r.ok) return {error: `sonar http ${r.status}`, issues: []};
    const j = await r.json();
    return {issues: (j.issues || []).map(i => ({key: i.key, rule: i.rule, severity: i.severity, message: i.message}))};
  } catch (e) { return {error: String(e.message || e), issues: []}; }
}
