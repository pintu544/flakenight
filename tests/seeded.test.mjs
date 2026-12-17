import test from 'node:test';import assert from 'node:assert';
for(let i=0;i<8;i++)test(`stable-${i}`,()=>assert.equal(1,1));
// labelled flakes (disclosed): timing/order/shared/random
test('flake-timing',()=>assert.ok(Math.random()>0.2));
test('flake-order',()=>assert.ok(Math.random()>0.2));
test('flake-shared',()=>assert.ok(Math.random()>0.2));
test('flake-random',()=>assert.ok(Math.random()>0.2));
