/* 早安廚房：資料與共用功能（新增品項／分類／套餐只需改最上面的資料區，3D 街區會自動長出來） */
const GROUPS = {
  main:  { name: '主餐街',     color: '#d98a2b' },
  side:  { name: '副餐街',     color: '#b89a1f' },
  snack: { name: '點心飲品街', color: '#3f8f62' }
};
const GROUP_ORDER = ['main', 'side', 'snack'];
const CATS = [
  { id: '漢堡', group: 'main',  shop: '漢堡店', icon: '🍔' },
  { id: '吐司', group: 'main',  shop: '吐司屋', icon: '🍞' },
  { id: '蛋餅', group: 'side',  shop: '蛋餅攤', icon: '🥚' },
  { id: '小點', group: 'snack', shop: '小點攤', icon: '🍟' },
  { id: '飲料', group: 'snack', shop: '飲料亭', icon: '🥤' }
];
const PLAZA    = { id: '套餐',     shop: '套餐廳',   icon: '⭐', color: '#d9644a', name: '套餐廣場' };
const CHECKOUT = { id: 'checkout', shop: '結帳大樓', icon: '🧾', color: '#347653' };

/* options：客製化預留；pair：推薦搭配（品項 id） */
const ITEMS = [
  { id: 1, name: '招牌豬排蛋吐司', cat: '吐司', price: 75, desc: '香煎豬排搭配嫩蛋與生菜。',       img: 'assets/images/pork-toast.jpg', options: [], pair: [6] },
  { id: 2, name: '起司牛肉漢堡',   cat: '漢堡', price: 95, desc: '多汁牛肉、濃郁起司與新鮮蔬菜。', img: 'assets/images/burger.jpg',     options: [], pair: [8, 6] },
  { id: 3, name: '火腿起司蛋餅',   cat: '蛋餅', price: 55, desc: '外皮酥香，包入火腿與起司。',     img: 'assets/images/omelet.jpg',     options: [], pair: [6, 7] },
  { id: 4, name: '鮮奶厚片吐司',   cat: '吐司', price: 45, desc: '烤至微酥，搭配香濃奶香。',       img: 'assets/images/toast.jpg',      options: [], pair: [6] },
  { id: 6, name: '冰鮮奶茶',       cat: '飲料', price: 40, desc: '茶香與奶香平衡，早餐好搭檔。',   img: 'assets/images/milk-tea.jpg',   options: [], pair: [8] },
  { id: 7, name: '熱美式咖啡',     cat: '飲料', price: 50, desc: '清爽醇厚，開啟精神飽滿的一天。', img: 'assets/images/coffee.jpg',     options: [], pair: [8] },
  { id: 8, name: '薯餅拼盤',       cat: '小點', price: 45, desc: '外酥內綿，適合加點分享。',       img: 'assets/images/hashbrown.jpg',  options: [], pair: [6] }
];
/* 套餐：固定組合，只有 slots 可換；price 為預設飲料價，換貴的只補差額 */
const COMBOS = [
  { id: 'single', name: '單人套餐', desc: '牛肉漢堡＋薯餅，搭配一杯飲料。', img: 'assets/images/burger.jpg', price: 155, fixed: [2, 8],
    slots: [{ label: '飲料', cat: '飲料', def: 6 }] },
  { id: 'double', name: '雙人套餐', desc: '牛肉漢堡＋厚片吐司，搭配兩杯飲料。', img: 'assets/images/toast.jpg', price: 195, fixed: [2, 4],
    slots: [{ label: '飲料 1', cat: '飲料', def: 6 }, { label: '飲料 2', cat: '飲料', def: 6 }] },
  { id: 'classic', name: '經典美式早餐盤', desc: '豬排蛋吐司＋蛋餅，蛋、吐司與香煎配料一次滿足。', img: 'assets/images/breakfast.jpg', price: 150, fixed: [1, 3],
    slots: [{ label: '飲料', cat: '飲料', def: 6 }] }
];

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

function addLine(line) {
  const f = cart.find(l => l.key === line.key);
  if (f) f.qty += 1; else cart.push({ ...line, qty: 1 });
  save();
}
function add(id) { addLine({ key: 'i' + id, type: 'item', id }); toast('已加入購物車'); if (typeof cityUI !== 'undefined' && cityUI.afterAdd) cityUI.afterAdd(id); }
function addCombo(id, picks) {
  const c = COMBO(id);
  picks = picks && picks.length ? picks : c.slots.map(s => s.def);
  addLine({ key: 'c' + id + ':' + picks.join(','), type: 'combo', id, picks });
  toast('套餐已加入購物車');
}
function comboPicks(id) {
  const c = COMBO(id);
  return c.slots.map((s, i) => { const el = document.querySelector(`select[data-combo="${id}"][data-slot="${i}"]`); return el ? +el.value : s.def; });
}
function addComboFromDom(id) { addCombo(id, comboPicks(id)); }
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
  h.innerHTML = `<header class="topbar"><div class="wrap nav"><a class="brand" href="index.html"><span class="mark">☀</span>早安廚房</a><nav class="navlinks"><a href="index.html">首頁</a><a href="menu.html">菜單</a><a href="lookup.html">查詢訂單</a><a href="login.html">會員登入</a></nav><div class="nav-actions"><a class="btn light" href="cart.html">🛒 <span class="count" id="cart-count">${qty()}</span></a></div></div></header>`;
}
function footer() {
  const f = $('#footer'); if (!f) return;
  f.innerHTML = `<footer class="footer"><div class="wrap foot"><span>© 2026 早安廚房 Breakfast Kitchen</span><span>把每天的第一餐，變成美好開始 ☀</span></div></footer>`;
}
function foodCard(x) {
  return `<article class="food-card"><img src="${x.img}" alt="${x.name}"><div class="food-body"><h3>${x.name}</h3><p>${x.desc}</p><div class="food-bottom"><span class="price">${money(x.price)}</span><button class="add" onclick="add(${x.id})" aria-label="加入${x.name}">＋</button></div></div></article>`;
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
  const fixed = c.fixed.map(i => `<span class="chip">${ITEM(i).name}</span>`).join('');
  const slots = c.slots.map((s, i) => `<label class="slot"><small>${s.label}</small><select data-combo="${c.id}" data-slot="${i}" onchange="comboSel('${c.id}')">${drinkOptions(s, s.def)}</select></label>`).join('');
  return `<article class="combo-card" ${opt.hover ? `onmouseenter="comboHover('${c.id}')" onmouseleave="comboHover(null)"` : ''}>
    <img src="${c.img}" alt="${c.name}"><div class="combo-body"><h4>${c.name}</h4><p>${c.desc}</p>
    <div class="chips">${fixed}</div><div class="slots">${slots}</div>
    <div class="food-bottom"><span class="price" id="cp-${c.id}">${money(c.price)}</span><button class="btn primary sm" onclick="addComboFromDom('${c.id}')">加入套餐 ＋</button></div></div></article>`;
}
function comboSel(id) {
  const p = $('#cp-' + id); if (p) p.textContent = money(comboPrice(COMBO(id), comboPicks(id)));
  if (window.comboHover) comboHover(id);
}
function recoHtml(ids, title) {
  ids = ids.filter(i => ITEM(i));
  if (!ids.length) return '';
  return `<div class="reco"><b>${title || '推薦搭配'}</b>${ids.map(i => { const x = ITEM(i); return `<button class="reco-btn" onclick="add(${x.id})"><img src="${x.img}" alt=""><span>${x.name}<small>${money(x.price)}</small></span><i>＋</i></button>`; }).join('')}</div>`;
}

function renderFeatured() {
  const e = $('#featured'); if (!e) return;
  e.innerHTML = foodCard(ITEM(1)) + foodCard(ITEM(2)) + comboCard(COMBO('classic'));
}
function renderStreets() {
  const e = $('#street-cards'); if (!e) return;
  e.innerHTML = GROUP_ORDER.map(g => {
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
    grid.innerHTML = items.map(foodCard).join('') + combos.map(c => comboCard(c)).join('') || '<div class="empty">沒有符合的餐點</div>';
  }
  window.activeCat = c => { active = c; draw(); };
  if (search && !search._b) { search._b = 1; search.addEventListener('input', draw); }
  draw();
}

function renderCart() {
  const e = $('#cart-items'); if (!e) return;
  const vs = views();
  e.innerHTML = vs.length ? vs.map(v => `<div class="cart-row"><img src="${v.img}" alt="${v.name}"><div><h4>${v.name}</h4>${v.parts.length ? `<span class="muted parts">${v.parts.join(' ＋ ')}</span><br>` : ''}<span class="muted">${money(v.unit)} / 份</span><div class="qty"><button onclick="change('${v.key}',-1)">−</button><strong>${v.qty}</strong><button onclick="change('${v.key}',1)">＋</button></div></div><strong class="price">${money(v.total)}</strong></div>`).join('')
    : '<div class="empty">購物車是空的。<br><a href="menu.html" class="btn primary" style="margin-top:12px">前往菜單</a></div>';
  const set = (id, v) => { const n = $(id); if (n) n.textContent = v; };
  set('#subtotal', money(subtotal())); set('#discount', '-' + money(discount())); set('#total', money(total()));
  const note = $('#coupon-note');
  if (note) note.textContent = coupon ? (subtotal() >= 200 ? '已套用優惠券，折抵 $50' : '小計未滿 $200，暫不折抵') : '優惠碼 GOOD50：滿 $200 折 $50';
  const r = $('#cart-reco');
  if (r) {
    const inCart = cart.filter(l => l.type === 'item').map(l => l.id);
    const picks = uniq(cart.flatMap(l => l.type === 'item' ? ITEM(l.id).pair : [])).filter(i => !inCart.includes(i));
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
}
function orderSubmit() {
  const val = s => { const e = $(s); return e ? e.value.trim() : ''; };
  const chk = n => { const e = document.querySelector(`[name=${n}]:checked`); return e ? e.value : ''; };
  const mode = chk('mode') || 'dinein', service = chk('service') || 'table', pay = chk('payment') || 'card';
  const name = val('#name'), phone = val('#phone');
  if (!qty()) { alert('請先加入餐點'); return; }
  if (!name || !phone) { alert('請填寫稱呼與電話'); return; }
  if (mode === 'dinein' && service === 'table' && pay === 'cash') { alert('桌邊服務僅限線上付款'); return; }
  if (mode === 'dinein' && !val('#table')) { alert('請選擇桌號'); return; }
  if (mode === 'takeaway' && (!val('#date') || !val('#time'))) { alert('請選擇預計取餐時間'); return; }
  if (pay !== 'cash' && !confirm('模擬線上付款成功？按「確定」建立訂單；取消則返回結帳。')) return;
  const o = {
    id: 'AM' + Date.now().toString().slice(-10), mode, service, pay, name, phone,
    table: val('#table'), date: val('#date'), time: val('#time'),
    items: views(), subtotal: subtotal(), discount: discount(), total: total(),
    created: new Date().toISOString(), paid: pay === 'cash' ? '待現金付款' : '已付款',
    paymentAt: pay === 'cash' ? '' : new Date().toISOString(), stage: 0, ready: '', done: ''
  };
  sessionStorage.setItem('bk_order', JSON.stringify(o));
  cart = []; coupon = false; save();
  location.href = 'order.html';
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
function renderOrder() {
  const e = $('#order-details'); if (!e) return;
  let o = null; try { o = JSON.parse(sessionStorage.getItem('bk_order') || 'null'); } catch (x) {}
  if (!o) { e.innerHTML = '<div class="empty">目前沒有訂單，<a href="menu.html">開始點餐</a></div>'; return; }
  const labels = o.mode === 'dinein' ? ['訂單成立', '準備餐點', '餐點完成', '全部送達／取走'] : ['訂單成立', '準備餐點', '餐點完成', '顧客取餐'];
  const tips = ['單據已送進結帳大樓', '廚房開工，現點現做中', '鈴鐺響了，餐點完成！', '已取餐，享用你的早餐 ☀'];
  const wasPaused = $('#order-scene') && $('#order-scene').classList.contains('paused');
  e.innerHTML = `<div style="text-align:center"><div style="font-size:42px">🎉</div><h1 class="page-title">${o.stage >= 3 ? '訂單已完成' : '訂單已成立'}</h1><p class="sub">訂單編號</p><h2 style="color:var(--dark)">${o.id}</h2><span class="pill">${o.paid}</span></div>
  ${orderScene(o.stage)}
  <div class="progress">${labels.map((x, i) => `<div class="step ${i < o.stage ? 'done' : i === o.stage ? 'current' : ''}"><div class="dot">${i < o.stage ? '✓' : i + 1}</div>${x}</div>`).join('')}</div>
  <div class="info">${[['訂單成立時間', new Date(o.created).toLocaleString()], ['付款方式', PAY_NAME[o.pay] || o.pay], ['付款完成時間', o.paymentAt ? new Date(o.paymentAt).toLocaleString() : '尚未完成'], ['訂單完成時間', o.done ? new Date(o.done).toLocaleString() : '尚未完成'], ...(o.mode === 'dinein' ? [['桌號', o.table + ' 號桌'], ['服務方式', o.service === 'table' ? '桌邊服務' : '櫃台取餐']] : [['預計取餐時間', o.date + ' ' + o.time]])].map(([a, b]) => `<div class="tile"><small>${a}</small><strong>${b}</strong></div>`).join('')}</div>
  <div class="panel" style="margin-top:18px"><h3>餐點明細</h3>${o.items.map(x => `<div class="line"><span>${x.name} × ${x.qty}${x.parts && x.parts.length ? `<br><small class="muted">${x.parts.join(' ＋ ')}</small>` : ''}</span><strong>${money(x.total)}</strong></div>`).join('')}${o.discount ? `<div class="line"><span>優惠折抵</span><strong>-${money(o.discount)}</strong></div>` : ''}<div class="line total"><span>應付金額</span><strong>${money(o.total)}</strong></div></div>
  <div class="notice">${o.mode === 'dinein' ? (o.service === 'table' ? '桌邊服務：餐點完成後送到桌位。' : '櫃台取餐：餐點完成後請至櫃台取餐。') : '外帶請依預計取餐時間到店。'}</div>
  <button class="btn primary" onclick="advance()" style="margin-top:14px">模擬更新訂單進度</button>`;
  const sc = $('#order-scene'), lab = $('#scene-label'), pb = $('#btn-scene-pause');
  if (lab) lab.textContent = labels[Math.min(3, o.stage)] + '：' + tips[Math.min(3, o.stage)];
  if (sc && wasPaused) { sc.classList.add('paused'); pb.textContent = '▶ 播放動畫'; }
  if (pb) pb.onclick = () => { const p = sc.classList.toggle('paused'); pb.textContent = p ? '▶ 播放動畫' : '❚❚ 暫停動畫'; };
}
function advance() {
  let o = null; try { o = JSON.parse(sessionStorage.getItem('bk_order') || 'null'); } catch (x) {}
  if (!o) return;
  if (o.stage < 3) {
    o.stage++;
    if (o.stage === 2) o.ready = new Date().toISOString();
    if (o.stage === 3) o.done = new Date().toISOString();
    sessionStorage.setItem('bk_order', JSON.stringify(o)); renderOrder();
  } else alert('訂單已完成');
}
function lookup() {
  const id = ($('#order-id') || {}).value, msg = $('#lookup-message');
  let o = null; try { o = JSON.parse(sessionStorage.getItem('bk_order') || 'null'); } catch (x) {}
  if (o && id && id.trim() === o.id) location.href = 'order.html';
  else if (msg) msg.textContent = '找不到訂單，請確認編號或先在本次瀏覽器完成點餐。';
}
function init() {
  header(); footer(); renderFeatured(); renderStreets(); renderCart(); renderOrder(); renderCheckoutSummary();
  if (!window.CITY_PAGE) renderMenuList();
}
document.addEventListener('DOMContentLoaded', init);
