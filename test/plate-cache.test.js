import { it } from 'node:test';
import assert from 'node:assert/strict';
import { createPlateCache } from '../client/src/utils/plateCache.js';

it('preloads after the first plate, prioritizes clicks and reuses the loaded file', async t => {
  const calls = [];
  let reads = 0, stopped = false;
  const worker = {
    postMessage({ index }) { calls.push(index); },
    terminate() { stopped = true; }
  };
  const reply = index => worker.onmessage({ data: {
    index, arrays: { position: new Float32Array([index, 0, 0]) },
    userData: { previewOptions: [0, 1, 2, 3] }
  } });
  const cache = createPlateCache(async () => ++reads, () => worker);
  t.after(() => cache.dispose());
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const first = cache.get(0);
  await Promise.resolve();
  assert.deepEqual(calls, [0]);
  reply(0);
  await first;
  t.mock.timers.tick(20);
  assert.deepEqual(calls, [0, 1]);
  const fourth = cache.get(3);
  assert.equal(cache.get(3), fourth);
  reply(1);
  t.mock.timers.tick(20);
  assert.deepEqual(calls, [0, 1, 3]);
  reply(3);
  assert.equal((await fourth).attributes.position.getX(0), 3);
  t.mock.timers.tick(20);
  reply(2);
  assert.equal(stopped, true);
  assert.equal(await cache.get(0), await first);
  assert.deepEqual(calls, [0, 1, 3, 2]);
  assert.equal(reads, 1);
});

it('cancels the worker and pending requests on close', async () => {
  let stopped = false;
  const cache = createPlateCache(async () => new ArrayBuffer(1), () => ({
    postMessage() {}, terminate() { stopped = true; }
  }));
  const first = cache.get(0);
  await Promise.resolve();
  cache.dispose();
  await assert.rejects(first, { name: 'AbortError' });
  assert.equal(stopped, true);
});
