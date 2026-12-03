const crypto = require('crypto');

// الأسعار والحدود هنا (السيرفر هو اللي بيحسب الإجمالي، مش الصفحة)
const PRICES = { buy: 55, sell: 54 };
const LIMITS = { min: 10, max: 5000 };
const NETWORKS = {
  TRC20: { re: /^T[1-9A-HJ-NP-Za-km-z]{33}$/ },
  BEP20: { re: /^0x[a-fA-F0-9]{40}$/ },
};
const PHONE_RE = /^01[0125]\d{8}$/;

function httpError(status, message) {
  const e = new Error(message);
  e.status = status;
  return e;
}

// التحقق من توقيع تليجرام، وده اللي بيثبت إن المستخدم هو فعلاً صاحب الحساب
function validateInitData(initData) {
  if (!initData) throw httpError(401, 'missing initData');
  const params = new URLSearchParams(initData);
  const hash = params.get('hash');
  params.delete('hash');

  const dataCheck = [...params.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join('\n');

  const secret = crypto.createHmac('sha256', 'WebAppData').update(process.env.BOT_TOKEN).digest();
  const calc = crypto.createHmac('sha256', secret).update(dataCheck).digest('hex');

  if (!hash || calc.length !== hash.length ||
      !crypto.timingSafeEqual(Buffer.from(calc), Buffer.from(hash))) {
    throw httpError(401, 'invalid signature');
  }
  const authDate = Number(params.get('auth_date'));
  if (!authDate || Date.now() / 1000 - authDate > 86400) throw httpError(401, 'expired');

  return JSON.parse(params.get('user'));
}

// Upstash Redis عن طريق REST (مفيش مكتبات)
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

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function genId() {
  return 'BV-' + Date.now().toString(36).toUpperCase().slice(-5) +
    crypto.randomBytes(2).toString('hex').toUpperCase();
}

module.exports = {
  PRICES, LIMITS, NETWORKS, PHONE_RE,
  httpError, validateInitData, redis, tg, upsertUser, esc, genId,
};
