'use strict';
// 早安廚房：靜態網頁 + JSON API。只用 Node 內建模組，不需要 npm install。
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { db, DB_PATH, seedIfEmpty, loadMenu, tx } = require('./db');

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '127.0.0.1';            // 預設只給本機連；要給同網路的手機看，設 HOST=0.0.0.0
const PUBLIC_URL = (process.env.PUBLIC_URL || '').replace(/\/+$/, '');
const DEMO = process.env.DEMO !== '0';                    // 沒有店員後台時，用「模擬更新進度」按鈕推進訂單；正式營運請設 DEMO=0
const TRUST_PROXY = process.env.TRUST_PROXY === '1';
const PUBLIC_DIR = __dirname;                              // 網頁和程式放在同一層（與 GitHub Pages 的根目錄結構相同），所以下面用白名單決定哪些檔案能被讀到
const STORE_FILE = path.join(__dirname, 'data', 'store.json');

const SESSION_DAYS = 14;
const COOKIE = 'bk_session';
const COUPON = { code: 'GOOD50', min: 200, off: 50 };
const PAYS = ['card', 'linepay', 'easycard', 'cash'];
const TIMES = []; for (let m = 8 * 60; m <= 12 * 60; m += 15) TIMES.push(String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'));

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.webp': 'image/webp', '.txt': 'text/plain; charset=utf-8' };

class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const bad = (msg, status = 400) => new HttpError(status, msg);

// ---------- 小工具 ----------
const sha256 = s => crypto.createHash('sha256').update(s).digest('hex');
const nowIso = () => new Date().toISOString();
const ID_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
function newOrderId() {
  let s = 'AM'; const b = crypto.randomBytes(8);
  for (const x of b) s += ID_CHARS[x % ID_CHARS.length];
  return s;
}
const taipei = (d = new Date()) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(d).map(x => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
};
const digits = s => String(s || '').replace(/\D/g, '');
const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

const hits = new Map();
function limit(key, max, windowMs) {
  const t = Date.now(); let h = hits.get(key);
  if (!h || h.reset < t) { h = { n: 0, reset: t + windowMs }; hits.set(key, h); }
  if (++h.n > max) throw bad('嘗試次數太多，請稍後再試', 429);
}
setInterval(() => { const t = Date.now(); for (const [k, h] of hits) if (h.reset < t) hits.delete(k); db.prepare('DELETE FROM sessions WHERE expires < ?').run(t); }, 10 * 60 * 1000).unref();

function clientIp(req) {
  if (TRUST_PROXY) { const f = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim(); if (f) return f; }
  return req.socket.remoteAddress || '?';
}
function isHttps(req) { return PUBLIC_URL.startsWith('https:') || (TRUST_PROXY && req.headers['x-forwarded-proto'] === 'https'); }
function baseUrl(req) {
  if (PUBLIC_URL) return PUBLIC_URL;
  const host = String(req.headers.host || '');
  if (!/^[a-z0-9.\-]+(:\d+)?$/i.test(host)) return '';
  return `${isHttps(req) ? 'https' : 'http'}://${host}`;
}

// ---------- 密碼與登入狀態 ----------
function hashPw(pw, salt = crypto.randomBytes(16).toString('hex')) {
  return { salt, hash: crypto.scryptSync(pw, Buffer.from(salt, 'hex'), 64).toString('hex') };
}
function checkPw(pw, salt, hash) {
  const h = crypto.scryptSync(pw, Buffer.from(salt, 'hex'), 64);
  const a = Buffer.from(hash, 'hex');
  return a.length === h.length && crypto.timingSafeEqual(a, h);
}
const DUMMY = hashPw('dummy-password-for-timing');
/* 復原碼：12 碼（去掉容易看錯的 0/O/1/I），格式 XXXX-XXXX-XXXX。沒有 Email 寄信功能，所以註冊時給一組，忘記密碼時用它重設 */
const REC_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
function newRecovery() { let c = ''; for (const b of crypto.randomBytes(12)) c += REC_CHARS[b % REC_CHARS.length]; return c.replace(/(.{4})(?=.)/g, '$1-'); }
const normRec = v => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
function saveRecovery(userId) { const code = newRecovery(), { salt, hash } = hashPw(normRec(code)); db.prepare('UPDATE users SET rec_salt=?,rec_hash=? WHERE id=?').run(salt, hash, userId); return code; }
function parseCookies(req) {
  const out = {};
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('='); if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}
function currentUser(req) {
  const tok = parseCookies(req)[COOKIE]; if (!tok) return null;
  return db.prepare('SELECT u.id,u.email,u.name,u.phone FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires>?').get(sha256(tok), Date.now()) || null;
}
function startSession(req, res, userId) {
  const tok = crypto.randomBytes(32).toString('base64url');
  db.prepare('INSERT INTO sessions(token_hash,user_id,expires) VALUES(?,?,?)').run(sha256(tok), userId, Date.now() + SESSION_DAYS * 864e5);
  res.setHeader('Set-Cookie', `${COOKIE}=${tok}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSION_DAYS * 86400}${isHttps(req) ? '; Secure' : ''}`);
}
function endSession(req, res) {
  const tok = parseCookies(req)[COOKIE];
  if (tok) db.prepare('DELETE FROM sessions WHERE token_hash=?').run(sha256(tok));
  res.setHeader('Set-Cookie', `${COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`);
}

// ---------- 訂單計算（價格一律由伺服器重算，不採用瀏覽器傳來的金額） ----------
function priceCart(lines, menu) {
  if (!Array.isArray(lines) || !lines.length) throw bad('購物車是空的');
  if (lines.length > 30) throw bad('品項數量過多');
  const items = new Map(menu.items.map(i => [i.id, i]));
  const combos = new Map(menu.combos.map(c => [c.id, c]));
  const out = [];
  for (const l of lines) {
    const qty = Number(l && l.qty);
    if (!Number.isInteger(qty) || qty < 1 || qty > 20) throw bad('數量必須是 1 到 20');
    if (l.type === 'item') {
      const it = items.get(Number(l.id));
      if (!it) throw bad('購物車中有已下架或不存在的品項，請回到購物車重新確認');
      out.push({ type: 'item', ref: String(it.id), name: it.name, detail: '', unit: it.price, qty, contents: [] });
    } else if (l.type === 'combo') {
      const c = combos.get(String(l.id));
      if (!c) throw bad('購物車中有已下架或不存在的套餐，請回到購物車重新確認');
      const picks = Array.isArray(l.picks) ? l.picks.map(Number) : [];
      if (picks.length !== c.slots.length) throw bad(`套餐「${c.name}」的飲料選擇不完整`);
      let unit = c.price; const names = [];
      c.slots.forEach((s, k) => {
        const p = items.get(picks[k]); const def = items.get(s.def);
        if (!p || p.cat !== s.cat) throw bad(`套餐「${c.name}」的${s.label}選擇無效`);
        unit += Math.max(0, p.price - def.price); names.push(p.name);
      });
      out.push({ type: 'combo', ref: c.id, name: c.name, detail: names.join('、'), unit, qty, contents: [...c.fixed.map(f => items.get(f).name), ...names] });
    } else throw bad('購物車資料有誤');
  }
  const subtotal = out.reduce((a, x) => a + x.unit * x.qty, 0);
  return { lines: out, subtotal };
}

function orderView(o, withItems = true) {
  const v = {
    id: o.id, mode: o.mode, service: o.service, pay: o.pay, name: o.name, phone: o.phone, table: o.tbl, date: o.pickup_date, time: o.pickup_time,
    subtotal: o.subtotal, discount: o.discount, total: o.total, coupon: o.coupon, paid: o.paid, stage: o.stage,
    created: o.created, paymentAt: o.payment_at, ready: o.ready, done: o.done };
  if (withItems) v.items = db.prepare('SELECT type,ref,name,detail,unit,qty,contents FROM order_items WHERE order_id=? ORDER BY id').all(o.id).map(r => ({ ...r, contents: JSON.parse(r.contents) }));
  return v;
}

function createOrder(b, user) {
  const menu = loadMenu();
  const { lines, subtotal } = priceCart(b.lines, menu);
  const mode = b.mode === 'takeaway' ? 'takeaway' : b.mode === 'dinein' ? 'dinein' : null;
  if (!mode) throw bad('請選擇內用或外帶');
  const service = mode === 'dinein' ? (b.service === 'counter' ? 'counter' : 'table') : 'takeaway';
  const pay = String(b.pay);
  if (!PAYS.includes(pay)) throw bad('請選擇付款方式');
  if (mode === 'dinein' && service === 'table' && pay === 'cash') throw bad('桌邊服務僅限線上付款');
  const name = str(b.name, 20), phone = digits(b.phone);
  if (!name) throw bad('請填寫稱呼');
  if (phone.length < 8 || phone.length > 15) throw bad('請填寫正確的聯絡電話');
  let tbl = '', date = '', time = '';
  if (mode === 'dinein') {
    tbl = str(String(b.table || ''), 3);
    if (!/^[1-8]$/.test(tbl)) throw bad('請選擇桌號');
  } else {
    /* 外帶一律限當日取餐：日期由伺服器決定，不接受客戶端傳來的日期 */
    const now = taipei(); date = now.date; time = str(b.time, 5);
    if (!TIMES.includes(time)) throw bad('請選擇取餐時間');
    if (time <= now.time) throw bad('取餐時間已經過了，請選擇今天之後的時段');
  }
  const useCoupon = String(b.coupon || '').toUpperCase() === COUPON.code;
  if (useCoupon && subtotal < COUPON.min) throw bad(`優惠券需消費滿 $${COUPON.min}`);
  const discount = useCoupon ? COUPON.off : 0;
  const total = subtotal - discount;
  const created = nowIso();
  const paid = pay === 'cash' ? '待現金付款' : '已付款';       // 線上付款目前是模擬，沒有真的扣款
  const viewKey = crypto.randomBytes(16).toString('hex');
  return tx(() => {
    let id;
    for (let k = 0; k < 5; k++) { id = newOrderId(); if (!db.prepare('SELECT 1 FROM orders WHERE id=?').get(id)) break; id = null; }
    if (!id) throw bad('系統忙碌，請再試一次', 503);
    db.prepare(`INSERT INTO orders(id,view_key,user_id,mode,service,pay,name,phone,tbl,pickup_date,pickup_time,subtotal,discount,total,coupon,paid,stage,created,payment_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,0,?,?)`)
      .run(id, viewKey, user ? user.id : null, mode, service, pay, name, phone, tbl, date, time, subtotal, discount, total, useCoupon ? COUPON.code : '', paid, created, pay === 'cash' ? '' : created);
    const ins = db.prepare('INSERT INTO order_items(order_id,type,ref,name,detail,unit,qty,contents) VALUES(?,?,?,?,?,?,?,?)');
    for (const l of lines) ins.run(id, l.type, l.ref, l.name, l.detail, l.unit, l.qty, JSON.stringify(l.contents));
    return { id, key: viewKey, order: orderView(db.prepare('SELECT * FROM orders WHERE id=?').get(id)) };
  });
}

function getOrderAuthorized(id, key, user) {
  const o = db.prepare('SELECT * FROM orders WHERE id=?').get(String(id).toUpperCase());
  if (!o) throw bad('找不到訂單', 404);
  const keyOk = typeof key === 'string' && key.length === 32 && crypto.timingSafeEqual(Buffer.from(key), Buffer.from(o.view_key));
  if (!keyOk && !(user && o.user_id === user.id)) throw bad('找不到訂單', 404);
  return o;
}

// ---------- API ----------
async function readJson(req) {
  const chunks = []; let n = 0;
  for await (const c of req) { n += c.length; if (n > 64 * 1024) throw bad('資料太大', 413); chunks.push(c); }
  if (!n) return {};
  try { const v = JSON.parse(Buffer.concat(chunks).toString('utf8')); return v && typeof v === 'object' ? v : {}; } catch { throw bad('資料格式錯誤'); }
}
function sameOrigin(req) {
  const o = req.headers.origin; if (!o) return true;            // 沒有 Origin 的是 curl 等非瀏覽器工具；瀏覽器跨站送出的 POST 一定會帶
  try { return new URL(o).host === req.headers.host; } catch { return false; }
}
const send = (res, status, body) => {
  const s = JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Length': Buffer.byteLength(s) });
  res.end(s);
};

async function api(req, res, url) {
  const m = req.method, p = url.pathname.replace(/\/+$/, '');
  const ip = clientIp(req);
  if (m !== 'GET' && m !== 'HEAD' && !sameOrigin(req)) throw bad('來源不被允許', 403);
  const user = currentUser(req);

  if (m === 'GET' && p === '/api/menu') return send(res, 200, loadMenu());
  if (m === 'GET' && p === '/api/store') return send(res, 200, JSON.parse(fs.readFileSync(STORE_FILE, 'utf8')));
  if (m === 'GET' && p === '/api/me') return send(res, 200, { user, demo: DEMO, coupon: COUPON });

  if (m === 'POST' && p === '/api/register') {
    limit('reg:' + ip, 10, 10 * 60e3);
    const b = await readJson(req);
    const email = str(b.email, 120).toLowerCase(), name = str(b.name, 20), phone = digits(b.phone), pw = typeof b.password === 'string' ? b.password : '';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw bad('Email 格式不正確');
    if (!name) throw bad('請填寫稱呼');
    if (phone && (phone.length < 8 || phone.length > 15)) throw bad('電話格式不正確');
    if (pw.length < 8 || pw.length > 200) throw bad('密碼至少 8 個字元');
    if (db.prepare('SELECT 1 FROM users WHERE email=?').get(email)) throw bad('這個 Email 已經註冊過了', 409);
    const { salt, hash } = hashPw(pw);
    const r = db.prepare('INSERT INTO users(email,name,phone,pw_salt,pw_hash,created) VALUES(?,?,?,?,?,?)').run(email, name, phone, salt, hash, nowIso());
    startSession(req, res, Number(r.lastInsertRowid));
    return send(res, 201, { user: { id: Number(r.lastInsertRowid), email, name, phone }, recovery: saveRecovery(Number(r.lastInsertRowid)) });
  }
  if (m === 'POST' && p === '/api/login') {
    limit('login:' + ip, 20, 10 * 60e3);
    const b = await readJson(req);
    const email = str(b.email, 120).toLowerCase(), pw = typeof b.password === 'string' ? b.password.slice(0, 200) : '';
    limit('loginmail:' + email, 10, 10 * 60e3);
    const u = db.prepare('SELECT * FROM users WHERE email=?').get(email);
    const ok = u ? checkPw(pw, u.pw_salt, u.pw_hash) : (checkPw(pw, DUMMY.salt, DUMMY.hash), false);   // 找不到帳號也算一次雜湊，避免從回應時間猜出帳號是否存在
    if (!ok) throw bad('Email 或密碼不正確', 401);
    startSession(req, res, u.id);
    return send(res, 200, { user: { id: u.id, email: u.email, name: u.name, phone: u.phone } });
  }
  if (m === 'POST' && p === '/api/reset-password') {
    limit('reset:' + ip, 10, 10 * 60e3);
    const b = await readJson(req);
    const email = str(b.email, 120).toLowerCase(), code = normRec(b.code), pw = typeof b.password === 'string' ? b.password : '';
    limit('resetmail:' + email, 5, 10 * 60e3);
    if (pw.length < 8 || pw.length > 200) throw bad('新密碼至少 8 個字元');
    const u = db.prepare('SELECT * FROM users WHERE email=?').get(email);
    const has = u && u.rec_hash && code.length === 12;
    const ok = has ? checkPw(code, u.rec_salt, u.rec_hash) : (checkPw(code, DUMMY.salt, DUMMY.hash), false);
    if (!ok) throw bad('Email 或復原碼不正確（沒有復原碼的帳號，請登入後到「我的訂單」頁產生，或聯絡店家）', 401);
    const { salt, hash } = hashPw(pw);
    db.prepare('UPDATE users SET pw_salt=?,pw_hash=? WHERE id=?').run(salt, hash, u.id);
    db.prepare('DELETE FROM sessions WHERE user_id=?').run(u.id);                 // 密碼換了，所有裝置都要重新登入
    return send(res, 200, { ok: true, recovery: saveRecovery(u.id) });              // 復原碼只能用一次，用完換新的
  }
  if (m === 'POST' && p === '/api/recovery') {
    if (!user) throw bad('請先登入', 401);
    limit('recovery:' + user.id, 5, 10 * 60e3);
    const b = await readJson(req); const u = db.prepare('SELECT * FROM users WHERE id=?').get(user.id);
    if (!checkPw(typeof b.password === 'string' ? b.password.slice(0, 200) : '', u.pw_salt, u.pw_hash)) throw bad('密碼不正確', 401);
    return send(res, 200, { recovery: saveRecovery(u.id) });
  }
  if (m === 'POST' && p === '/api/change-password') {
    if (!user) throw bad('請先登入', 401);
    limit('chpw:' + user.id, 5, 10 * 60e3);
    const b = await readJson(req); const u = db.prepare('SELECT * FROM users WHERE id=?').get(user.id);
    const np = typeof b.newPassword === 'string' ? b.newPassword : '';
    if (!checkPw(typeof b.password === 'string' ? b.password.slice(0, 200) : '', u.pw_salt, u.pw_hash)) throw bad('目前的密碼不正確', 401);
    if (np.length < 8 || np.length > 200) throw bad('新密碼至少 8 個字元');
    const { salt, hash } = hashPw(np);
    db.prepare('UPDATE users SET pw_salt=?,pw_hash=? WHERE id=?').run(salt, hash, u.id);
    return send(res, 200, { ok: true });
  }
  if (m === 'POST' && p === '/api/logout') { endSession(req, res); return send(res, 200, { ok: true }); }

  if (m === 'POST' && p === '/api/orders') {
    limit('order:' + ip, 30, 10 * 60e3);
    return send(res, 201, createOrder(await readJson(req), user));
  }
  if (m === 'GET' && p === '/api/orders') {
    if (!user) throw bad('請先登入', 401);
    const rows = db.prepare('SELECT * FROM orders WHERE user_id=? ORDER BY created DESC LIMIT 50').all(user.id);
    return send(res, 200, { orders: rows.map(o => ({ ...orderView(o, false), key: o.view_key, summary: db.prepare('SELECT name,qty FROM order_items WHERE order_id=? ORDER BY id').all(o.id) })) });
  }
  if (m === 'POST' && p === '/api/orders/lookup') {
    limit('lookup:' + ip, 20, 10 * 60e3);
    const b = await readJson(req);
    const o = db.prepare('SELECT id,view_key,phone FROM orders WHERE id=?').get(str(b.id, 20).toUpperCase());
    const ph = digits(b.phone);
    if (!o || !ph || o.phone !== ph) throw bad('找不到訂單，請確認編號與下單時填的電話', 404);
    return send(res, 200, { id: o.id, key: o.view_key });
  }
  let mm;
  if ((mm = p.match(/^\/api\/orders\/([A-Za-z0-9]{4,20})$/)) && m === 'GET') {
    return send(res, 200, { order: orderView(getOrderAuthorized(mm[1], url.searchParams.get('key'), user)), demo: DEMO });
  }
  if ((mm = p.match(/^\/api\/orders\/([A-Za-z0-9]{4,20})\/advance$/)) && m === 'POST') {
    if (!DEMO) throw bad('未開啟示範模式', 403);
    const b = await readJson(req);
    const o = getOrderAuthorized(mm[1], str(b.key, 40), user);
    if (o.stage >= 3) throw bad('訂單已完成', 409);
    const stage = o.stage + 1, t = nowIso();
    db.prepare('UPDATE orders SET stage=?, ready=CASE WHEN ?=2 THEN ? ELSE ready END, done=CASE WHEN ?=3 THEN ? ELSE done END, paid=CASE WHEN ?=3 AND pay=\'cash\' THEN \'已付款\' ELSE paid END WHERE id=?')
      .run(stage, stage, t, stage, t, stage, o.id);
    return send(res, 200, { order: orderView(db.prepare('SELECT * FROM orders WHERE id=?').get(o.id)) });
  }
  throw bad('找不到這個 API', 404);
}

// ---------- 靜態檔案 ----------
function serveStatic(req, res, url) {
  if (req.method !== 'GET' && req.method !== 'HEAD') throw bad('不支援的方法', 405);
  let rel;
  try { rel = decodeURIComponent(url.pathname); } catch { throw bad('網址錯誤'); }
  if (rel.includes('\0')) throw bad('網址錯誤');
  if (rel === '/' ) rel = '/index.html';
  const file = path.normalize(path.join(PUBLIC_DIR, rel));
  if (file !== PUBLIC_DIR && !file.startsWith(PUBLIC_DIR + path.sep)) throw bad('找不到頁面', 404);
  if (rel.split('/').some(s => s.startsWith('.'))) throw bad('找不到頁面', 404);
  /* 白名單：根目錄的 .html、assets/ 底下的檔案、data/menu.json 與 data/store.json。server.js、db.js、資料庫、tools、tests 一律讀不到 */
  const seg = rel.split('/').filter(Boolean), top = seg[0] || '';
  const allowed = seg.length === 1 ? top.endsWith('.html') : top === 'assets' || (top === 'data' && seg.length === 2 && ['menu.json', 'store.json'].includes(seg[1]));
  if (!allowed) throw bad('找不到頁面', 404);
  let st; try { st = fs.statSync(file); } catch { throw bad('找不到頁面', 404); }
  if (!st.isFile()) throw bad('找不到頁面', 404);
  const ext = path.extname(file).toLowerCase();
  const type = MIME[ext]; if (!type) throw bad('找不到頁面', 404);
  const headers = { 'Content-Type': type };
  if (ext === '.html') {
    const html = fs.readFileSync(file, 'utf8').replaceAll('__BASE__', baseUrl(req)).replaceAll('__SERVER__', '1');   // __SERVER__＝1 代表有後端；靜態空間不會替換，前端就改用示範模式
    headers['Cache-Control'] = 'no-cache'; headers['Content-Length'] = Buffer.byteLength(html);
    res.writeHead(200, headers); return res.end(req.method === 'HEAD' ? undefined : html);
  }
  headers['Cache-Control'] = ext === '.jpg' || ext === '.png' ? 'public, max-age=86400' : 'no-cache';
  headers['Content-Length'] = st.size;
  res.writeHead(200, headers);
  if (req.method === 'HEAD') return res.end();
  fs.createReadStream(file).pipe(res);
}

const server = http.createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  try {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname.startsWith('/api/')) await api(req, res, url);
    else serveStatic(req, res, url);
  } catch (e) {
    const status = e instanceof HttpError ? e.status : 500;
    if (status === 500) console.error(e);
    if (res.headersSent) return res.end();
    if (req.url.startsWith('/api/')) send(res, status, { error: status === 500 ? '伺服器發生錯誤' : e.message });
    else { res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(`<!doctype html><meta charset="utf-8"><title>${status}</title><p style="font:16px sans-serif;padding:2em">${status === 404 ? '找不到這個頁面。<a href="/">回首頁</a>' : '發生錯誤'}</p>`); }
  }
});

if (require.main === module) {
  const seeded = seedIfEmpty();
  server.listen(PORT, HOST, () => {
    console.log(`早安廚房已啟動：http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`);
    console.log(`資料庫：${DB_PATH}${seeded ? '（已建立並放入預設菜單）' : ''}`);
    if (DEMO) console.log('示範模式開啟：訂單頁有「模擬更新訂單進度」按鈕（正式營運請設 DEMO=0）');
  });
}
module.exports = { server };
