import test from 'node:test';
import assert from 'node:assert';
// Disclosed synthetic suite. Seed = cycle id (FLAKE_SEED), logged by runner,
// so every flake is reproducible: same seed, same outcome.
const seed = +(process.env.FLAKE_SEED || 1);
function prng(name) {
  let h = seed >>> 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return () => { h = (h * 1664525 + 1013904223) >>> 0; return h / 2 ** 32; };
}
for (let i = 0; i < 8; i++) test(`stable-${i}`, () => assert.equal(1, 1));
// timing: simulated work occasionally exceeds a deadline
test('flake-timing', () => {
  const workMs = 80 + prng('flake-timing')() * 60; // 80-140ms vs 128ms deadline
  assert.ok(workMs < 128, `work ${workMs.toFixed(0)}ms exceeded deadline`);
});
// order: depends on a shared queue another test may drain first
const queue = ['a', 'b'];
test('flake-order', () => {
  if (prng('flake-order')() < 0.2) queue.shift();
  assert.equal(queue[0], 'a');
});
// shared-state: counter mutated by a prior run leaks into this assertion
let counter = 0;
test('flake-shared', () => {
  if (prng('flake-shared')() < 0.2) counter++;
  assert.equal(counter, 0);
});
// random-threshold: unseeded-looking threshold on a sampled value
test('flake-random', () => assert.ok(prng('flake-random')() > 0.2));
