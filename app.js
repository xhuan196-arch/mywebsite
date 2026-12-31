/* 早安廚房：共用功能。品項、分類、套餐都放在資料庫（見 tools/menu.js），新增後 3D 街區會自動長出來 */
/* 菜單由伺服器（資料庫）提供：網頁載入時 boot() 會呼叫 api/menu 填入下面這些變數 */
let GROUPS = {}, GROUP_ORDER = [], CATS = [], ITEMS = [], COMBOS = [];
let ME = null, DEMO = false, STORE = {};
const PLAZA    = { id: '套餐',     shop: '套餐廳',   icon: '⭐', color: '#d9644a', name: '套餐廣場' };
const CHECKOUT = { id: 'checkout', shop: '結帳大樓', icon: '🧾', color: '#347653' };

/* 客製化預留：品項的 options 欄位已存在資料庫中（目前是空陣列） */
const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const readyCbs = []; let isReady = false;
window.onAppReady = f => (isReady ? f() : readyCbs.push(f));
let LOCAL = false;   /* true＝沒有伺服器，改用 local-api.js（資料存在這個瀏覽器） */
async function api(url, opt) {
  opt = opt || {};
  if (LOCAL) return window.LocalAPI.handle(url, opt);
  const init = { method: opt.method || 'GET', credentials: 'same-origin', headers: {} };
  if (opt.body !== undefined) { init.headers['Content-Type'] = 'application/json'; init.body = JSON.stringify(opt.body); }
  let r; try { r = await fetch(url, init); } catch (e) { throw new Error('無法連線到伺服器'); }
  let d = {}; try { d = await r.json(); } catch (e) {}
  if (!r.ok) throw new Error(d.error || '發生錯誤（' + r.status + '）');
  return d;
}
function applyMenu(m) {
  GROUPS = Object.fromEntries(m.groups.map(g => [g.id, { name: g.name, color: g.color }]));
  GROUP_ORDER = m.groups.map(g => g.id); CATS = m.cats; ITEMS = m.items; COMBOS = m.combos;
}
const ITEM  = id => ITEMS.find(x => x.id == id);
const COMBO = id => COMBOS.find(x => x.id === id);
const $  = (s, r) => (r || document).querySelector(s);
const $$ = (s, r) => [...(r || document).querySelectorAll(s)];
const money = n => '$' + Number(n || 0).toLocaleString('zh-TW');
const uniq = a => [...new Set(a)];
const comboCats = c => uniq([...c.fixed.map(i => ITEM(i).cat), ...c.slots.map(s => s.cat)]);

/* ===== 購物車：{ key, type:'item'|'combo', id, qty, picks:[飲料 id…] } ===== */
const cartHooks = [];
let cart = [];
let coupon = false;
try { cart = JSON.parse(sessionStorage.getItem('bk_cart2') || '[]'); coupon = sessionStorage.getItem('bk_coupon') === '1'; } catch (e) { cart = []; }

/* 菜單改過（下架、改套餐）後，瀏覽器裡舊的購物車可能有找不到的品項：整筆移除，不讓頁面壞掉 */
function sanitizeCart() {
  const ok = l => l && Number.isInteger(l.qty) && l.qty > 0 && (l.type === 'item' ? !!ITEM(l.id)
    : l.type === 'combo' ? (c => !!c && Array.isArray(l.picks) && l.picks.length === c.slots.length && c.slots.every((sl, i) => { const p = ITEM(l.picks[i]); return p && p.cat === sl.cat; }))(COMBO(l.id)) : false);
  const before = cart.length; cart = cart.filter(ok);
  if (cart.length !== before) { save(); return before - cart.length; }
  return 0;
}
function save() {
  try { sessionStorage.setItem('bk_cart2', JSON.stringify(cart)); sessionStorage.setItem('bk_coupon', coupon ? '1' : '0'); } catch (e) {}
  header();
  cartHooks.forEach(f => { try { f(); } catch (e) { console.error(e); } });
}
function comboPrice(c, picks) {
  let p = c.price;
  c.slots.forEach((s, i) => { const d = ITEM((picks || [])[i] || s.def).price - ITEM(s.def).price; if (d > 0) p += d; });
  return p;
}
function lineView(l) {
  if (l.type === 'combo') {
    const c = COMBO(l.id), picks = l.picks && l.picks.length ? l.picks : c.slots.map(s => s.def);
    const unit = comboPrice(c, picks);
    return { key: l.key, type: 'combo', id: l.id, name: c.name, img: c.img, qty: l.qty, unit, total: unit * l.qty,
             parts: [...c.fixed.map(i => ITEM(i).name), ...picks.map(i => ITEM(i).name)] };
  }
  const x = ITEM(l.id);
  return { key: l.key, type: 'item', id: l.id, name: x.name, img: x.img, qty: l.qty, unit: x.price, total: x.price * l.qty, parts: [] };
}
const views = () => cart.map(lineView);
const qty = () => cart.reduce((a, b) => a + b.qty, 0);
const subtotal = () => views().reduce((s, v) => s + v.total, 0);
const discount = () => (coupon && subtotal() >= 200 ? 50 : 0);
const total = () => Math.max(0, subtotal() - discount());

/* fromReco：這份是從「推薦搭配」加的。推薦加進來的餐點不會再產生新的推薦，避免一直連鎖下去 */
function addLine(line, fromReco) {
  const f = cart.find(l => l.key === line.key);
  if (f) { f.qty += 1; if (!fromReco) f.reco = false; } else cart.push({ ...line, qty: 1, reco: !!fromReco });
  save();
}
function addReco(id) { addLine({ key: 'i' + id, type: 'item', id }, true); toast('已加入購物車'); if (typeof cityUI !== 'undefined' && cityUI.afterAdd) cityUI.afterAdd(id, true); }
function add(id) { addLine({ key: 'i' + id, type: 'item', id }); toast('已加入購物車'); if (typeof cityUI !== 'undefined' && cityUI.afterAdd) cityUI.afterAdd(id); }
function addCombo(id, picks) {
  const c = COMBO(id);
  picks = picks && picks.length ? picks : c.slots.map(s => s.def);
  addLine({ key: 'c' + id + ':' + picks.join(','), type: 'combo', id, picks });
  toast('套餐已加入購物車');
}
function comboPicks(id, uid) {
  const c = COMBO(id);
  return c.slots.map((sl, i) => { const el = document.querySelector(`select[data-uid="${uid}"][data-slot="${i}"]`); return el ? +el.value : sl.def; });
}
function addComboFromDom(id, uid) { addCombo(id, comboPicks(id, uid)); }
function change(key, d) {
  const l = cart.find(x => x.key === key); if (!l) return;
  l.qty += d; if (l.qty <= 0) cart = cart.filter(x => x !== l);
  save(); renderCart();
}
function toast(t) {
  const e = $('#toast'); if (!e) return;
  e.textContent = t; e.classList.add('show');
  clearTimeout(toast._t); toast._t = setTimeout(() => e.classList.remove('show'), 2100);
}

function header() {
  const h = $('#header'); if (!h) return;
  const here = location.pathname.split('/').pop() || 'index.html';
  const a = (href, t) => `<a href="${href}"${here === href ? ' aria-current="page"' : ''}>${t}</a>`;
  h.innerHTML = `<header class="topbar"><div class="wrap nav"><a class="brand" href="index.html"><span class="mark" aria-hidden="true">☀</span>早安廚房</a><nav class="navlinks" aria-label="主選單">${a('index.html', '首頁')}${a('menu.html', '菜單')}${a('lookup.html', '查詢訂單')}${ME ? a('account.html', '👤 ' + esc(ME.name)) : a('login.html', '會員登入')}</nav><div class="nav-actions"><a class="btn light" href="cart.html" aria-label="購物車，共 ${qty()} 件">🛒 <span class="count" id="cart-count">${qty()}</span></a></div></div></header>`;
}
function footer() {
  const f = $('#footer'); if (!f) return;
  const v = k => { const t = STORE[k]; return !t || t === '待補' ? '<span class="tbd">待補</span>' : esc(t); };
  f.innerHTML = `<footer class="footer"><div class="wrap foot"><div class="foot-info"><b>${esc(STORE.name || '早安廚房')}</b><dl><dt>營業時間</dt><dd>${v('hours')}</dd><dt>地址</dt><dd>${v('address')}</dd><dt>電話</dt><dd>${v('phone')}</dd><dt>取餐位置</dt><dd>${v('pickup')}</dd><dt>備餐時間</dt><dd>${v('prep')}</dd><dt>過敏原提醒</dt><dd>${v('allergen')}</dd></dl>${STORE.note ? `<p class="muted">${esc(STORE.note)}</p>` : ''}</div><div class="foot-copy"><span>© 2026 早安廚房 Breakfast Kitchen</span><span>把每天的第一餐，變成美好開始 ☀</span></div></div></footer>`;
}
/* 備餐時間／份量／過敏原：品項有填才顯示，沒填就不顯示（不放假資料）。資料來自品項的 info 欄位 */
function infoLine(x) {
  const i = x.info || {}, a = [];
  if (i.prep) a.push('⏱ 約 ' + esc(i.prep) + ' 分鐘');
  if (i.portion) a.push('份量 ' + esc(i.portion));
  if (i.allergens && i.allergens.length) a.push('⚠ 含 ' + esc([].concat(i.allergens).join('、')));
  return a.length ? `<p class="info-line">${a.join('　·　')}</p>` : '';
}
function foodCard(x) {
  return `<article class="food-card"><img src="${x.img}" alt="${x.name}"><div class="food-body"><h3>${x.name}</h3><p>${x.desc}</p>${infoLine(x)}<div class="food-bottom"><span class="price">${money(x.price)}</span><button class="add" onclick="add(${x.id})" aria-label="加入${x.name}">＋</button></div></div></article>`;
}
function drinkOptions(s, selected) {
  const base = ITEM(s.def).price;
  return ITEMS.filter(i => i.cat === s.cat).map(i => {
    const d = i.price - base;
    return `<option value="${i.id}" ${i.id === selected ? 'selected' : ''}>${i.name}${d > 0 ? `（補 ${money(d)}）` : ''}</option>`;
  }).join('');
}
function comboCard(c, opt) {
  opt = opt || {};
  const uid = c.id + '-' + (opt.scope || 'm');
  const fixed = c.fixed.map(i => `<span class="chip">${ITEM(i).name}</span>`).join('');
  const slots = c.slots.map((sl, i) => `<label class="slot"><small>${sl.label}</small><select data-uid="${uid}" data-slot="${i}" onchange="comboSel('${c.id}','${uid}')">${drinkOptions(sl, sl.def)}</select></label>`).join('');
  return `<article class="combo-card" ${opt.hover ? `onmouseenter="comboHover('${c.id}')" onmouseleave="comboHover(null)"` : ''}>
    <img src="${c.img}" alt="${c.name}"><div class="combo-body"><h3>${c.name}</h3><p>${c.desc}</p>
    <div class="chips">${fixed}</div><div class="slots">${slots}</div>
    <div class="food-bottom"><span class="price" id="cp-${uid}">${money(c.price)}</span><button class="btn primary sm" onclick="addComboFromDom('${c.id}','${uid}')">加入套餐 ＋</button></div></div></article>`;
}
function comboSel(id, uid) {
  const p = document.getElementById('cp-' + uid); if (p) p.textContent = money(comboPrice(COMBO(id), comboPicks(id, uid)));
  if (window.comboHover) comboHover(id);
}
function recoHtml(ids, title) {
  ids = ids.filter(i => ITEM(i) && !cart.some(l => l.type === 'item' && l.id === i));   // 已在購物車的不再推薦
  if (!ids.length) return '';
  return `<div class="reco"><b>${title || '推薦搭配'}</b>${ids.map(i => { const x = ITEM(i); return `<button class="reco-btn" onclick="addReco(${x.id})"><img src="${x.img}" alt=""><span>${x.name}<small>${money(x.price)}</small></span><i>＋</i></button>`; }).join('')}</div>`;
}

function renderFeatured() {
  const e = $('#featured'); if (!e) return;
  const combo = COMBO('classic') || COMBOS[0];
  e.innerHTML = ITEMS.slice(0, 2).map(foodCard).join('') + (combo ? comboCard(combo, { scope: 'f' }) : '');
}
function renderStreets() {
  const e = $('#street-cards'); if (!e) return;
  e.innerHTML = GROUP_ORDER.filter(g => CATS.some(c => c.group === g)).map(g => {
    const cats = CATS.filter(c => c.group === g);
    return `<a class="street-card" style="--sc:${GROUPS[g].color}" href="menu.html?shop=${encodeURIComponent(cats[0].id)}"><b>${GROUPS[g].name}</b><span>${cats.map(c => c.icon + ' ' + c.shop).join('　')}</span><small>${uniq(cats.flatMap(c => ITEMS.filter(i => i.cat === c.id).map(i => i.name))).slice(0, 3).join('、')}</small></a>`;
  }).join('');
}
function renderMenuList() {
  const tabs = $('#tabs'), grid = $('#menu-grid'), search = $('#search');
  if (!tabs || !grid) return;
  const cats = ['全部', ...CATS.map(c => c.id), PLAZA.id];
  let active = '全部';
  function draw() {
    tabs.innerHTML = cats.map(c => `<button class="tab ${active === c ? 'active' : ''}" onclick="activeCat('${c}')">${c}</button>`).join('');
    const q = ((search && search.value) || '').trim().toLowerCase();
    const showCombo = active === '全部' || active === PLAZA.id;
    const items = active === PLAZA.id ? [] : ITEMS.filter(x => (active === '全部' || x.cat === active) && x.name.toLowerCase().includes(q));
    const combos = showCombo ? COMBOS.filter(c => c.name.toLowerCase().includes(q)) : [];
    grid.innerHTML = items.map(foodCard).join('') + combos.map(c => comboCard(c, { scope: 'l' })).join('') || '<div class="empty">沒有符合的餐點</div>';
  }
  window.activeCat = c => { active = c; draw(); };
  if (search && !search._b) { search._b = 1; search.addEventListener('input', draw); }
  draw();
}

function renderCart() {
  const e = $('#cart-items'); if (!e) return;
  const vs = views();
  e.innerHTML = vs.length ? vs.map(v => `<div class="cart-row"><img src="${v.img}" alt="${v.name}"><div><h2 class="row-title">${v.name}</h2>${v.parts.length ? `<span class="muted parts">${v.parts.join(' ＋ ')}</span><br>` : ''}<span class="muted">${money(v.unit)} / 份</span><div class="qty"><button onclick="change('${v.key}',-1)" aria-label="減少一份${esc(v.name)}">−</button><strong aria-live="polite">${v.qty}</strong><button onclick="change('${v.key}',1)" aria-label="增加一份${esc(v.name)}">＋</button></div></div><strong class="price">${money(v.total)}</strong></div>`).join('')
    : '<div class="empty">購物車是空的。<br><a href="menu.html" class="btn primary" style="margin-top:12px">前往菜單</a></div>';
  const set = (id, v) => { const n = $(id); if (n) n.textContent = v; };
  set('#subtotal', money(subtotal())); set('#discount', '-' + money(discount())); set('#total', money(total()));
  const note = $('#coupon-note');
  if (note) note.textContent = coupon ? (subtotal() >= 200 ? '已套用優惠券，折抵 $50' : '小計未滿 $200，暫不折抵') : '優惠碼 GOOD50：滿 $200 折 $50';
  const r = $('#cart-reco');
  if (r) {
    const inCart = cart.filter(l => l.type === 'item').map(l => l.id);
    const picks = uniq(cart.flatMap(l => l.type === 'item' && !l.reco ? ITEM(l.id).pair : [])).filter(i => !inCart.includes(i));
    r.innerHTML = picks.length ? recoHtml(picks.slice(0, 3), '再加一點？推薦搭配') : '';
  }
  header();
}
function applyCoupon() {
  const v = ($('#coupon-code') || {}).value;
  coupon = (v || '').trim().toUpperCase() === 'GOOD50';
  save(); renderCart(); toast(coupon ? '優惠券已套用' : '優惠券代碼無效');
}
function goCheckout() { if (!qty()) { alert('請先加入餐點'); return; } location.href = 'checkout.html'; }
function renderCheckoutSummary() {
  const set = (id, v) => { const n = $(id); if (n) n.textContent = v; };
  set('#subtotal', money(subtotal())); set('#discount', '-' + money(discount())); set('#total', money(total()));
  const box = $('#checkout-items');
  if (box) box.innerHTML = views().length ? views().map(v => `<div class="co-row"><div><strong>${esc(v.name)} × ${v.qty}</strong>${v.parts.length ? `<small class="muted">${v.parts.map(esc).join(' ＋ ')}</small>` : ''}</div><span>${money(v.total)}</span></div>`).join('')
    : '<p class="muted">購物車是空的。<a href="menu.html">前往菜單</a></p>';
  const mem = $('#checkout-member');
  if (mem) {
    mem.innerHTML = ME ? `已登入為 ${esc(ME.name)}，這筆訂單會記在你的會員頁。` : '<a href="login.html?next=checkout.html">登入會員</a>後，訂單會記在會員頁；也可以直接以訪客下單。';
    if (ME) { const n = $('#name'), p = $('#phone'); if (n && !n.value) n.value = ME.name; if (p && !p.value) p.value = ME.phone || ''; }
  }
}
/* 結帳頁：內用與外帶看到不同的欄位 */
function taipeiNow() {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Taipei', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date()).map(x => [x.type, x.value]));
  return p.hour + ':' + p.minute;
}
function syncCheckoutMode() {
  const mode = (document.querySelector('[name=mode]:checked') || {}).value || 'dinein';
  const din = $('#sec-dinein'), tak = $('#sec-takeaway'); if (!din || !tak) return;
  din.hidden = mode !== 'dinein'; tak.hidden = mode !== 'takeaway';
  const service = (document.querySelector('[name=service]:checked') || {}).value || 'table';
  const cashBlocked = mode === 'dinein' && service === 'table';
  const cash = document.querySelector('[name=payment][value=cash]');
  if (cash) {
    cash.disabled = cashBlocked;
    const sm = cash.parentElement.querySelector('small');
    if (sm) sm.textContent = cashBlocked ? '桌邊服務不可使用現金' : mode === 'takeaway' ? '取餐時現場付款' : '櫃台取餐時付款';
    if (cashBlocked && cash.checked) document.querySelector('[name=payment][value=card]').checked = true;
  }
  const note = $('#pay-note');
  if (note) note.textContent = mode === 'takeaway' ? '外帶僅限當日取餐；選擇現金的話，取餐時現場付款。' : cashBlocked ? '桌邊服務僅限線上付款，餐點完成後會送到你的桌位。' : '櫃台取餐：餐點完成後請至櫃台，可線上付款或現金。';
  /* 今天已經過了的時段不顯示（以臺灣時間為準） */
  const sel = $('#time');
  if (sel) {
    const now = taipeiNow(); let left = 0;
    [...sel.options].forEach(o => { if (!/^\d/.test(o.text)) return; const past = o.text <= now; o.hidden = past; o.disabled = past; if (!past) left++; });
    if (sel.selectedOptions[0] && sel.selectedOptions[0].disabled) sel.value = '';
    const h = $('#time-hint'); if (h) h.textContent = left ? '外帶一律當日取餐。' : '今天的外帶時段（08:00–12:00）已結束，請改選內用，或明天再來。';
  }
}
function initCheckoutMode() {
  if (!$('#sec-dinein')) return;
  document.querySelectorAll('[name=mode],[name=service]').forEach(r => r.addEventListener('change', syncCheckoutMode));
  syncCheckoutMode();
}
async function orderSubmit() {
  const val = s => { const e = $(s); return e ? e.value.trim() : ''; };
  const chk = n => { const e = document.querySelector(`[name=${n}]:checked`); return e ? e.value : ''; };
  const mode = chk('mode') || 'dinein', service = chk('service') || 'table', pay = chk('payment') || 'card';
  const name = val('#name'), phone = val('#phone');
  if (!qty()) { alert('請先加入餐點'); return; }
  if (!name || !phone) { alert('請填寫稱呼與電話'); return; }
  if (mode === 'dinein' && service === 'table' && pay === 'cash') { alert('桌邊服務僅限線上付款'); return; }
  if (mode === 'dinein' && !val('#table')) { alert('請選擇桌號'); return; }
  if (mode === 'takeaway' && !val('#time')) { alert('請選擇預計取餐時間'); return; }
  if (pay !== 'cash' && !confirm('模擬線上付款成功？按「確定」建立訂單；取消則返回結帳。')) return;
  const btn = $('#btn-submit'); if (btn) btn.disabled = true;
  try {
    const d = await api('api/orders', { method: 'POST', body: {
      mode, service, pay, name, phone, table: mode === 'dinein' ? val('#table') : '', service: mode === 'dinein' ? service : '', time: mode === 'takeaway' ? val('#time') : '',
      coupon: discount() > 0 ? 'GOOD50' : '',
      lines: cart.map(l => ({ type: l.type, id: l.id, qty: l.qty, picks: l.picks })) } });
    try { sessionStorage.setItem('bk_last', JSON.stringify({ id: d.id, key: d.key })); } catch (e) {}
    cart = []; coupon = false; save();
    location.href = `order.html?id=${encodeURIComponent(d.id)}&key=${encodeURIComponent(d.key)}`;
  } catch (e) { alert(e.message); if (btn) btn.disabled = false; }
}
const PAY_NAME = { card: '信用卡', linepay: 'LINE Pay', easycard: '悠遊付', cash: '現金' };
function orderScene(stage) {
  const w = i => (stage >= i ? ' lit' : '');
  return `<div class="scene-wrap"><div class="scene-bar"><b id="scene-label"></b><button class="btn light sm" id="btn-scene-pause">❚❚ 暫停動畫</button></div>
  <div id="order-scene" data-stage="${stage}"><svg viewBox="0 0 600 300" role="img" aria-label="結帳大樓訂單進度動畫">
    <defs><linearGradient id="sk" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#bfe3ff"/><stop offset="1" stop-color="#fff0d2"/></linearGradient></defs>
    <rect width="600" height="300" fill="url(#sk)"/><circle cx="90" cy="60" r="26" fill="#ffd27a" opacity=".85"/>
    <rect y="258" width="600" height="42" fill="#cfe8c9"/><rect y="270" width="600" height="14" fill="#8a929c"/>
    <rect x="200" y="40" width="200" height="220" rx="10" fill="#347653"/><rect x="190" y="30" width="220" height="20" rx="8" fill="#24563b"/>
    <text x="300" y="76" text-anchor="middle" fill="#fff6dc" font-size="18" font-weight="700">🧾 結帳大樓</text>
    <rect class="win${w(3)}" x="225" y="95" width="45" height="30" rx="5"/><rect class="win${w(3)}" x="330" y="95" width="45" height="30" rx="5"/>
    <rect class="win${w(2)}" x="225" y="140" width="45" height="30" rx="5"/><rect class="win${w(2)}" x="330" y="140" width="45" height="30" rx="5"/>
    <rect class="win${w(1)}" x="225" y="185" width="45" height="30" rx="5"/><rect class="win${w(1)}" x="330" y="185" width="45" height="30" rx="5"/>
    <rect x="270" y="212" width="60" height="48" rx="6" fill="#ffd96a"/>
    <g class="ticket"><rect x="140" y="226" width="38" height="26" rx="3" fill="#fff"/><path d="M147 235h24M147 243h16" stroke="#d9644a" stroke-width="2"/></g>
    <g class="steam s1"><circle cx="248" cy="178" r="7" fill="#fff"/><circle cx="256" cy="166" r="5" fill="#fff"/></g>
    <g class="steam s2"><circle cx="352" cy="178" r="7" fill="#fff"/><circle cx="344" cy="166" r="5" fill="#fff"/></g>
    <g class="bell"><path d="M288 150a12 12 0 0 1 24 0v8h-24z" fill="#f2b84b"/><circle cx="300" cy="162" r="3" fill="#b8841f"/></g>
    <g class="tray"><rect x="420" y="238" width="52" height="8" rx="3" fill="#d98a2b"/><circle cx="446" cy="232" r="9" fill="#fff0c0"/></g>
    <g class="guest"><circle cx="330" cy="234" r="8" fill="#f2c9a0"/><rect x="322" y="242" width="16" height="20" rx="5" fill="#d9644a"/><rect x="340" y="248" width="12" height="14" rx="2" fill="#d98a2b"/></g>
    <g class="flag"><path d="M470 258V200" stroke="#6b4a2a" stroke-width="3"/><path d="M470 200h36l-8 10 8 10h-36z" fill="#3f8f62"/></g>
  </svg></div></div>`;
}
let ORDER = null, ORDER_ERR = '';
function orderParams() {
  const q = new URLSearchParams(location.search); let id = q.get('id'), key = q.get('key');
  if (!id) { try { const l = JSON.parse(sessionStorage.getItem('bk_last') || 'null'); if (l) { id = l.id; key = l.key; } } catch (x) {} }
  return { id, key: key || '' };
}
async function loadOrder(first) {
  const { id, key } = orderParams();
  if (!id) { ORDER = null; renderOrder(); return; }
  try {
    const d = await api(`api/orders/${encodeURIComponent(id)}?key=${encodeURIComponent(key)}`);
    DEMO = d.demo;
    if (first || !ORDER || ORDER.stage !== d.order.stage) { ORDER = d.order; renderOrder(); }
  } catch (e) { if (first) { ORDER = null; ORDER_ERR = e.message; renderOrder(); } }
}
function renderOrder() {
  const e = $('#order-details'); if (!e) return;
  const o = ORDER;
  if (!o) { e.innerHTML = `<div class="empty">${ORDER_ERR ? esc(ORDER_ERR) + '。' : '目前沒有訂單，'}<a href="menu.html">開始點餐</a>　<a href="lookup.html">查詢訂單</a></div>`; return; }
  const labels = o.mode === 'dinein' ? ['訂單成立', '準備餐點', '餐點完成', '全部送達／取走'] : ['訂單成立', '準備餐點', '餐點完成', '顧客取餐'];
  const tips = ['單據已送進結帳大樓', '廚房開工，現點現做中', '鈴鐺響了，餐點完成！', '已取餐，享用你的早餐 ☀'];
  const wasPaused = $('#order-scene') && $('#order-scene').classList.contains('paused');
  const rows = [['訂單成立時間', new Date(o.created).toLocaleString()], ['付款方式', PAY_NAME[o.pay] || o.pay], ['付款完成時間', o.paymentAt ? new Date(o.paymentAt).toLocaleString() : '尚未完成'], ['訂單完成時間', o.done ? new Date(o.done).toLocaleString() : '尚未完成'],
    ...(o.mode === 'dinein' ? [['桌號', o.table + ' 號桌'], ['服務方式', o.service === 'table' ? '桌邊服務' : '櫃台取餐']] : [['預計取餐時間', '今天 ' + o.time]])];
  e.innerHTML = `<div style="text-align:center"><div style="font-size:42px" aria-hidden="true">🎉</div><h1 class="page-title">${o.stage >= 3 ? '訂單已完成' : '訂單已成立'}</h1><p class="sub">訂單編號</p><p class="order-no">${esc(o.id)}</p><span class="pill">${esc(o.paid)}</span><p class="muted" style="margin:10px 0 0">請記下編號；用編號加下單電話，隨時能在「查詢訂單」查看進度。</p></div>
  ${orderScene(o.stage)}
  <div class="progress">${labels.map((x, i) => `<div class="step ${i < o.stage ? 'done' : i === o.stage ? 'current' : ''}"><div class="dot">${i < o.stage ? '✓' : i + 1}</div>${x}</div>`).join('')}</div>
  <div class="info">${rows.map(([a, b]) => `<div class="tile"><small>${a}</small><strong>${esc(b)}</strong></div>`).join('')}</div>
  <div class="panel" style="margin-top:18px"><h2 class="ph">餐點明細</h2>${o.items.map(x => `<div class="line"><span>${esc(x.name)} × ${x.qty}${x.contents.length ? `<br><small class="muted">${x.contents.map(esc).join(' ＋ ')}</small>` : ''}</span><strong>${money(x.unit * x.qty)}</strong></div>`).join('')}${o.discount ? `<div class="line"><span>優惠折抵</span><strong>-${money(o.discount)}</strong></div>` : ''}<div class="line total"><span>應付金額</span><strong>${money(o.total)}</strong></div></div>
  <div class="notice">${o.mode === 'dinein' ? (o.service === 'table' ? '桌邊服務：餐點完成後送到桌位。' : '櫃台取餐：餐點完成後請至櫃台取餐。') : '外帶請依預計取餐時間到店。'}</div>
  ${DEMO && o.stage < 3 ? '<button class="btn primary" onclick="advance()" style="margin-top:14px">模擬更新訂單進度（示範用）</button><p class="muted">店員後台還沒做，所以先用這個按鈕代替店員推進進度。</p>' : ''}`;
  const sc = $('#order-scene'), lab = $('#scene-label'), pb = $('#btn-scene-pause');
  if (lab) lab.textContent = labels[Math.min(3, o.stage)] + '：' + tips[Math.min(3, o.stage)];
  if (sc && wasPaused) { sc.classList.add('paused'); pb.textContent = '▶ 播放動畫'; }
  if (pb) pb.onclick = () => { const p = sc.classList.toggle('paused'); pb.textContent = p ? '▶ 播放動畫' : '❚❚ 暫停動畫'; };
}
async function advance() {
  if (!ORDER) return;
  try { const d = await api(`api/orders/${encodeURIComponent(ORDER.id)}/advance`, { method: 'POST', body: { key: orderParams().key } }); ORDER = d.order; renderOrder(); }
  catch (e) { alert(e.message); }
}
async function lookup(ev) {
  if (ev) ev.preventDefault();
  const msg = $('#lookup-message'); if (msg) msg.textContent = '查詢中…';
  try {
    const d = await api('api/orders/lookup', { method: 'POST', body: { id: $('#order-id').value, phone: $('#order-phone').value } });
    location.href = `order.html?id=${encodeURIComponent(d.id)}&key=${encodeURIComponent(d.key)}`;
  } catch (e) { if (msg) msg.textContent = e.message; }
  return false;
}
/* ===== 會員 ===== */
async function submitAuth(url, body) {
  const msg = $('#form-msg'), btn = $('#btn-go'); msg.textContent = ''; btn.disabled = true;
  try {
    await api(url, { method: 'POST', body });
    const n = new URLSearchParams(location.search).get('next');
    location.href = /^[a-z]+\.html$/.test(n || '') ? n : 'account.html';
  } catch (e) { msg.textContent = e.message; btn.disabled = false; }
  return false;
}
function doLogin(ev) { ev.preventDefault(); return submitAuth('api/login', { email: $('#email').value, password: $('#password').value }); }
function recoveryBox(code, extra) {
  return `<div class="recovery"><p class="muted">${extra || ''}</p><div class="rec-code" id="rec-code" aria-label="復原碼">${esc(code)}</div><p class="muted">請<strong>現在就抄下來或截圖</strong>，存在別人看不到的地方。網站不會寄信，忘記密碼時只能靠它。復原碼只會顯示這一次，用過之後會換一組新的。</p><div style="display:flex;gap:10px;flex-wrap:wrap"><button type="button" class="btn light" onclick="copyRecovery()">複製</button>${'__NEXT__'}</div></div>`;
}
function copyRecovery() { const c = ($('#rec-code') || {}).textContent || ''; if (navigator.clipboard) navigator.clipboard.writeText(c).then(() => toast('已複製'), () => toast('複製失敗，請手動抄下')); else toast('請手動抄下'); }
async function doRegister(ev) {
  ev.preventDefault();
  const msg = $('#form-msg'), btn = $('#btn-go'); msg.textContent = ''; btn.disabled = true;
  try {
    const d = await api('api/register', { method: 'POST', body: { name: $('#name').value, email: $('#email').value, phone: $('#phone').value, password: $('#password').value } });
    const n = new URLSearchParams(location.search).get('next'), dest = /^[a-z]+\.html$/.test(n || '') ? n : 'account.html';
    const form = btn.closest('form');
    form.outerHTML = `<section class="panel" style="max-width:480px;margin:10px auto"><h1 class="page-title">註冊完成 🎉</h1>${recoveryBox(d.recovery || '', '這是你的<b>復原碼</b>：').replace('__NEXT__', `<a class="btn primary" href="${dest}">我已經存好了，繼續</a>`)}</section>`;
  } catch (e) { msg.textContent = e.message; btn.disabled = false; }
  return false;
}
async function doReset(ev) {
  ev.preventDefault();
  const msg = $('#form-msg'), btn = $('#btn-go'); msg.textContent = ''; btn.disabled = true;
  try {
    const d = await api('api/reset-password', { method: 'POST', body: { email: $('#email').value, code: $('#code').value, password: $('#password').value } });
    $('#reset-form').hidden = true; const box = $('#reset-done'); box.hidden = false;
    box.innerHTML = `<h1 class="page-title">密碼已更新 ✅</h1>${recoveryBox(d.recovery || '', '剛才用的復原碼已失效，這是你的<b>新復原碼</b>：').replace('__NEXT__', '<a class="btn primary" href="login.html">前往登入</a>')}`;
  } catch (e) { msg.textContent = e.message; btn.disabled = false; }
  return false;
}
async function acctRecovery() {
  const m = $('#acct-msg'), pw = $('#acct-pw').value; m.textContent = '';
  if (!pw) { m.textContent = '請先輸入目前的密碼'; return; }
  try { const d = await api('api/recovery', { method: 'POST', body: { password: pw } }); $('#acct-rec').innerHTML = recoveryBox(d.recovery, '新的復原碼：').replace('__NEXT__', ''); m.textContent = '已產生，舊的復原碼失效。'; }
  catch (e) { m.textContent = e.message; }
}
async function acctChangePw() {
  const m = $('#acct-msg'), pw = $('#acct-pw').value, np = $('#acct-new').value; m.textContent = '';
  if (!pw || !np) { m.textContent = '請填目前的密碼與新密碼'; return; }
  try { await api('api/change-password', { method: 'POST', body: { password: pw, newPassword: np } }); $('#acct-pw').value = ''; $('#acct-new').value = ''; m.textContent = '密碼已更換。'; }
  catch (e) { m.textContent = e.message; }
}
async function doLogout() { try { await api('api/logout', { method: 'POST', body: {} }); } catch (e) {} location.href = 'index.html'; }
const STAGE_NAME = ['已成立', '準備中', '餐點完成', '已完成'];
async function renderAccount() {
  const box = $('#acct-orders'); if (!box) return;
  if (!ME) { location.replace('login.html?next=account.html'); return; }
  const sub = $('#acct-sub'); if (sub) sub.textContent = `${ME.name}，你好。這裡是你在這台伺服器上的所有訂單。`;
  try {
    const d = await api('api/orders');
    box.innerHTML = d.orders.length ? d.orders.map(o => `<a class="acct-card" href="order.html?id=${encodeURIComponent(o.id)}"><div><strong>${esc(o.id)}</strong><span class="pill">${STAGE_NAME[o.stage]}</span></div><small class="muted">${new Date(o.created).toLocaleString()}　${o.mode === 'dinein' ? '內用' : '外帶'}</small><p>${o.summary.map(x => esc(x.name) + ' × ' + x.qty).join('、')}</p><b>${money(o.total)}</b></a>`).join('')
      : '<div class="empty">還沒有訂單。<a href="menu.html">去點一份早餐</a></div>';
  } catch (e) { box.innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
}
function init() {
  header(); footer(); renderFeatured(); renderStreets(); renderCart(); renderCheckoutSummary(); initCheckoutMode();
  if (!window.CITY_PAGE) renderMenuList();
  if ($('#order-details')) { loadOrder(true); setInterval(() => { if (!document.hidden && ORDER && ORDER.stage < 3) loadOrder(false); }, 6000); }
  renderAccount();
  const mn = $('#menu-note'); if (mn && !ITEMS.some(i => i.info && Object.keys(i.info).length)) mn.hidden = false;
}
function bootFail(e) {
  header(); footer();
  const box = document.createElement('div'); box.className = 'boot-error'; box.setAttribute('role', 'alert');
  box.innerHTML = '<b>載入不到菜單。</b> 請用 <code>node server.js</code> 啟動後從 <code>http://localhost:3000</code> 開啟，或放到 GitHub Pages 這類網站空間（直接點兩下 HTML 檔打不開）。<br><small>' + esc(e.message) + '</small>';
  const m = $('main') || document.body; m.prepend(box);
}
/* 有後端時，server.js 送出 HTML 會把 <meta name="bk-server"> 換成 1；靜態空間（GitHub Pages）不會，所以不必探測，也不會在主控台留下 404 */
const hasServer = async () => { const m = document.querySelector('meta[name="bk-server"]'); return !!m && m.content === '1'; };
async function boot() {
  LOCAL = !(await hasServer());
  try {
    const [m, me, st] = await Promise.all([api('api/menu'), api('api/me'), api('api/store').catch(() => ({}))]);
    applyMenu(m); ME = me.user; DEMO = me.demo; STORE = st;
  } catch (e) { bootFail(e); return; }
  const dropped = sanitizeCart();
  if (LOCAL) { const n = document.createElement('div'); n.className = 'local-banner'; n.setAttribute('role', 'note'); n.innerHTML = '<b>示範模式</b>：目前沒有連到伺服器，會員和訂單只存在這個瀏覽器裡（換瀏覽器或清除瀏覽器資料就會消失）。'; ($('#header') || document.body).after(n); }
  /* 示範模式的登入／註冊頁：直接說清楚，免得換瀏覽器才發現帳號不見 */
  if (LOCAL && $('#btn-go') && $('#btn-go').closest('form')) { const f = $('#btn-go').closest('form'), n = document.createElement('div'); n.className = 'notice'; n.style.marginBottom = '12px'; n.innerHTML = '<b>示範模式</b>：帳號與訂單只存在<b>這個瀏覽器</b>，換瀏覽器、換手機或清除瀏覽器資料就會消失，而且無法在其他裝置登入。要跨裝置使用會員，需要把網站放在有後端的伺服器上（見 README）。'; f.insertBefore(n, $('#btn-go').previousElementSibling && $('#btn-go').previousElementSibling.tagName === 'P' ? $('#btn-go').previousElementSibling : $('#btn-go')); }
  init();
  if (dropped) toast(`購物車裡有 ${dropped} 項已下架，已自動移除`);
  isReady = true; readyCbs.splice(0).forEach(f => { try { f(); } catch (e) { console.error(e); } });
}
document.addEventListener('DOMContentLoaded', boot);
