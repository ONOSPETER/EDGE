'use strict';
const { wrap } = require('../lib/http'); const { cg } = require('../lib/cg');
module.exports = wrap(async () => { const j = await cg('/ping', {}, 30); return { ok: true, keyConfigured: !!process.env.CG_API_KEY, coingecko: j }; });
