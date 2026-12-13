'use strict';
const { wrap, bad } = require('../lib/http'); const Q = require('../lib/quant'); const D = require('../lib/data');
module.exports = wrap(async (req) => {
  const mint = String(req.query.mint || '').trim(), size = Q.clamp(+req.query.size || 5000, 100, 5e6);
  if (!D.MINT_RE.test(mint)) throw bad('Enter a valid Solana token mint address');
  const { pools, token } = await D.getPools(mint);
  if (!pools.length) throw bad('No pools found for this mint on Solana (CoinGecko has no liquidity data for it)');
  const top = pools.slice(0, 3), bars = await D.getOhlcv(top[0].address, mint, 'day', 90);
  const price = top[0].price, rets = Q.simpleRet(bars.map(b => b.c));
  const adv = bars.length ? Q.advOf(bars) : top.reduce((s, p) => s + p.vol24, 0), am = Q.amihud(bars), cv = Q.volCV(bars);
  const totalR = pools.reduce((s, p) => s + p.R, 0);
  const sl = Q.sellRoute(size / price, top, D.FEE).slippage;
  const sizes = [100, 500, 1000, 5000, 10000, 50000, 100000, 500000];
  const curve = sizes.map(s => ({ size: s, slip: Q.sellRoute(s / price, top, D.FEE).slippage }));
  const v95 = Q.histVarCvar(rets, 0.95), v99 = Q.histVarCvar(rets, 0.99);
  return {
    mint, symbol: token?.symbol || '?', name: token?.name || '', price, size, slippage: sl, bars: bars.length,
    pools: top.map(p => ({ name: p.name, dex: p.dex, R: p.R, vol24: p.vol24 })), totalLiquidity: totalR, adv, amihud: am,
    daysToExit: Q.daysToExit(size, adv), score: Q.liquidityScore({ slip: sl, R: totalR, amihud: am, cv }), curve,
    var95: v95.var, var99: v99.var, cvar99: v99.cvar, asOf: new Date().toISOString(),
  };
}, 's-maxage=60, stale-while-revalidate=300');
