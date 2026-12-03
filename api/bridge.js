(function () {
  var tg = window.Telegram && window.Telegram.WebApp;
  var initData = tg ? tg.initData : '';
  var tgUser = tg && tg.initDataUnsafe ? tg.initDataUnsafe.user : null;
  if (tg) { tg.ready(); tg.expand(); }

  var isAr = function () { return state.lang === 'ar'; };

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function normDigits(v) {
    return String(v == null ? '' : v)
      .replace(/[\u0660-\u0669]/g, function (d) { return String(d.charCodeAt(0) - 0x0660); })
      .replace(/[\u06F0-\u06F9]/g, function (d) { return String(d.charCodeAt(0) - 0x06F0); });
  }

  function normPhone(v) {
    var p = normDigits(v).replace(/[\s\-()+]/g, '');
    if (p.length === 12 && p.indexOf('20') === 0) p = '0' + p.slice(2);
    return p;
  }

  // تحويل الأرقام العربية لإنجليزي أثناء الكتابة
  document.addEventListener('input', function (e) {
    var el = e.target;
    if (!el || (el.id !== 'usdtAmount' && el.id !== 'phoneInput')) return;
    var v = normDigits(el.value);
    if (v !== el.value) el.value = v;
  }, true);

  // حقل الكمية نص عشان يقبل الأرقام العربية
  var amt = document.getElementById('usdtAmount');
  if (amt) { amt.type = 'text'; amt.setAttribute('inputmode', 'decimal'); }

  // التحقق قبل المتابعة
  var _goNext = window.goNext;
  window.goNext = function () {
    var ph = document.getElementById('phoneInput');
    if (ph) ph.value = normPhone(ph.value);

    var a = document.getElementById('usdtAmount');
    var av = a ? a.value.trim() : '';
    if (av && !/^\d+(\.\d+)?$/.test(av)) {
      document.getElementById('formError').textContent =
        isAr() ? 'اكتب الكمية بأرقام بس' : 'Enter a valid amount';
      return;
    }
    return _goNext.apply(this, arguments);
  };

  // ترجمة أخطاء السيرفر لرسائل واضحة
  var ERRS = {
    'bad amount':       ['الكمية غير صحيحة', 'Invalid amount'],
    'bad type':         ['نوع الطلب غير صحيح', 'Invalid order type'],
    'bad network':      ['الشبكة غير مدعومة', 'Unsupported network'],
    'bad method':       ['طريقة الدفع غير صحيحة', 'Invalid payment method'],
    'bad wallet':       ['عنوان المحفظة غير صحيح', 'Invalid wallet address'],
    'bad phone':        ['رقم المحفظة المصرية غير صحيح', 'Invalid Egyptian wallet number'],
    'missing initData': ['افتح الصفحة من زرار البوت عشان الطلب يوصل', 'Open the page from the bot button'],
    'invalid signature':['افتح الصفحة من زرار البوت تاني', 'Reopen the page from the bot button'],
    'expired':          ['انتهت الجلسة، افتح الصفحة من البوت تاني', 'Session expired, reopen from the bot']
  };

  function errMsg(m) {
    m = m || '';
    if (m.indexOf('admin notify failed') === 0) {
      return (isAr() ? 'تعذر إرسال الطلب للبوت: ' : 'Could not notify the bot: ') +
        m.replace('admin notify failed: ', '');
    }
    var k = ERRS[m];
    if (k) return isAr() ? k[0] : k[1];
    return isAr() ? 'تعذر إرسال الطلب، حاول تاني' : 'Could not send the order';
  }

  // إرسال الطلب للسيرفر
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
      var j = await r.json().catch(function () { return {}; });
      if (!r.ok) throw new Error(j.error || ('HTTP ' + r.status));
      document.getElementById('doneId').textContent = j.id;
      document.getElementById('secPay').classList.add('hidden');
      document.getElementById('secDone').classList.remove('hidden');
      state.pending = null;
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (e) {
      toast(errMsg(e.message));
    } finally {
      btn.disabled = false;
    }
  };

  // عرض طلبات المستخدم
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
          '<div>' + t('date') + '<b>' + new Date(o.ts).toLocaleString(isAr() ? 'ar-EG' : 'en-US') + '</b></div>' +
          '</div></div>';
      }).join('');
    } catch (e) {
      box.innerHTML = '<div class="card empty">' +
        (isAr() ? 'افتح الصفحة من تليجرام عشان تشوف طلباتك' : 'Open from Telegram to see your orders') +
        '</div>';
    }
  };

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
      : (isAr() ? 'زائر' : 'Guest');
    var handle = tgUser && tgUser.username
      ? '@' + tgUser.username
      : (isAr() ? 'افتح الصفحة من تليجرام' : 'Open from Telegram');

    card.innerHTML = avatar +
      '<div style="min-width:0">' +
      '<div style="font-weight:800;color:#0B1733;font-size:15px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(name) + '</div>' +
      '<div style="font-size:12px;color:#64748B;font-weight:600">' + esc(handle) + '</div>' +
      '</div>';
    wrap.insertBefore(card, tabs);
  }

  function register() {
    if (!initData) return;
    fetch('/api/me', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ initData: initData })
    }).catch(function () {});
  }

  renderProfile();
  register();
})();
