import { BufferGeometry, BufferAttribute } from 'three';
import { parse3MF } from './threeUtils.js';

const LIMIT = 96 * 1024 * 1024;

// One session per open file. Only one plate is built at a time so an
// explicit selection can jump ahead of all remaining speculative work.
export function createPlateCache(read, makeWorker = () =>
  new Worker(new URL('./plate.worker.js', import.meta.url), { type: 'module' })) {
  const controller = new AbortController();
  const cache = new Map();
  const attempted = new Set();
  const requests = new Map();
  let worker, source, busy = false, count = 0, bytes = 0, timer;
  let fallback = false, full = false;

  function stopWorker() {
    worker?.terminate();
    worker = null;
  }

  function finish(index, geometry, error) {
    if (controller.signal.aborted) return;
    busy = false;
    const pending = requests.get(index);
    requests.delete(index);
    attempted.add(index);
    if (geometry) {
      count = geometry.userData.previewOptions.length;
      const size = Object.values(geometry.attributes).reduce((n, a) => n + a.array.byteLength, 0);
      if (bytes + size > LIMIT) full = true;
      if (count > 1 && size <= LIMIT) {
        while (bytes + size > LIMIT && cache.size && pending) {
          const key = cache.keys().next().value;
          bytes -= cache.get(key).size;
          cache.delete(key);
        }
        if (bytes + size <= LIMIT) {
          cache.set(index, { geometry, size });
          bytes += size;
        }
      }
      pending?.resolve(geometry);
    } else {
      pending?.reject(error);
    }
    if (!requests.size && (attempted.size >= count || full || bytes >= LIMIT)) stopWorker();
    timer = setTimeout(pump, 20);
  }

  async function pump() {
    if (busy || controller.signal.aborted) return;
    let index = requests.keys().next().value;
    if (index === undefined) {
      if (!worker || full || bytes >= LIMIT) return;
      index = 0;
      while (index < count && attempted.has(index)) index++;
      if (index >= count) return;
    }
    busy = true;
    try {
      source ??= await read(controller.signal);
      if (controller.signal.aborted) return;
      if (!worker && !fallback) {
        try {
          worker = makeWorker();
        } catch { fallback = true; }
        if (worker) {
          worker.onmessage = ({ data }) => {
            if (data.error) {
              // Some slicers emit XML accepted only by the browser parser.
              stopWorker();
              fallback = true;
              busy = false;
              pump();
              return;
            }
            const geometry = new BufferGeometry();
            for (const [name, array] of Object.entries(data.arrays)) {
              geometry.setAttribute(name, new BufferAttribute(array, 3));
            }
            geometry.userData = data.userData;
            finish(data.index, geometry);
          };
          worker.onerror = () => {
            stopWorker();
            fallback = true;
            busy = false;
            pump();
          };
          worker.postMessage({ index, buffer: source });
          return;
        }
      }
      if (worker) worker.postMessage({ index });
      else finish(index, await parse3MF(source, index));
    } catch (error) {
      finish(index, null, error);
    }
  }

  return {
    get(index) {
      if (controller.signal.aborted) return Promise.reject(new DOMException('Closed', 'AbortError'));
      if (cache.has(index)) return Promise.resolve(cache.get(index).geometry);
      if (!requests.has(index)) {
        let resolve, reject;
        const promise = new Promise((ok, fail) => { resolve = ok; reject = fail; });
        requests.set(index, { promise, resolve, reject });
        pump();
      }
      return requests.get(index).promise;
    },
    dispose() {
      controller.abort();
      stopWorker();
      clearTimeout(timer);
      for (const pending of requests.values()) pending.reject(new DOMException('Closed', 'AbortError'));
      requests.clear();
      cache.clear();
      source = null;
    }
  };
}
