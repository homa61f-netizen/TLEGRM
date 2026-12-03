const { redis, tg, PRICES } = require('../lib/shared');

const SITE_URL = process.env.SITE_URL || 'https://xcx-vert.vercel.app';

function welcomeText() {
  return [
    '<b>أهلاً بيك في USDT P2P 👋</b>',
    '',
    'منصة تداول USDT بأسعار واضحة وتنفيذ سريع وآمن.',
    '',
    '━━━━━━━━━━━━━━',
    `🟢 نشتري منك: <b>${PRICES.sell} EGP</b>`,
    `🔴 نبيعلك: <b>${PRICES.buy} EGP</b>`,
    '━━━━━━━━━━━━━━',
    '',
    'اضغط الزرار تحت عشان تفتح المنصة وتعمل طلبك.',
  ].join('\n');
}

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).end();
  if (req.headers['x-telegram-bot-api-secret-token'] !== process.env.WEBHOOK_SECRET) {
    return res.status(403).end();
  }

  const upd = req.body || {};
  try {
    const msg = upd.message;
    if (msg && msg.text) {
      const text = msg.text.trim();
      const chatId = msg.chat.id;

      // /start: رسالة ترحيب وزرار يفتح المنصة
      if (text.startsWith('/start')) {
        await tg('sendMessage', {
          chat_id: chatId,
          text: welcomeText(),
          parse_mode: 'HTML',
          reply_markup: {
            inline_keyboard: [[{ text: '🚀 فتح المنصة', web_app: { url: SITE_URL } }]],
          },
        });
        return res.end('ok');
      }

      // /id: يعرض الـ ID بتاعك عشان تحطه في ADMIN_CHAT_ID
      if (text === '/id') {
        await tg('sendMessage', {
          chat_id: chatId,
          text: `ID بتاعك: <code>${msg.from.id}</code>`,
          parse_mode: 'HTML',
        });
        return res.end('ok');
      }
    }

    // أزرار القبول والرفض
    const cq = upd.callback_query;
    if (!cq) return res.end('ok');

    const answer = (text, alert = false) =>
      tg('answerCallbackQuery', { callback_query_id: cq.id, text, show_alert: alert });

    if (String(cq.from.id) !== String(process.env.ADMIN_CHAT_ID)) {
      await answer('غير مصرح', true);
      return res.end('ok');
    }

    const [action, id] = String(cq.data || '').split(':');
    const raw = await redis('GET', `order:${id}`);
    if (!raw) {
      await answer('الطلب مش موجود');
      return res.end('ok');
    }

    const order = JSON.parse(raw);
    if (order.status !== 'processing') {
      await answer('الطلب اتعالج قبل كده');
      return res.end('ok');
    }

    order.status = action === 'acc' ? 'done' : 'rejected';
    order.processedAt = Date.now();
    await redis('SET', `order:${id}`, JSON.stringify(order));

    const label = order.status === 'done' ? '✅ تم القبول' : '❌ تم الرفض';
    await answer(label);

    await tg('editMessageText', {
      chat_id: cq.message.chat.id,
      message_id: cq.message.message_id,
      text: `${cq.message.text}\n\n${label}`,
    });

    await tg('sendMessage', {
      chat_id: order.uid,
      text: order.status === 'done'
        ? `✅ تم قبول طلبك ${id}\nهيتم تنفيذه في أقرب وقت.`
        : `❌ تم رفض طلبك ${id}\nلو عندك استفسار تواصل مع الدعم.`,
    });
  } catch (e) {
    console.error(e);
  }
  res.end('ok');
};
