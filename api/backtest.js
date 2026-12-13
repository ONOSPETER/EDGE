'use strict';
const { wrap, bad } = require('../lib/http'); const Q = require('../lib/quant'); const D = require('../lib/data');
module.exports = wrap(async (req) => {
  const mint = String(req.query.mint || '').trim(), strategy = String(req.query.strategy || 'sma');
  const size = Q.clamp(+req.query.size || 5000, 100, 5e6), tf = req.query.tf === 'hour' ? 'hour' : 'day';
  if (!D.MINT_RE.test(mint)) throw bad('Enter a valid Solana token mint address');
  if (!Q.STRATS[strategy]) throw bad('Unknown strategy');
  const { pools, token } = await D.getPools(mint);
  if (!pools.length) throw bad('No pools found for this mint on Solana');
  const p = pools[0], ann = tf === 'hour' ? 8760 : 365, minBars = tf === 'hour' ? 240 : 120;
  const bars = await D.getOhlcv(p.address, mint, tf, 1000);
  if (bars.length < minBars + 1) throw bad(`Not enough history: ${bars.length} ${tf} bars, need at least ${minBars + 1}. Try the hourly view or an older token.`);
  const cost = Q.tradeCost(size, p.R, D.FEE) + D.FEE * 0; // fee already inside tradeCost
  const r = Q.walkForward(bars, strategy, cost, ann);
  const ds = (a, n = 220) => { const k = Math.ceil(a.length / n); return a.filter((_, i) => i % k === 0 || i === a.length - 1); };
  return {
    mint, symbol: token?.symbol || '?', strategy, size, tf, bars: bars.length, pool: { name: p.name, dex: p.dex, R: p.R },
    costPerTrade: cost, naiveAnn: r.naiveAnn, netAnn: r.netAnn, gap: r.gap, dsr: r.dsr, psr0: r.psr0, verdict: r.verdict, trials: r.N, oosBars: r.T,
    bestNaive: r.bestNaive, folds: r.folds.map(f => ({ params: f.params, oosSharpe: f.oosSharpe })),
    equity: { t: ds(r.equity.t), naive: ds(r.equity.naive), net: ds(r.equity.net), bh: ds(r.equity.bh) }, asOf: new Date().toISOString(),
  };
}, 's-maxage=300, stale-while-revalidate=600');
