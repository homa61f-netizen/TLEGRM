const crypto = require('crypto');
const path = require('path');
const express = require('express');

const app = express();
app.use(express.json({ limit: '100kb' }));

/* ================= الإعدادات ================= */
// الأسعار لازم تكون نفس الأسعار في index.html (CONFIG)
const PRICES = { buy: 55, sell: 54 };
const LIMITS = { min: 10, max: 5000 };
const NETWORKS = {
  TRC20: { re: /^T[1-9A-HJ-NP-Za-km-z]{33}$/ },
  BEP20: { re: /^0x[a-fA-F0-9]{40}$/ },
};
const PHONE_RE = /^01[0125]\d{8}$/;
const SITE_URL = process.env.SITE_URL || 'https://xcx-vert.vercel.app';

/* ================= أدوات ================= */
function httpError(status, message) {
  const e = new Error(message);
  e.status = status;
  return e;
}

function normDigits(v) {
  return String(v ?? '')
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06F0));
}

function normPhone(v) {
  let p = normDigits(v).replace(/[\s\-()+]/g, '');
  if (p.length === 12 && p.startsWith('20')) p = '0' + p.slice(2);
  return p;
}

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function genId() {
  return 'BV-' + Date.now().toString(36).toUpperCase().slice(-5) +
    crypto.randomBytes(2).toString('hex').toUpperCase();
}

// التحقق من توقيع تليجرام: بيثبت إن المستخدم فعلاً صاحب الحساب
function validateInitData(initData) {
  if (!initData) throw httpError(401, 'missing initData');
  const params = new URLSearchParams(initData);
  const hash = params.get('hash');
  params.delete('hash');

  const dataCheck = [...params.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join('\n');

  const secret = crypto.createHmac('sha256', 'WebAppData').update(process.env.BOT_TOKEN || '').digest();
  const calc = crypto.createHmac('sha256', secret).update(dataCheck).digest('hex');

  if (!hash || calc.length !== hash.length ||
      !crypto.timingSafeEqual(Buffer.from(calc), Buffer.from(hash))) {
    throw httpError(401, 'invalid signature');
  }
  const authDate = Number(params.get('auth_date'));
  if (!authDate || Date.now() / 1000 - authDate > 86400) throw httpError(401, 'expired');

  return JSON.parse(params.get('user'));
}

async function redis(...cmd) {
  const r = await fetch(process.env.UPSTASH_REDIS_REST_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.UPSTASH_REDIS_REST_TOKEN}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(cmd),
  });
  const j = await r.json();
  if (j.error) throw new Error(j.error);
  return j.result;
}

async function tg(method, body) {
  const r = await fetch(`https://api.telegram.org/bot${process.env.BOT_TOKEN}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return r.json();
}

async function upsertUser(u) {
  const profile = {
    id: u.id,
    name: [u.first_name, u.last_name].filter(Boolean).join(' '),
    username: u.username || '',
    photo: u.photo_url || '',
  };
  await redis('SET', `user:${u.id}`, JSON.stringify(profile));
  return profile;
}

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

/* ================= الصفحة ================= */
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

/* ================= API ================= */

// تسجيل المستخدم
app.post('/api/me', async (req, res) => {
  try {
    const user = validateInitData(req.body?.initData);
    res.json(await upsertUser(user));
  } catch (e) {
    res.status(e.status || 500).json({ error: e.message });
  }
});

// إنشاء طلب وإرساله للبوت
app.post('/api/order', async (req, res) => {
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

    // نبعت للبوت الأول، ولو فشل ما نحفظش الطلب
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
});

// طلبات المستخدم
app.get('/api/orders', async (req, res) => {
  try {
    const user = validateInitData(req.query.initData);
    const ids = (await redis('LRANGE', `user:${user.id}:orders`, 0, 49)) || [];
    if (!ids.length) return res.json({ orders: [] });
    const raw = await redis('MGET', ...ids.map((id) => `order:${id}`));
    res.json({ orders: raw.filter(Boolean).map((s) => JSON.parse(s)) });
  } catch (e) {
    res.status(e.status || 500).json({ error: e.message });
  }
});

// Webhook البوت: /start و/id وأزرار القبول والرفض
app.post('/api/telegram', async (req, res) => {
  if (req.headers['x-telegram-bot-api-secret-token'] !== process.env.WEBHOOK_SECRET) {
    return res.status(403).end();
  }
  const upd = req.body || {};
  try {
    const msg = upd.message;
    if (msg && msg.text) {
      const text = msg.text.trim();
      const chatId = msg.chat.id;

      if (text.startsWith('/start')) {
        await tg('sendMessage', {
          chat_id: chatId,
          text: welcomeText(),
          parse_mode: 'HTML',
          reply_markup: {
            inline_keyboard: [[{ text: '🚀 فتح المنصة', web_app: { url: SITE_URL } }]],
          },
        });
        return res.send('ok');
      }

      if (text === '/id') {
        await tg('sendMessage', {
          chat_id: chatId,
          text: `ID بتاعك: <code>${msg.from.id}</code>`,
          parse_mode: 'HTML',
        });
        return res.send('ok');
      }
    }

    const cq = upd.callback_query;
    if (!cq) return res.send('ok');

    const answer = (text, alert = false) =>
      tg('answerCallbackQuery', { callback_query_id: cq.id, text, show_alert: alert });

    if (String(cq.from.id) !== String(process.env.ADMIN_CHAT_ID)) {
      await answer('غير مصرح', true);
      return res.send('ok');
    }

    const [action, id] = String(cq.data || '').split(':');
    const raw = await redis('GET', `order:${id}`);
    if (!raw) {
      await answer('الطلب مش موجود');
      return res.send('ok');
    }

    const order = JSON.parse(raw);
    if (order.status !== 'processing') {
      await answer('الطلب اتعالج قبل كده');
      return res.send('ok');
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
  res.send('ok');
});

// أي مسار تاني
app.use((req, res) => res.status(404).end());

module.exports = app;

// تشغيل محلي: node server.js
if (require.main === module) {
  const port = process.env.PORT || 3000;
  app.listen(port, () => console.log(`http://localhost:${port}`));
}
