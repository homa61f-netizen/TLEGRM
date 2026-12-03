const { redis, tg } = require('../lib/shared');

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).end();
  if (req.headers['x-telegram-bot-api-secret-token'] !== process.env.WEBHOOK_SECRET) {
    return res.status(403).end();
  }

  const upd = req.body || {};
  try {
    // /start عشان البوت يقدر يبعت للعميل بعدين
    if (upd.message && upd.message.text === '/start') {
      await tg('sendMessage', {
        chat_id: upd.message.chat.id,
        text: 'أهلاً بيك في USDT P2P ✅\nهتوصلك إشعارات طلباتك هنا.',
      });
      return res.end('ok');
    }

    const cq = upd.callback_query;
    if (!cq) return res.end('ok');

    const answer = (text, alert = false) =>
      tg('answerCallbackQuery', { callback_query_id: cq.id, text, show_alert: alert });

    // الأزرار دي للأدمن بس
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

    // بيشيل الأزرار ويكتب الحالة جوه نفس الرسالة
    await tg('editMessageText', {
      chat_id: cq.message.chat.id,
      message_id: cq.message.message_id,
      text: `${cq.message.text}\n\n${label}`,
    });

    // إشعار للعميل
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
