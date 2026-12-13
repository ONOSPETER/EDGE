'use strict';
const { SOL } = require('./data');
const TOKEN = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA', TOKEN22 = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';
async function rpc(method, params) {
  const url = process.env.SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com';
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(9000) });
  if (!r.ok) throw new Error(`Solana RPC returned ${r.status}`);
  const j = await r.json();
  if (j.error) throw new Error('Solana RPC: ' + (j.error.message || 'error'));
  return j.result;
}
async function holdings(owner) {
  const res = await Promise.allSettled([
    rpc('getTokenAccountsByOwner', [owner, { programId: TOKEN }, { encoding: 'jsonParsed' }]),
    rpc('getTokenAccountsByOwner', [owner, { programId: TOKEN22 }, { encoding: 'jsonParsed' }]),
    rpc('getBalance', [owner]),
  ]);
  if (res[0].status === 'rejected' && res[1].status === 'rejected') throw new Error('Could not read wallet from Solana RPC. Paste holdings manually instead, or set SOLANA_RPC_URL.');
  const by = {};
  for (const k of [0, 1]) if (res[k].status === 'fulfilled') for (const a of res[k].value?.value || []) {
    const info = a.account?.data?.parsed?.info; if (!info) continue;
    const amt = parseFloat(info.tokenAmount?.uiAmountString); if (!(amt > 0)) continue;
    by[info.mint] = (by[info.mint] || 0) + amt;
  }
  if (res[2].status === 'fulfilled' && res[2].value?.value > 0) by[SOL] = (by[SOL] || 0) + res[2].value.value / 1e9;
  return Object.entries(by).map(([mint, amount]) => ({ mint, amount }));
}
module.exports = { holdings };
