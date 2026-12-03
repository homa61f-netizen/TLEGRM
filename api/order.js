const {
  httpError, validateInitData, upsertUser, redis, tg, esc, genId,
  PRICES, LIMITS, NETWORKS, PHONE_RE, normDigits, normPhone,
} = require('../lib/shared');

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).end();
  try {
    const user = validateInitData(req.body?.initData);
    const profile = await upsertUser(user);
    const o = req.body?.order || {};

    const usdt = Number(normDigits(o.usdt));
    if (!(usdt >= LIMITS.min && usdt <= LIMITS.max)) throw httpError(400, 'bad amount');
    if (!['buy', 'sell'].includes(o.type)) throw httpError(400, 'bad type');
    if (!NETWORKS[o.net]) throw httpError(400, 'bad network');
    if (!['vodafone', 'orange'].includes(o.method)) throw httpError(400, 'bad method');

    const wallet = String(o.wallet || '').trim();
    const phone = normPhone(o.phone);
    if (o.type === 'buy' && !NETWORKS[o.net].re.test(wallet)) throw httpError(400, 'bad wallet');
    if (o.type === 'sell' && !PHONE_RE.test(phone)) throw httpError(400, 'bad phone');

    const rate = PRICES[o.type];
    const order = {
      id: genId(),
      uid: user.id,
      name: profile.name,
      username: profile.username,
      type: o.type,
      net: o.net,
      usdt,
      rate,
      egp: Math.round(usdt * rate * 100) / 100,
      method: o.method,
      wallet: o.type === 'buy' ? wallet : '',
      phone: o.type === 'sell' ? phone : '',
      status: 'processing',
      ts: Date.now(),
    };

    const isBuy = order.type === 'buy';
    const text = [
      `🆕 طلب جديد ${order.id}`,
      '━━━━━━━━━━━━',
      isBuy ? '🟢 شراء USDT' : '🔴 بيع USDT',
      `الكمية: ${order.usdt} USDT`,
      `الشبكة: ${order.net}`,
      `السعر: ${order.rate} EGP`,
      `الإجمالي: ${order.egp} EGP`,
      isBuy ? `عنوان المحفظة: ${esc(order.wallet)}` : `رقم الاستلام: ${esc(order.phone)}`,
      `الطريقة: ${order.method === 'vodafone' ? 'فودافون كاش' : 'أورنج كاش'}`,
      '━━━━━━━━━━━━',
      `العميل: ${esc(order.name)}${order.username ? ' (@' + esc(order.username) + ')' : ''}`,
      `ID: ${order.uid}`,
    ].join('\n');

    // نبعت للبوت الأول، ولو فشل ما نحفظش الطلب ونرجع السبب الحقيقي
    const sent = await tg('sendMessage', {
      chat_id: process.env.ADMIN_CHAT_ID,
      text,
      parse_mode: 'HTML',
      reply_markup: {
        inline_keyboard: [[
          { text: '✅ قبول', callback_data: `acc:${order.id}` },
          { text: '❌ رفض', callback_data: `rej:${order.id}` },
        ]],
      },
    });
    if (!sent || !sent.ok) {
      throw httpError(502, 'admin notify failed: ' + (sent?.description || 'unknown'));
    }

    await redis('SET', `order:${order.id}`, JSON.stringify(order));
    await redis('LPUSH', `user:${user.id}:orders`, order.id);

    res.json({ id: order.id });
  } catch (e) {
    res.status(e.status || 500).json({ error: e.message });
  }
};
