'use strict';
const { cg } = require('./cg');
const SOL = 'So11111111111111111111111111111111111111112';
const MINT_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const FEE = 0.0025; // pool fee is not exposed by the API: assumed 0.25%, disclosed in the UI
const num = x => { const n = parseFloat(x); return Number.isFinite(n) ? n : 0; };

async function getPools(mint) {
  const j = await cg(`/onchain/networks/solana/tokens/${mint}/pools`, { include: 'base_token,quote_token,dex' }, 300);
  const inc = j.included || [];
  const tok = inc.find(i => i.type === 'token' && i.attributes && i.attributes.address === mint);
  const pools = (j.data || []).map(p => {
    const a = p.attributes || {}, dexId = p.relationships?.dex?.data?.id, dex = inc.find(i => i.type === 'dex' && i.id === dexId);
    return { address: a.address, name: a.name, dex: dex?.attributes?.name || dexId || '', R: num(a.reserve_in_usd), vol24: num(a.volume_usd?.h24), price: num(a.token_price_usd) };
  }).filter(p => p.address && MINT_RE.test(p.address) && p.R > 0 && p.price > 0).sort((a, b) => b.R - a.R);
  return { pools, token: tok ? { symbol: tok.attributes.symbol, name: tok.attributes.name } : null };
}
async function getOhlcv(poolAddr, mint, tf, limit) {
  const j = await cg(`/onchain/networks/solana/pools/${poolAddr}/ohlcv/${tf}`, { aggregate: '1', limit: String(limit), currency: 'usd', token: mint, include_empty_intervals: 'true' }, 900);
  const list = j?.data?.attributes?.ohlcv_list || [];
  return list.map(r => ({ t: +r[0], o: +r[1], h: +r[2], l: +r[3], c: +r[4], v: +r[5] }))
    .filter(b => [b.t, b.o, b.h, b.l, b.c, b.v].every(Number.isFinite) && b.c > 0).sort((a, b) => a.t - b.t);
}
async function getPrices(mints) {
  const out = {};
  for (let i = 0; i < mints.length; i += 100) {
    const chunk = mints.slice(i, i + 100);
    const j = await cg(`/onchain/simple/networks/solana/token_price/${chunk.join(',')}`, { include_total_reserve_in_usd: 'true', include_24hr_vol: 'true' }, 60);
    const a = j?.data?.attributes || {};
    for (const m of chunk) { const p = num(a.token_prices?.[m]); if (p > 0) out[m] = { price: p, reserve: num(a.total_reserve_in_usd?.[m]), vol24: num(a.h24_volume_usd?.[m]) }; }
  }
  return out;
}
module.exports = { SOL, MINT_RE, FEE, num, getPools, getOhlcv, getPrices };
