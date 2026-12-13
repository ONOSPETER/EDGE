'use strict';
// EDGE quant engine: pure functions, no network. All formulas documented in the spec.
const EPS = 1e-12;
const mean = a => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0);
const std = a => { if (a.length < 2) return 0; const m = mean(a); return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1)); };
function moments(a) {
  const n = a.length, m = mean(a);
  const s = Math.sqrt(a.reduce((t, x) => t + (x - m) ** 2, 0) / n) || EPS;
  return { skew: a.reduce((t, x) => t + ((x - m) / s) ** 3, 0) / n, kurt: a.reduce((t, x) => t + ((x - m) / s) ** 4, 0) / n };
}
function quantile(arr, q) {
  const a = [...arr].sort((x, y) => x - y);
  if (!a.length) return NaN;
  const pos = (a.length - 1) * q, lo = Math.floor(pos), hi = Math.ceil(pos);
  return a[lo] + (a[hi] - a[lo]) * (pos - lo);
}
const simpleRet = c => { const r = []; for (let i = 1; i < c.length; i++) r.push(c[i] / c[i - 1] - 1); return r; };
function histVarCvar(returns, alpha) {
  if (returns.length < 10) return { var: NaN, cvar: NaN };
  const q = quantile(returns, 1 - alpha);
  const tail = returns.filter(r => r <= q);
  return { var: Math.max(0, -q), cvar: Math.max(0, -mean(tail)) };
}
function beta(a, b) {
  const n = Math.min(a.length, b.length); if (n < 10) return NaN;
  const x = a.slice(-n), y = b.slice(-n), mx = mean(x), my = mean(y);
  let c = 0, v = 0; for (let i = 0; i < n; i++) { c += (x[i] - mx) * (y[i] - my); v += (y[i] - my) ** 2; }
  return v > EPS ? c / v : NaN;
}
function amihud(bars) { // mean |r| / dollar volume * 1e6 over bars with volume
  const xs = []; for (let i = 1; i < bars.length; i++) if (bars[i].v > 0) xs.push(Math.abs(bars[i].c / bars[i - 1].c - 1) / bars[i].v);
  return xs.length ? mean(xs) * 1e6 : NaN;
}
const advOf = (bars, n = 30) => mean(bars.slice(-n).map(b => b.v));
function volCV(bars, n = 30) { const v = bars.slice(-n).map(b => b.v), m = mean(v); return m > 0 ? std(v) / m : 5; }

// ---- Pool cost function (constant-product approximation) ----
function cpmmSell(q, P, R, f = 0.0025) {
  const x = R / (2 * P), y = R / 2, qe = q * (1 - f);
  const out = (y * qe) / (x + qe);
  return { outUsd: out, execPx: out / q, slippage: 1 - out / q / P };
}
// pools: [{R, price}] deepest first. Greedy split of a sale across pools in chunks.
function sellRoute(q, pools, f = 0.0025, chunks = 40) {
  const ok = pools.filter(p => p.R > 0 && p.price > 0);
  if (!ok.length || !(q > 0)) return { outUsd: 0, slippage: NaN };
  const ps = ok.map(p => ({ x: p.R / (2 * p.price), y: p.R / 2 }));
  const dq = q / chunks; let out = 0;
  for (let k = 0; k < chunks; k++) {
    const qe = dq * (1 - f); let bi = 0, bo = -1;
    for (let i = 0; i < ps.length; i++) { const o = (ps[i].y * qe) / (ps[i].x + qe); if (o > bo) { bo = o; bi = i; } }
    ps[bi].x += qe; ps[bi].y -= bo; out += bo;
  }
  return { outUsd: out, slippage: Math.max(0, 1 - out / (q * ok[0].price)) };
}
// round-trip-free single-trade cost fraction for a USD size in one pool
function tradeCost(sizeUsd, R, f = 0.0025) {
  const y = R / 2, se = sizeUsd * (1 - f);
  return 1 - (y * se / (y + se)) / sizeUsd;
}
const daysToExit = (v, adv, part = 0.1) => (adv > 0 ? Math.min(90, Math.max(1, v / (part * adv))) : 90);
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
function liquidityScore({ slip, R, amihud: A, cv }) {
  const exit = 100 * (1 - clamp(slip / 0.10, 0, 1));
  const depth = 100 * clamp(Math.log10(Math.max(R, 1) / 1e4) / 3, 0, 1);
  const illiq = isFinite(A) && A > 0 ? 100 * clamp((2 - Math.log10(A)) / 4, 0, 1) : 0;
  const stab = 100 / (1 + (isFinite(cv) ? cv : 5));
  const total = 0.4 * exit + 0.25 * depth + 0.2 * illiq + 0.15 * stab;
  return { total: Math.round(total), exit: Math.round(exit), depth: Math.round(depth), illiq: Math.round(illiq), stability: Math.round(stab) };
}

// ---- Normal distribution + Sharpe deflation ----
function normCdf(x) {
  const t = 1 / (1 + 0.2316419 * Math.abs(x)), d = 0.3989422804014327 * Math.exp(-x * x / 2);
  const p = d * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return x > 0 ? 1 - p : p;
}
function normInv(p) {
  if (p <= 0) return -Infinity; if (p >= 1) return Infinity;
  const a = [-3.969683028665376e+01, 2.209460984245205e+02, -2.759285104469687e+02, 1.383577518672690e+02, -3.066479806614716e+01, 2.506628277459239e+00];
  const b = [-5.447609879822406e+01, 1.615858368580409e+02, -1.556989798598866e+02, 6.680131188771972e+01, -1.328068155288572e+01];
  const c = [-7.784894002430293e-03, -3.223964580411365e-01, -2.400758277161838e+00, -2.549732539343734e+00, 4.374664141464968e+00, 2.938163982698783e+00];
  const d = [7.784695709041462e-03, 3.224671290700398e-01, 2.445134137142996e+00, 3.754408661907416e+00];
  const pl = 0.02425; let q, r;
  if (p < pl) { q = Math.sqrt(-2 * Math.log(p)); return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
  if (p <= 1 - pl) { q = p - 0.5; r = q * q; return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1); }
  q = Math.sqrt(-2 * Math.log(1 - p));
  return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
}
function psr(sr, srStar, T, skew, kurt) {
  const den = Math.max(1e-9, 1 - skew * sr + ((kurt - 1) / 4) * sr * sr);
  return normCdf(((sr - srStar) * Math.sqrt(Math.max(T - 1, 1))) / Math.sqrt(den));
}
function expectedMaxSR(V, N) {
  if (N <= 1) return 0; const g = 0.5772156649015329;
  return Math.sqrt(V) * ((1 - g) * normInv(1 - 1 / N) + g * normInv(1 - 1 / (N * Math.E)));
}
const dsr = (sr, T, skew, kurt, V, N) => psr(sr, expectedMaxSR(V, N), T, skew, kurt);
const sp = a => { const s = std(a); return s > EPS ? mean(a) / s : 0; }; // per-period Sharpe

// ---- Strategies: signal[i] is decided at the close of bar i ----
function smaArr(c, n) {
  const out = new Array(c.length).fill(NaN); let s = 0;
  for (let i = 0; i < c.length; i++) { s += c[i]; if (i >= n) s -= c[i - n]; if (i >= n - 1) out[i] = s / n; }
  return out;
}
const STRATS = {
  sma: {
    grid: () => { const g = []; for (const f of [5, 10, 20]) for (const s of [30, 50, 100]) g.push({ fast: f, slow: s }); return g; },
    signal: (bars, p) => { const c = bars.map(b => b.c), a = smaArr(c, p.fast), b = smaArr(c, p.slow); return c.map((_, i) => (isNaN(b[i]) ? 0 : a[i] > b[i] ? 1 : 0)); },
  },
  donchian: {
    grid: () => [10, 20, 40, 60].map(n => ({ n })),
    signal: (bars, p) => {
      const n = bars.length, out = new Array(n).fill(0), ex = Math.max(2, Math.floor(p.n / 2)); let pos = 0;
      for (let i = 0; i < n; i++) {
        if (i >= p.n) {
          let hh = -Infinity, ll = Infinity;
          for (let k = i - p.n; k < i; k++) hh = Math.max(hh, bars[k].h);
          for (let k = i - ex; k < i; k++) ll = Math.min(ll, bars[k].l);
          if (!pos && bars[i].c > hh) pos = 1; else if (pos && bars[i].c < ll) pos = 0;
        }
        out[i] = pos;
      }
      return out;
    },
  },
  rsi: {
    grid: () => { const g = []; for (const period of [7, 14]) for (const lo of [25, 30]) for (const hi of [55, 65]) g.push({ period, lo, hi }); return g; },
    signal: (bars, p) => {
      const c = bars.map(b => b.c), n = c.length, out = new Array(n).fill(0);
      if (n <= p.period) return out;
      let ag = 0, al = 0, pos = 0;
      for (let i = 1; i <= p.period; i++) { const d = c[i] - c[i - 1]; if (d >= 0) ag += d; else al -= d; }
      ag /= p.period; al /= p.period;
      for (let i = p.period; i < n; i++) {
        if (i > p.period) { const d = c[i] - c[i - 1]; ag = (ag * (p.period - 1) + Math.max(d, 0)) / p.period; al = (al * (p.period - 1) + Math.max(-d, 0)) / p.period; }
        const rsi = al === 0 ? 100 : 100 - 100 / (1 + ag / al);
        if (!pos && rsi < p.lo) pos = 1; else if (pos && rsi > p.hi) pos = 0;
        out[i] = pos;
      }
      return out;
    },
  },
};

// ---- Walk-forward + deflated Sharpe ----
function walkForward(bars, family, cost, ann) {
  const S = STRATS[family]; if (!S) throw new Error('unknown strategy');
  const c = bars.map(b => b.c), m = c.length - 1;
  const ret = new Array(m); for (let i = 0; i < m; i++) ret[i] = c[i + 1] / c[i] - 1;
  const trials = S.grid().map(p => {
    const sig = S.signal(bars, p), gross = new Array(m), net = new Array(m); let prev = 0;
    for (let i = 0; i < m; i++) { const pos = sig[i] ? 1 : 0, ch = pos !== prev ? 1 : 0; gross[i] = pos * ret[i]; net[i] = gross[i] - ch * cost; prev = pos; }
    return { p, gross, net };
  });
  const N = trials.length, s0 = Math.floor(m * 0.4), K = 4, L = Math.floor((m - s0) / K);
  const oos = [], oosFull = new Array(m).fill(0), folds = [];
  for (let k = 0; k < K; k++) {
    const start = s0 + k * L, end = k === K - 1 ? m : start + L;
    let bi = 0, bs = -Infinity;
    trials.forEach((t, i) => { const s = sp(t.net.slice(0, start)); if (s > bs) { bs = s; bi = i; } });
    const seg = trials[bi].net.slice(start, end);
    for (let j = start; j < end; j++) { oos.push(trials[bi].net[j]); oosFull[j] = trials[bi].net[j]; }
    folds.push({ start, end, params: trials[bi].p, oosSharpe: sp(seg) * Math.sqrt(ann) });
  }
  let ni = 0, nb = -Infinity;
  trials.forEach((t, i) => { const s = sp(t.gross); if (s > nb) { nb = s; ni = i; } });
  const srs = trials.map(t => sp(t.net)), V = Math.max(std(srs) ** 2, 1e-8);
  const oosSR = sp(oos), T = oos.length, { skew, kurt } = moments(oos);
  const naiveAnn = nb * Math.sqrt(ann), netAnn = oosSR * Math.sqrt(ann);
  const dsrVal = dsr(oosSR, T, skew, kurt, V, N), psr0 = psr(oosSR, 0, T, skew, kurt);
  let gap = null, verdict;
  if (naiveAnn <= 0) verdict = 'No edge';
  else { gap = netAnn <= 0 ? 1 : clamp(1 - netAnn / naiveAnn, 0, 1); verdict = netAnn <= 0 || dsrVal < 0.5 ? 'Mirage' : dsrVal >= 0.95 ? 'Robust' : 'Fragile'; }
  const eq = (arr, from = 0) => { const e = [1]; for (let i = 0; i < m; i++) e.push(e[i] * (1 + (i >= from ? arr[i] : 0))); return e; };
  return {
    naiveAnn, netAnn, gap, dsr: dsrVal, psr0, verdict, N, T, cost, folds, bestNaive: trials[ni].p,
    equity: { t: bars.map(b => b.t), naive: eq(trials[ni].gross), net: eq(oosFull, s0), bh: eq(ret) },
  };
}

// align close series by timestamp; returns {ts, closes:[[...]]} over the intersection
function alignByTs(barsList) {
  if (!barsList.length) return { ts: [], closes: [] };
  const maps = barsList.map(b => new Map(b.map(x => [x.t, x.c])));
  const ts = barsList[0].map(x => x.t).filter(t => maps.every(mp => mp.has(t)));
  return { ts, closes: maps.map(mp => ts.map(t => mp.get(t))) };
}

module.exports = { mean, std, moments, quantile, simpleRet, histVarCvar, beta, amihud, advOf, volCV, cpmmSell, sellRoute, tradeCost, daysToExit, liquidityScore, normCdf, normInv, psr, expectedMaxSR, dsr, sp, STRATS, walkForward, alignByTs, clamp };
