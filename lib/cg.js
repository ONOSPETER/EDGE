'use strict';
const BASE = 'https://pro-api.coingecko.com/api/v3';
const cache = new Map();
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function cg(path, params = {}, ttl = 300) {
  const key = process.env.CG_API_KEY;
  if (!key) { const e = new Error('Server is missing CG_API_KEY'); e.status = 500; throw e; }
  const qs = new URLSearchParams(params).toString();
  const url = BASE + path + (qs ? '?' + qs : '');
  const hit = cache.get(url);
  if (hit && hit.exp > Date.now()) return hit.v;
  let last;
  for (let i = 0; i < 3; i++) {
    const r = await fetch(url, { headers: { 'x-cg-pro-api-key': key, accept: 'application/json' }, signal: AbortSignal.timeout(12000) });
    if (r.status === 429) { last = new Error('CoinGecko rate limit hit, try again in a moment'); await sleep(700 * (i + 1)); continue; }
    if (!r.ok) { const t = await r.text().catch(() => ''); const e = new Error(`CoinGecko ${r.status} on ${path.split('?')[0].slice(0, 60)}: ${t.slice(0, 100)}`); e.status = r.status; throw e; }
    const v = await r.json();
    cache.set(url, { v, exp: Date.now() + ttl * 1000 });
    if (cache.size > 300) cache.delete(cache.keys().next().value);
    return v;
  }
  throw last;
}
async function mapLimit(items, n, fn) {
  const out = new Array(items.length); let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) { const k = i++; try { out[k] = await fn(items[k], k); } catch (e) { out[k] = { error: e.message }; } }
  }));
  return out;
}
module.exports = { cg, mapLimit };
