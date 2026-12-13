# EDGE: liquidity-aware risk and strategy reality for Solana long-tail tokens

Built for the CoinGecko API x Superteam Long Tail hackathon (Analytics track). No AI in the pipeline: deterministic quant on CoinGecko onchain data. Data by CoinGecko.

## What it does
1. **Portfolio X-ray**: wallet or pasted holdings -> exit value if sold today, slippage, days to exit, VaR/CVaR, liquidity-adjusted VaR (LVaR), beta to SOL, risk share.
2. **Token Lab**: liquidity score, slippage-vs-size curve, pool depth, Amihud illiquidity.
3. **Reality Check**: SMA / Donchian / RSI strategies with pool-based fill costs, walk-forward testing, deflated Sharpe, Reality Gap and verdict.

## Models
- Pool cost: constant-product, out = y*q(1-f)/(x+q(1-f)), x = R/(2P), y = R/2, assumed fee 0.25%; greedy split across top 3 pools.
- LVaR = V * VaR_1d(99%) * sqrt(days_to_exit) + ExitCost; days_to_exit = max(1, V / (10% * ADV)).
- Deflated Sharpe (Bailey & Lopez de Prado) over the strategy grid; 5-fold style expanding walk-forward (40% initial train, 4 test folds).

## Assumptions (also shown in the UI)
Constant-product approximation (CLMM pools are usually deeper), fee not exposed by the API, present-day pool depth used for historical fills, fills at the signal bar close, heuristic score weights and verdict thresholds.

## Run and deploy
- `npm test` (Node 22, no dependencies): 20 tests, including a hand-computed pool-cost fixture and mocked API tests.
- Vercel: static `public/` + serverless `api/*.js`. Env: `CG_API_KEY` (required), `SOLANA_RPC_URL` (optional, recommended for wallet reads).
- Not financial advice.
