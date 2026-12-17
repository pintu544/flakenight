// Omega analyst model adapter: Nebius Token Factory (OpenAI-compatible).
// Bounded decision only; deterministic fallback on no-key/error/invalid JSON.
// Key from env NEBIUS_API_KEY, never logged. Model deprecates on Nebius
// Serverless 2026-12-21 (replacement zai-org/GLM-5.3-Flash) — env override.
export const OMEGA_MODEL = process.env.OMEGA_MODEL || 'zai-org/GLM-5.3-Flash';
export const OMEGA_ENDPOINT = process.env.OMEGA_ENDPOINT ||
  'https://api.tokenfactory.nebius.com/v1/chat/completions';

export function parseDecision(text) {
  const t=String(text||'');const a=t.indexOf('{'),b=t.lastIndexOf('}');
  if (a<0||b<=a) return null;
  try {
    const d = JSON.parse(t.slice(a,b+1));
    if (typeof d.handOffToTirion !== 'boolean' || typeof d.reason !== 'string') return null;
    return {handOffToTirion: d.handOffToTirion, reason: d.reason.slice(0, 300)};
  } catch { return null; }
}

export async function omegaDecision({candidates = [], ranked = [],
  apiKey = process.env.NEBIUS_API_KEY, fetchFn = fetch, model = OMEGA_MODEL,
  timeoutMs = 30000} = {}) {
  const fallback = {handOffToTirion: candidates.length > 0,
    reason: candidates.length ? `${candidates.length} flaky by frozen rule` : 'none flaky yet'};
  if (!apiKey) return {decision: fallback, receipt: {model, live: false, reason: 'no NEBIUS_API_KEY', source:'fallback'}};
  const prompt = 'You are FlakeNight analyst, blind to labels. Frozen rule already ' +
    'classified flakes. Reply ONLY JSON {"handOffToTirion":boolean,"reason":string}. ' +
    `Candidates: ${JSON.stringify(candidates.map((c,i) => ({id:'t'+i, pass: c.pass, fail: c.fail, flips: c.flips})))}. ` +
    `Ranked: ${JSON.stringify(ranked.slice(0, 12).map((r,i) => ({id:'t'+i, pass: r.pass, fail: r.fail, flips: r.flips})))}`;
  try {
    const res = await fetchFn(OMEGA_ENDPOINT, {
      method: 'POST',
      headers: {Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json'},
      body: JSON.stringify({model, max_tokens: 800, temperature: 0,
        messages: [{role: 'user', content: prompt}]}),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) return {decision: fallback,
      receipt: {model, live: false, status: res.status, reason: 'model HTTP error, fallback', source:'fallback'}};
    const text = body.choices?.[0]?.message?.content || '';
    const parsed = parseDecision(text);
    // Bounded: model may not invent a hand-off with zero candidates.
    if (!parsed || (parsed.handOffToTirion && !candidates.length))
      return {decision: fallback, receipt: {model, live: true, status: res.status,
        usage: body.usage || null, reason: 'invalid/unbounded model decision, fallback', source:'fallback'}};
    return {decision: parsed, receipt: {model: body.model || model, live: true,
      status: res.status, usage: body.usage || null, id: body.id || null, source:'model'}};
  } catch (e) {
    return {decision: fallback, receipt: {model, live: false, reason: `model error: ${e.name}`, source:'fallback'}};
  }
}
