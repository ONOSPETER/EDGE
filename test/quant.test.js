const test = require('node:test'); const assert = require('node:assert');
const q = require('../lib/quant');
const near = (a, b, t = 1e-6) => assert.ok(Math.abs(a - b) <= t, `${a} vs ${b}`);
function rng(seed) { let s = seed; return () => (s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296; }
function walk(n, drift, seed) { const r = rng(seed); let p = 1; return Array.from({ length: n }, (_, i) => { const o = p; p *= 1 + drift + (r() - 0.5) * 0.08; return { t: 1e9 + i * 86400, o, h: Math.max(o, p) * 1.01, l: Math.min(o, p) * 0.99, c: p, v: 1000 + r() * 500 }; }); }

test('cpmm hand-computed fixture', () => { const r = q.cpmmSell(10000, 0.1, 200000, 0.0025); near(r.outUsd, 987.648, 0.01); near(r.slippage, 0.012352, 1e-4); });
test('tradeCost matches cpmm for same USD size', () => near(q.tradeCost(1000, 200000, 0.0025), q.cpmmSell(10000, 0.1, 200000, 0.0025).slippage, 1e-9));
test('single-pool chunked route equals single sale', () => { const a = q.sellRoute(10000, [{ R: 200000, price: 0.1 }], 0.0025, 40), b = q.cpmmSell(10000, 0.1, 200000, 0.0025); near(a.outUsd, b.outUsd, 1e-6); });
test('two pools beat one pool', () => { const one = q.sellRoute(50000, [{ R: 200000, price: 0.1 }]), two = q.sellRoute(50000, [{ R: 200000, price: 0.1 }, { R: 200000, price: 0.1 }]); assert.ok(two.outUsd > one.outUsd); });
test('slippage rises with size; zero-ish size ~ fee', () => { const s = [100, 1000, 10000, 100000].map(u => q.tradeCost(u, 200000)); assert.ok(s.every((x, i) => i === 0 || x > s[i - 1])); near(q.tradeCost(1e-6, 200000), 0.0025, 1e-5); });
test('normal helpers', () => { near(q.normInv(0.975), 1.959964, 1e-4); near(q.normCdf(1.96), 0.975, 1e-4); near(q.normCdf(q.normInv(0.3)), 0.3, 1e-6); });
test('var/cvar', () => { const r = Array.from({ length: 1000 }, (_, i) => -0.05 + (0.1 * i) / 999); const v = q.histVarCvar(r, 0.95); near(v.var, 0.045, 1e-3); assert.ok(v.cvar >= v.var); });
test('beta', () => { const b = Array.from({ length: 50 }, (_, i) => Math.sin(i) / 10); near(q.beta(b.map(x => 2 * x), b), 2, 1e-9); });
test('dsr: N=1 equals psr vs 0, and falls as N rises', () => { near(q.dsr(0.1, 200, 0, 3, 0.01, 1), q.psr(0.1, 0, 200, 0, 3), 1e-12); assert.ok(q.dsr(0.1, 200, 0, 3, 0.01, 50) < q.dsr(0.1, 200, 0, 3, 0.01, 5)); });
test('lvar-style: days to exit bounds', () => { assert.strictEqual(q.daysToExit(10, 1e6), 1); assert.strictEqual(q.daysToExit(10, 0), 90); });
test('walkForward on synthetic data returns sane fields', () => {
  for (const fam of ['sma', 'donchian', 'rsi']) {
    const r = q.walkForward(walk(400, 0.001, 7), fam, 0.01, 365);
    assert.ok(Number.isFinite(r.netAnn) && Number.isFinite(r.dsr) && r.dsr >= 0 && r.dsr <= 1);
    assert.ok(r.gap === null || (r.gap >= 0 && r.gap <= 1));
    assert.strictEqual(r.equity.net.length, 400); assert.ok(['Robust', 'Fragile', 'Mirage', 'No edge'].includes(r.verdict));
  }
});
test('zero cost never lowers net vs high cost', () => { const bars = walk(400, 0.002, 3); const a = q.walkForward(bars, 'sma', 0, 365), b = q.walkForward(bars, 'sma', 0.05, 365); assert.ok(a.netAnn >= b.netAnn); });
