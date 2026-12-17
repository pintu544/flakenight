// Tirion fixer: Omega decision -> Tirion headless on a branch -> Sonar gate
// (exact analysed SHA) -> PR only if OK. Dry-run default; live needs
// FLAKENIGHT_LIVE=1. Human merges, never auto-merge.
import {spawnSync} from 'node:child_process';
import {writeFileSync, mkdirSync} from 'node:fs';
import {gateStatus, gateAllowsPR} from './sonar.mjs';

export function fixerPrompt(candidate) { const safeName=String(candidate.name).replace(/[^a-z0-9-]/gi,'-');
  return `Fix flaky test "${safeName}" (pass=${candidate.pass} fail=${candidate.fail} flips=${candidate.flips}). ` +
    'Smallest change, add regression test, do not weaken assertions. Report files changed.';
}
export function headSha(exec = spawnSync) {
  const r = exec('git', ['rev-parse', 'HEAD'], {encoding: 'utf8', input: ''});
  return r.status === 0 ? (r.stdout || '').trim() : null;
}
export async function runFixer({candidate, dir = 'runs/local',
  live = process.env.FLAKENIGHT_LIVE === '1', sha, exec = spawnSync, gateFn = gateStatus} = {}) {
  const safeName=String(candidate.name).replace(/[^a-z0-9-]/gi,'-'); if(String(dir).includes('..')||!/^[A-Za-z0-9/_.-]+$/.test(String(dir)))throw new Error('unsafe dir');
  mkdirSync(dir, {recursive: true});
  const branch = `flakenight/fix-${safeName}`;
  const resolvedSha = sha || headSha(exec);
  let tirion = {skipped: !live, branch};
  const finish = out => { writeFileSync(`${dir}/gate.json`, JSON.stringify(out, null, 2)); return out; };
  if (live) {
    const sw = exec('git', ['switch', '-c', branch], {encoding: 'utf8', input: ''});
    if (sw.status !== 0) return finish({candidate: safeName, tirion, pr: false, reason: 'branch create failed'});
    const r = exec(process.env.TIRION_BIN || 'tirion',
      ['--build-provider-profile', 'vercel', '--build-base-model',
       process.env.TIRION_MODEL || 'alibaba/qwen-3-32b', '--mode', 'build',
       '--prompt', fixerPrompt(candidate)],
      {encoding: 'utf8', timeout: 600000, input: '', env: process.env});
    tirion = {branch, status: r.status, stdout: (r.stdout || '').slice(-2000), stderr: (r.stderr || '').slice(-2000)};
    if (r.status !== 0) return finish({candidate: safeName, tirion, pr: false, reason: 'tirion nonzero'});
    const diff = exec('git', ['status', '--porcelain'], {encoding: 'utf8', input: ''});
    if (!(diff.stdout || '').trim()) return finish({candidate: safeName, tirion, pr: false, reason: 'no diff from tirion'});
    exec('git', ['add', 'src', 'tests'], {encoding: 'utf8', input: ''});
    const cm = exec('git', ['commit', '-m', `fix: ${safeName} (FlakeNight Tirion)`], {encoding: 'utf8', input: ''});
    if (cm.status !== 0) return finish({candidate: safeName, tirion, pr: false, reason: 'commit failed'});
    tirion.sha = headSha(exec);
  }
  let gateSha = live ? tirion.sha : resolvedSha;
  if (live && !gateSha) return finish({candidate: safeName, tirion, pr: false, reason: 'no tirion sha, fail-closed'});
  if (live) { const push0 = exec('git', ['push', '-u', 'origin', branch], {encoding:'utf8', input:''});
    if (push0.status !== 0) return finish({candidate: safeName, tirion, pr:false, reason:'branch push failed'}); }
  let gate;
  for (let attempt=0; attempt<(live?30:1); attempt++) {
    gate = await gateFn({projectKey: process.env.SONAR_PROJECT_KEY || 'pintu544_flakenight',
    token: process.env.SONAR_TOKEN, sha: gateSha});
    if (!live || gate.analysedSha === gateSha) break;
    await new Promise(r => setTimeout(r, 20000));
  }
  let pr = false, prUrl = null;
  if (live && gateAllowsPR(gate, gateSha)) {
    const push = exec('git', ['push', '-u', 'origin', branch], {encoding: 'utf8', input: ''});
    if (push.status === 0) {
      const gh = exec('gh', ['pr', 'create', '--base', 'main', '--head', branch,
        '--title', `fix: ${safeName}`, '--body', 'FlakeNight automated fix. Sonar gate OK on exact SHA. Human merges.'],
        {encoding: 'utf8', input: ''});
      pr = gh.status === 0;
      prUrl = pr ? (gh.stdout || '').trim() : null;
    }
  }
  return finish({candidate: safeName, sha: resolvedSha, tirion, gate, pr, prUrl,
    reason: pr ? 'gate OK, PR opened (human merges)' : live ? 'blocked: gate not OK for exact analysed SHA (fail-closed)' : 'dry-run: no PR'});
}
if (import.meta.url === `file://${process.argv[1]}`) {
  console.log(await runFixer({candidate: JSON.parse(process.argv[2] || '{"name":"flake-timing","pass":16,"fail":4,"flips":3}')}));
}
