'use strict';
const { wrap, bad } = require('../lib/http'); const { mapLimit } = require('../lib/cg');
const Q = require('../lib/quant'); const D = require('../lib/data'); const sol = require('../lib/sol');
module.exports = wrap(async (req) => {
  let body = req.body || {}; if (typeof body === 'string') { try { body = JSON.parse(body); } catch { throw bad('Invalid JSON'); } }
  let held;
  if (Array.isArray(body.holdings) && body.holdings.length) {
    held = body.holdings.map(h => ({ mint: String(h.mint || '').trim(), amount: +h.amount })).filter(h => D.MINT_RE.test(h.mint) && h.amount > 0).slice(0, 100);
    if (!held.length) throw bad('No valid holdings. Use one "mint:amount" per line.');
  } else {
    const w = String(body.wallet || '').trim();
    if (!D.MINT_RE.test(w)) throw bad('Enter a valid Solana wallet address, or paste holdings manually');
    held = await sol.holdings(w);
    if (!held.length) throw bad('This wallet holds no tokens (or RPC returned none)');
  }
  const prices = await D.getPrices([...new Set(held.map(h => h.mint))]);
  const priced = held.filter(h => prices[h.mint]).map(h => ({ ...h, price: prices[h.mint].price, value: h.amount * prices[h.mint].price })).filter(h => h.value >= 1).sort((a, b) => b.value - a.value);
  const skipped = held.length - priced.length, top = priced.slice(0, 8);
  if (!top.length) throw bad('None of these tokens have a CoinGecko price above $1');
  const info = await mapLimit(top, 4, async (h) => {
    const { pools, token } = await D.getPools(h.mint);
    if (!pools.length) throw new Error('no pools');
    const bars = await D.getOhlcv(pools[0].address, h.mint, 'day', 90);
    return { pools: pools.slice(0, 3), totalR: pools.reduce((s, p) => s + p.R, 0), token, bars };
  });
  const solInfo = await (async () => { try { const { pools } = await D.getPools(D.SOL); return await D.getOhlcv(pools[0].address, D.SOL, 'day', 90); } catch { return []; } })();
  const totalValue = top.reduce((s, h) => s + h.value, 0);
  const positions = [], notes = [];
  top.forEach((h, i) => {
    const f = info[i];
    if (!f || f.error) { notes.push(`${h.mint.slice(0, 4)}…: skipped (${f ? f.error : 'no data'})`); return; }
    const rets = Q.simpleRet(f.bars.map(b => b.c)), adv = f.bars.length ? Q.advOf(f.bars) : f.pools.reduce((s, p) => s + p.vol24, 0);
    const route = Q.sellRoute(h.amount, f.pools, D.FEE), slip = route.slippage, exitCost = h.value * slip, days = Q.daysToExit(h.value, adv);
    const v95 = Q.histVarCvar(rets, 0.95), v99 = Q.histVarCvar(rets, 0.99);
    const lvar = isFinite(v99.var) ? h.value * v99.var * Math.sqrt(days) + exitCost : NaN;
    const solRets = Q.simpleRet(solInfo.map(b => b.c));
    positions.push({ mint: h.mint, symbol: f.token?.symbol || '?', amount: h.amount, price: h.price, value: h.value, weight: h.value / totalValue, slip, exitCost, daysToExit: days, var95: v95.var, var99: v99.var, lvar99: lvar, beta: solRets.length ? Q.beta(rets, solRets) : NaN, score: Q.liquidityScore({ slip, R: f.totalR, amihud: Q.amihud(f.bars), cv: Q.volCV(f.bars) }), _bars: f.bars });
  });
  if (!positions.length) throw bad('Could not load market data for any holding');
  const V = positions.reduce((s, p) => s + p.value, 0);
  positions.forEach(p => { p.weight = p.value / V; });
  const al = Q.alignByTs(positions.map(p => p._bars)); let portfolio = { var95: NaN, var99: NaN, cvar99: NaN, obs: 0 }, hist = [];
  if (al.ts.length >= 21) {
    const rs = al.closes.map(Q.simpleRet), n = rs[0].length;
    hist = Array.from({ length: n }, (_, t) => positions.reduce((s, p, i) => s + p.weight * rs[i][t], 0));
    const a = Q.histVarCvar(hist, 0.95), b = Q.histVarCvar(hist, 0.99);
    portfolio = { var95: a.var, var99: b.var, cvar99: b.cvar, obs: n };
    const varP = hist.reduce((s, x) => s + (x - Q.mean(hist)) ** 2, 0) || 1;
    positions.forEach((p, i) => { const mp = Q.mean(rs[i]), mh = Q.mean(hist); p.contrib = rs[i].reduce((s, x, t) => s + (x - mp) * (hist[t] - mh), 0) / varP * p.weight; });
  } else notes.push('Too little shared history across holdings for portfolio-level VaR (need 21+ common days). Position-level numbers are shown.');
  const exitCostUsd = positions.reduce((s, p) => s + p.exitCost, 0), hMax = Math.max(...positions.map(p => p.daysToExit));
  portfolio.exitCostUsd = exitCostUsd; portfolio.hMax = hMax;
  portfolio.lvar99Usd = isFinite(portfolio.var99) ? V * portfolio.var99 * Math.sqrt(hMax) + exitCostUsd : NaN;
  positions.forEach(p => delete p._bars);
  if (skipped > 0) notes.push(`${skipped} token(s) skipped: unpriced or worth under $1.`);
  if (priced.length > 8) notes.push(`Analysed the top 8 of ${priced.length} priced holdings by value.`);
  return { totalValue: V, exitValue: V - exitCostUsd, positions, portfolio, returns: hist.slice(-90), notes, asOf: new Date().toISOString() };
});
