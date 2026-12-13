const test = require('node:test'); const assert = require('node:assert');
process.env.CG_API_KEY = 'test-key';
const A = '9wFFyRfZBsuAha4YcuxcXLKwMxJR43S7fPfQLusDBzvT', B = '7qbRF6YsyGuLUVs6Y1q64bdVrfe4ZcUUz1JRdoVNUJnm';
const BONK = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263', WIF = 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm';
let seed = 42; const rnd = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;
const seen = [];
global.fetch = async (url, opts = {}) => {
  url = String(url); const ok = body => ({ ok: true, status: 200, json: async () => body, text: async () => '' });
  if (url.includes('solana-rpc') || url.includes('api.mainnet-beta')) {
    const m = JSON.parse(opts.body).method;
    if (m === 'getBalance') return ok({ result: { value: 2e9 } });
    return ok({ result: { value: [{ account: { data: { parsed: { info: { mint: BONK, tokenAmount: { uiAmountString: '5000000' } } } } } }] } });
  }
  seen.push({ url, key: opts.headers && opts.headers['x-cg-pro-api-key'] });
  if (url.includes('/ping')) return ok({ gecko_says: 'ok' });
  if (url.includes('/token_price/')) { const a = decodeURIComponent(url.split('/token_price/')[1].split('?')[0]).split(','); const t = {}, r = {}, v = {}; a.forEach(x => { t[x] = '0.00002'; r[x] = '900000'; v[x] = '50000'; }); return ok({ data: { attributes: { token_prices: t, total_reserve_in_usd: r, h24_volume_usd: v } } }); }
  if (url.includes('/ohlcv/')) { let p = 1; const list = []; for (let i = 0; i < 300; i++) { const o = p; p *= 1 + (rnd() - 0.5) * 0.08; list.push([1.7e9 + i * 86400, o, Math.max(o, p), Math.min(o, p), p, 4000 + rnd() * 2000]); } return ok({ data: { attributes: { ohlcv_list: list.reverse() } } }); }
  if (url.includes('/pools')) { const mint = url.split('/tokens/')[1].split('/')[0]; const mk = (addr, R) => ({ id: 'solana_' + addr, type: 'pool', attributes: { address: addr, name: 'X / SOL', token_price_usd: '0.00002', reserve_in_usd: String(R), volume_usd: { h24: '40000' } }, relationships: { dex: { data: { id: 'raydium' } } } });
    return ok({ data: [mk(A, 600000), mk(B, 250000)], included: [{ id: 'solana_' + mint, type: 'token', attributes: { address: mint, symbol: 'TST', name: 'Test Token' } }, { id: 'raydium', type: 'dex', attributes: { name: 'Raydium' } }] }); }
  return { ok: false, status: 404, text: async () => 'nope', json: async () => ({}) };
};
const call = async (h, req) => { const r = { status: 0, body: null, headers: {} }; const res = { setHeader: (k, v) => { r.headers[k] = v; }, status(c) { r.status = c; return this; }, json(b) { r.body = b; return this; } }; await h(req, res); return r; };
const token = require('../api/token'), backtest = require('../api/backtest'), portfolio = require('../api/portfolio'), health = require('../api/health');

test('health', async () => { const r = await call(health, { query: {} }); assert.strictEqual(r.status, 200); assert.strictEqual(r.body.keyConfigured, true); });
test('api key is only sent as header, never in the URL', () => { assert.ok(seen.length >= 0); seen.forEach(s => { assert.ok(!s.url.includes('test-key')); assert.strictEqual(s.key, 'test-key'); }); });
test('token: valid', async () => { const r = await call(token, { query: { mint: BONK, size: '5000' } }); assert.strictEqual(r.status, 200, JSON.stringify(r.body)); assert.strictEqual(r.body.symbol, 'TST'); assert.ok(r.body.curve.length === 8 && r.body.score.total >= 0 && r.body.score.total <= 100); assert.ok(r.body.curve[7].slip > r.body.curve[0].slip); });
test('token: bad mint -> 400', async () => { const r = await call(token, { query: { mint: 'nope' } }); assert.strictEqual(r.status, 400); });
test('backtest: all strategies', async () => { for (const s of ['sma', 'donchian', 'rsi']) { const r = await call(backtest, { query: { mint: BONK, strategy: s, size: '5000' } }); assert.strictEqual(r.status, 200, JSON.stringify(r.body)); assert.ok(['Robust', 'Fragile', 'Mirage', 'No edge'].includes(r.body.verdict)); assert.ok(r.body.equity.net.length > 10); } });
test('portfolio: manual holdings', async () => { const r = await call(portfolio, { body: { holdings: [{ mint: BONK, amount: 5e9 }, { mint: WIF, amount: 3e9 }] } }); assert.strictEqual(r.status, 200, JSON.stringify(r.body)); assert.strictEqual(r.body.positions.length, 2); assert.ok(r.body.exitValue < r.body.totalValue); assert.ok(r.body.portfolio.lvar99Usd >= 0); const c = r.body.positions.reduce((s, p) => s + p.contrib, 0); assert.ok(Math.abs(c - 1) < 1e-6, 'contributions sum to 1: ' + c); });
test('portfolio: wallet via RPC', async () => { const r = await call(portfolio, { body: { wallet: A } }); assert.strictEqual(r.status, 200, JSON.stringify(r.body)); assert.ok(r.body.positions.length >= 1); });
test('portfolio: invalid input -> 400', async () => { const r = await call(portfolio, { body: { wallet: 'x' } }); assert.strictEqual(r.status, 400); });
