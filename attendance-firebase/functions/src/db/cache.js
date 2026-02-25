'use strict';

const TTL_MS = 60 * 1000; // 60 seconds

const _store = new Map();

function cached(key, loaderFn) {
  const entry = _store.get(key);
  if (entry && Date.now() - entry.ts < TTL_MS) {
    return Promise.resolve(entry.data);
  }
  return loaderFn().then(data => {
    _store.set(key, { data, ts: Date.now() });
    return data;
  });
}

function invalidate(key) {
  if (key) _store.delete(key);
  else _store.clear();
}

module.exports = { cached, invalidate };
