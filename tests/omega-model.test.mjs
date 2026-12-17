import test from 'node:test'; import assert from 'node:assert';
import {omegaDecision, parseDecision} from '../src/omega-model.mjs';
const cand = [{name: 'x', pass: 16, fail: 4, flips: 3}];
test('parseDecision validates shape', () => {
  assert.deepEqual(parseDecision('{"handOffToTirion":true,"reason":"r"}'),
    {handOffToTirion: true, reason: 'r'});
  assert.equal(parseDecision('nope'), null);
  assert.equal(parseDecision('{"handOffToTirion":"yes","reason":"r"}'), null);
});
test('no key -> deterministic fallback, not live', async () => {
  const r = await omegaDecision({candidates: cand, apiKey: ''});
  assert.equal(r.decision.handOffToTirion, true); assert.equal(r.receipt.live, false);
});
test('live model decision + receipt, no key leaked', async () => {
  const fetchFn = async (url, opts) => {
    assert.match(url, /tokenfactory\.nebius\.com/);
    assert.equal(JSON.parse(opts.body).model, 'zai-org/GLM-5.3-Flash');
    return {ok: true, status: 200, json: async () => ({id: 'chatcmpl-1',
      model: 'zai-org/GLM-5.3-Flash', usage: {total_tokens: 42},
      choices: [{message: {content: '{"handOffToTirion":false,"reason":"wait"}'}}]})};
  };
  const r = await omegaDecision({candidates: cand, apiKey: 'test-key', fetchFn});
  assert.equal(r.decision.handOffToTirion, false);
  assert.equal(r.receipt.live, true); assert.equal(r.receipt.usage.total_tokens, 42);
  assert.ok(!JSON.stringify(r).includes('test-key'));
});
test('unbounded hand-off with zero candidates -> fallback', async () => {
  const fetchFn = async () => ({ok: true, status: 200, json: async () => ({
    choices: [{message: {content: '{"handOffToTirion":true,"reason":"go"}'}}]})});
  const r = await omegaDecision({candidates: [], apiKey: 'k', fetchFn});
  assert.equal(r.decision.handOffToTirion, false);
});
test('HTTP error -> fallback', async () => {
  const fetchFn = async () => ({ok: false, status: 401, json: async () => ({})});
  const r = await omegaDecision({candidates: cand, apiKey: 'k', fetchFn});
  assert.equal(r.decision.handOffToTirion, true); assert.equal(r.receipt.status, 401);
});
