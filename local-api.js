/* 示範模式：沒有伺服器時（例如放在 GitHub Pages），app.js 會改用這支檔案，
   把菜單、會員、訂單都放在「這個瀏覽器」的 localStorage 裡。
   回傳格式和 server.js 的 /api 完全一致，所以其他頁面程式不用分兩套。
   注意：資料不會跨瀏覽器、不會跨裝置，清除瀏覽器資料就消失；密碼只在本機雜湊，不具備真正的帳號安全。 */
window.LocalAPI = (function () {
  const COUPON = { code: 'GOOD50', min: 200, off: 50 };
  const PAYS = ['card', 'linepay', 'easycard', 'cash'];
  const TIMES = []; for (let m = 8 * 60; m <= 12 * 60; m += 15) TIMES.push(String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'));
  const REC_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const newRecovery = () => { let c = ''; for (const b of rnd(12)) c += REC_CHARS[b % REC_CHARS.length]; return c.replace(/(.{4})(?=.)/g, '$1-'); };
  const normRec = v => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
  const ID_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

  const store = {
    get: (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { throw new Error('瀏覽器不允許儲存資料（是不是開了無痕模式？）'); } }
  };
  const bad = m => new Error(m);
  const rnd = n => { const a = new Uint8Array(n); crypto.getRandomValues(a); return a; };
  const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
  const unhex = h => new Uint8Array(h.match(/../g).map(x => parseInt(x, 16)));
  const digits = s => String(s || '').replace(/\D/g, '');
  const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
  const taipei = (d = new Date()) => {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(d).map(x => [x.type, x.value]));
    return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
  };
  async function hashPw(pw, saltHex) {
    const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveBits']);
    return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: unhex(saltHex), iterations: 100000, hash: 'SHA-256' }, k, 256));
  }

  /* ---- 菜單 ---- */
  let menuRaw = null;
  async function loadMenu() {
    if (!menuRaw) {
      const r = await fetch('data/menu.json'); if (!r.ok) throw bad('讀不到菜單檔 data/menu.json');
      menuRaw = await r.json();
    }
    const m = JSON.parse(JSON.stringify(menuRaw));
    m.items = m.items.filter(i => i.active !== false);
    const live = new Set(m.items.map(i => i.id));
    m.items.forEach(i => { i.pair = (i.pair || []).filter(p => live.has(p)); i.options = i.options || []; delete i.active; });
    m.combos = (m.combos || []).filter(c => c.active !== false && c.fixed.every(f => live.has(f)) && c.slots.every(s => live.has(s.def)));
    m.combos.forEach(c => delete c.active);
    return m;
  }

  /* ---- 訂單計算（規則與 server.js 的 priceCart / createOrder 相同） ---- */
  function priceCart(lines, menu) {
    if (!Array.isArray(lines) || !lines.length) throw bad('購物車是空的');
    if (lines.length > 30) throw bad('品項數量過多');
    const items = new Map(menu.items.map(i => [i.id, i])), combos = new Map(menu.combos.map(c => [c.id, c]));
    const out = [];
    for (const l of lines) {
      const qty = Number(l && l.qty);
      if (!Number.isInteger(qty) || qty < 1 || qty > 20) throw bad('數量必須是 1 到 20');
      if (l.type === 'item') {
        const it = items.get(Number(l.id)); if (!it) throw bad('購物車中有已下架或不存在的品項，請回到購物車重新確認');
        out.push({ type: 'item', ref: String(it.id), name: it.name, detail: '', unit: it.price, qty, contents: [] });
      } else if (l.type === 'combo') {
        const c = combos.get(String(l.id)); if (!c) throw bad('購物車中有已下架或不存在的套餐，請回到購物車重新確認');
        const picks = Array.isArray(l.picks) ? l.picks.map(Number) : [];
        if (picks.length !== c.slots.length) throw bad(`套餐「${c.name}」的飲料選擇不完整`);
        let unit = c.price; const names = [];
        c.slots.forEach((s, k) => {
          const p = items.get(picks[k]), def = items.get(s.def);
          if (!p || p.cat !== s.cat) throw bad(`套餐「${c.name}」的${s.label}選擇無效`);
          unit += Math.max(0, p.price - def.price); names.push(p.name);
        });
        out.push({ type: 'combo', ref: c.id, name: c.name, detail: names.join('、'), unit, qty, contents: [...c.fixed.map(f => items.get(f).name), ...names] });
      } else throw bad('購物車資料有誤');
    }
    return { lines: out, subtotal: out.reduce((a, x) => a + x.unit * x.qty, 0) };
  }
  const view = (o, withItems = true) => {
    const { key, userId, ...v } = o;
    if (!withItems) delete v.items;
    return v;
  };
  const orders = () => store.get('bk_local_orders', []);
  const saveOrders = a => store.set('bk_local_orders', a);
  const me = () => { const id = store.get('bk_local_me', null); const u = id && store.get('bk_local_users', []).find(x => x.id === id); return u ? { id: u.id, email: u.email, name: u.name, phone: u.phone } : null; };
  const find = (id, key) => {
    const o = orders().find(x => x.id === String(id).toUpperCase()), u = me();
    if (!o || !((key && key === o.key) || (u && o.userId === u.id))) throw bad('找不到訂單');
    return o;
  };

  async function createOrder(b) {
    const menu = await loadMenu(), { lines, subtotal } = priceCart(b.lines, menu), u = me();
    const mode = b.mode === 'takeaway' ? 'takeaway' : b.mode === 'dinein' ? 'dinein' : null; if (!mode) throw bad('請選擇內用或外帶');
    const service = mode === 'dinein' ? (b.service === 'counter' ? 'counter' : 'table') : 'takeaway', pay = String(b.pay);
    if (!PAYS.includes(pay)) throw bad('請選擇付款方式');
    if (mode === 'dinein' && service === 'table' && pay === 'cash') throw bad('桌邊服務僅限線上付款');
    const name = str(b.name, 20), phone = digits(b.phone);
    if (!name) throw bad('請填寫稱呼'); if (phone.length < 8 || phone.length > 15) throw bad('請填寫正確的聯絡電話');
    let table = '', date = '', time = '';
    if (mode === 'dinein') { table = str(String(b.table || ''), 3); if (!/^[1-8]$/.test(table)) throw bad('請選擇桌號'); }
    else {
      /* 外帶一律限當日取餐：日期由程式決定，不接受傳進來的日期 */
      const now = taipei(); date = now.date; time = str(b.time, 5);
      if (!TIMES.includes(time)) throw bad('請選擇取餐時間');
      if (time <= now.time) throw bad('取餐時間已經過了，請選擇今天之後的時段');
    }
    const useCoupon = String(b.coupon || '').toUpperCase() === COUPON.code;
    if (useCoupon && subtotal < COUPON.min) throw bad(`優惠券需消費滿 $${COUPON.min}`);
    const discount = useCoupon ? COUPON.off : 0, all = orders(), created = new Date().toISOString();
    let id; do { id = 'AM' + [...rnd(8)].map(x => ID_CHARS[x % ID_CHARS.length]).join(''); } while (all.some(o => o.id === id));
    const o = { id, key: hex(rnd(16)), userId: u ? u.id : null, mode, service, pay, name, phone, table, date, time, subtotal, discount, total: subtotal - discount,
      coupon: useCoupon ? COUPON.code : '', paid: pay === 'cash' ? '待現金付款' : '已付款', stage: 0, created, paymentAt: pay === 'cash' ? '' : created, ready: '', done: '', items: lines };
    all.push(o); saveOrders(all.slice(-200));
    return { id, key: o.key, order: view(o) };
  }

  /* ---- 路由：與 server.js 的 /api 一一對應 ---- */
  async function handle(url, opt) {
    const u = new URL(url, location.href), p = u.pathname.replace(/^.*?\/api\//, 'api/').replace(/\/+$/, ''), m = (opt.method || 'GET').toUpperCase(), b = opt.body || {};
    let mm;
    if (m === 'GET' && p === 'api/menu') return loadMenu();
    if (m === 'GET' && p === 'api/store') { const r = await fetch('data/store.json'); return r.ok ? r.json() : {}; }
    if (m === 'GET' && p === 'api/me') return { user: me(), demo: true, coupon: COUPON, local: true };

    if (m === 'POST' && p === 'api/register') {
      const email = str(b.email, 120).toLowerCase(), name = str(b.name, 20), phone = digits(b.phone), pw = typeof b.password === 'string' ? b.password : '';
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw bad('Email 格式不正確'); if (!name) throw bad('請填寫稱呼');
      if (phone && (phone.length < 8 || phone.length > 15)) throw bad('電話格式不正確'); if (pw.length < 8 || pw.length > 200) throw bad('密碼至少 8 個字元');
      const users = store.get('bk_local_users', []); if (users.some(x => x.email === email)) throw bad('這個 Email 已經註冊過了');
      const salt = hex(rnd(16)), user = { id: Date.now(), email, name, phone, salt, hash: await hashPw(pw, salt) };
      const recovery = newRecovery(); user.recSalt = hex(rnd(16)); user.recHash = await hashPw(normRec(recovery), user.recSalt);
      users.push(user); store.set('bk_local_users', users); store.set('bk_local_me', user.id);
      return { user: { id: user.id, email, name, phone }, recovery };
    }
    if (m === 'POST' && p === 'api/login') {
      const email = str(b.email, 120).toLowerCase(), pw = typeof b.password === 'string' ? b.password.slice(0, 200) : '';
      const user = store.get('bk_local_users', []).find(x => x.email === email);
      if (!user || (await hashPw(pw, user.salt)) !== user.hash) throw bad('Email 或密碼不正確');
      store.set('bk_local_me', user.id); return { user: { id: user.id, email: user.email, name: user.name, phone: user.phone } };
    }
    if (m === 'POST' && p === 'api/reset-password') {
      const email = str(b.email, 120).toLowerCase(), code = normRec(b.code), pw = typeof b.password === 'string' ? b.password : '';
      if (pw.length < 8 || pw.length > 200) throw bad('新密碼至少 8 個字元');
      const users = store.get('bk_local_users', []), u = users.find(x => x.email === email);
      if (!u || !u.recHash || code.length !== 12 || (await hashPw(code, u.recSalt)) !== u.recHash) throw bad('Email 或復原碼不正確（沒有復原碼的帳號，請登入後到「我的訂單」頁產生）');
      u.salt = hex(rnd(16)); u.hash = await hashPw(pw, u.salt);
      const recovery = newRecovery(); u.recSalt = hex(rnd(16)); u.recHash = await hashPw(normRec(recovery), u.recSalt);
      store.set('bk_local_users', users); try { localStorage.removeItem('bk_local_me'); } catch (e) {}
      return { ok: true, recovery };
    }
    if (m === 'POST' && p === 'api/recovery') {
      const cu = me(); if (!cu) throw bad('請先登入');
      const users = store.get('bk_local_users', []), u = users.find(x => x.id === cu.id);
      if ((await hashPw(typeof b.password === 'string' ? b.password.slice(0, 200) : '', u.salt)) !== u.hash) throw bad('密碼不正確');
      const recovery = newRecovery(); u.recSalt = hex(rnd(16)); u.recHash = await hashPw(normRec(recovery), u.recSalt);
      store.set('bk_local_users', users); return { recovery };
    }
    if (m === 'POST' && p === 'api/change-password') {
      const cu = me(); if (!cu) throw bad('請先登入');
      const users = store.get('bk_local_users', []), u = users.find(x => x.id === cu.id), np = typeof b.newPassword === 'string' ? b.newPassword : '';
      if ((await hashPw(typeof b.password === 'string' ? b.password.slice(0, 200) : '', u.salt)) !== u.hash) throw bad('目前的密碼不正確');
      if (np.length < 8 || np.length > 200) throw bad('新密碼至少 8 個字元');
      u.salt = hex(rnd(16)); u.hash = await hashPw(np, u.salt); store.set('bk_local_users', users); return { ok: true };
    }
    if (m === 'POST' && p === 'api/logout') { try { localStorage.removeItem('bk_local_me'); } catch (e) {} return { ok: true }; }

    if (m === 'POST' && p === 'api/orders') return createOrder(b);
    if (m === 'GET' && p === 'api/orders') {
      const user = me(); if (!user) throw bad('請先登入');
      return { orders: orders().filter(o => o.userId === user.id).reverse().slice(0, 50).map(o => ({ ...view(o, false), key: o.key, summary: o.items.map(x => ({ name: x.name, qty: x.qty })) })) };
    }
    if (m === 'POST' && p === 'api/orders/lookup') {
      const o = orders().find(x => x.id === str(b.id, 20).toUpperCase()), ph = digits(b.phone);
      if (!o || !ph || o.phone !== ph) throw bad('找不到訂單，請確認編號與下單時填的電話'); return { id: o.id, key: o.key };
    }
    if ((mm = p.match(/^api\/orders\/([A-Za-z0-9]{4,20})$/)) && m === 'GET') return { order: view(find(mm[1], u.searchParams.get('key'))), demo: true };
    if ((mm = p.match(/^api\/orders\/([A-Za-z0-9]{4,20})\/advance$/)) && m === 'POST') {
      const all = orders(), o = find(mm[1], str(b.key, 40)), t = all.find(x => x.id === o.id);
      if (t.stage >= 3) throw bad('訂單已完成');
      t.stage++; const now = new Date().toISOString(); if (t.stage === 2) t.ready = now; if (t.stage === 3) { t.done = now; if (t.pay === 'cash') t.paid = '已付款'; }
      saveOrders(all); return { order: view(t) };
    }
    throw bad('找不到這個 API');
  }
  return { handle };
})();
