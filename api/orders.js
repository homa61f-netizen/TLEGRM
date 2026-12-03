const { validateInitData, redis } = require('../lib/shared');

module.exports = async (req, res) => {
  try {
    const user = validateInitData(req.query.initData);
    const ids = (await redis('LRANGE', `user:${user.id}:orders`, 0, 49)) || [];
    if (!ids.length) return res.json({ orders: [] });
    const raw = await redis('MGET', ...ids.map((id) => `order:${id}`));
    res.json({ orders: raw.filter(Boolean).map((s) => JSON.parse(s)) });
  } catch (e) {
    res.status(e.status || 500).json({ error: e.message });
  }
};
