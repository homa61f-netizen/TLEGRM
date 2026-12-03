const { validateInitData, upsertUser } = require('../lib/shared');

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).end();
  try {
    const user = validateInitData(req.body?.initData);
    res.json(await upsertUser(user));
  } catch (e) {
    res.status(e.status || 500).json({ error: e.message });
  }
};
