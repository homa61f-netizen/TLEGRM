(function () {
  var tg = window.Telegram && window.Telegram.WebApp;
  var initData = tg ? tg.initData : '';
  var tgUser = tg && tg.initDataUnsafe ? tg.initDataUnsafe.user : null;
  if (tg) { tg.ready(); tg.expand(); }

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  // كارت الحساب: اسم وصورة من تليجرام
  function renderProfile() {
    var wrap = document.querySelector('.wrap');
    var tabs = document.querySelector('.tabs');
    if (!wrap || !tabs || document.getElementById('profileCard')) return;

    var card = document.createElement('div');
    card.id = 'profileCard';
    card.style.cssText =
      'display:flex;align-items:center;gap:12px;background:#fff;' +
      'border:1px solid rgba(37,99,235,.10);border-radius:18px;padding:12px 14px;' +
      'margin-bottom:16px;box-shadow:0 10px 24px -18px rgba(30,64,175,.4)';

    var avatar = tgUser && tgUser.photo_url
      ? '<img src="' + esc(tgUser.photo_url) + '" alt="" style="width:46px;height:46px;border-radius:50%;object-fit:cover;box-shadow:0 0 0 3px #EAF1FE">'
      : '<div style="width:46px;height:46px;border-radius:50%;background:linear-gradient(145deg,#3B82F6,#1D4ED8);color:#fff;display:grid;place-items:center;font-weight:800;font-size:18px">' +
        esc(tgUser && tgUser.first_name ? tgUser.first_name[0].toUpperCase() : '?') + '</div>';

    var name = tgUser
      ? [tgUser.first_name, tgUser.last_name].filter(Boolean).join(' ')
      : (state.lang === 'ar' ? 'زائر' : 'Guest');
    var handle = tgUser && tgUser.username
      ? '@' + tgUser.username
      : (state.lang === 'ar' ? 'افتح الصفحة من تليجرام' : 'Open from Telegram');

    card.innerHTML = avatar +
      '<div style="min-width:0">' +
      '<div style="font-weight:800;color:#0B1733;font-size:15px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(name) + '</div>' +
      '<div style="font-size:12px;color:#64748B;font-weight:600">' + esc(handle) + '</div>' +
      '</div>';
    wrap.insertBefore(card, tabs);
  }

  // تسجيل المستخدم في السيرفر
  function register() {
    if (!initData) return;
    fetch('/api/me', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ initData: initData })
    }).catch(function () {});
  }

  // إرسال الطلب للسيرفر بدل localStorage
  window.submitOrder = async function () {
    var p = state.pending;
    if (!p) return;
    var btn = document.getElementById('btnConfirm');
    btn.disabled = true;
    try {
      var r = await fetch('/api/order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ initData: initData, order: p })
      });
      var j = await r.json();
      if (!r.ok) throw new Error(j.error || 'failed');
      document.getElementById('doneId').textContent = j.id;
      document.getElementById('secPay').classList.add('hidden');
      document.getElementById('secDone').classList.remove('hidden');
      state.pending = null;
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (e) {
      toast(state.lang === 'ar' ? 'تعذر إرسال الطلب، حاول تاني' : 'Could not send the order');
    } finally {
      btn.disabled = false;
    }
  };

  // عرض طلبات المستخدم من السيرفر
  window.renderOrders = async function () {
    var box = document.getElementById('ordersList');
    try {
      var r = await fetch('/api/orders?initData=' + encodeURIComponent(initData));
      var j = await r.json();
      if (!r.ok) throw new Error(j.error);
      if (!j.orders.length) {
        box.innerHTML = '<div class="card empty">' + t('noOrders') + '</div>';
        return;
      }
      var map = { processing: ['stP', 'b-p'], done: ['stD', 'b-d'], rejected: ['stR', 'b-r'] };
      box.innerHTML = j.orders.map(function (o) {
        var s = map[o.status] || map.processing;
        return '<div class="order"><div class="order-top"><span class="order-id">' + esc(o.id) + '</span>' +
          '<span class="badge ' + s[1] + '">' + t(s[0]) + '</span></div>' +
          '<div class="grid2">' +
          '<div>' + t('netLbl') + '<b>' + (o.type === 'buy' ? t('typeBuy') : t('typeSell')) + ' · USDT ' + esc(o.net) + '</b></div>' +
          '<div>' + t('qty') + '<b>' + fmt(o.usdt) + ' USDT</b></div>' +
          '<div>' + t('total') + '<b>' + fmt(o.egp) + ' EGP</b></div>' +
          '<div>' + t('date') + '<b>' + new Date(o.ts).toLocaleString(state.lang === 'ar' ? 'ar-EG' : 'en-US') + '</b></div>' +
          '</div></div>';
      }).join('');
    } catch (e) {
      box.innerHTML = '<div class="card empty">' +
        (state.lang === 'ar' ? 'افتح الصفحة من تليجرام عشان تشوف طلباتك' : 'Open from Telegram to see your orders') +
        '</div>';
    }
  };

  renderProfile();
  register();
})();
