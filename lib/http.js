'use strict';
const bad = msg => { const e = new Error(msg); e.status = 400; return e; };
const wrap = (fn, cacheHeader) => async (req, res) => {
  try {
    const out = await fn(req);
    res.setHeader('Cache-Control', cacheHeader || 'no-store');
    res.status(200).json(out);
  } catch (e) {
    const status = e.status === 400 ? 400 : 502;
    res.setHeader('Cache-Control', 'no-store');
    res.status(status).json({ error: e.message || 'Unexpected error' });
  }
};
module.exports = { wrap, bad };
