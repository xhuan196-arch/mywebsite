'use strict';
// 資料庫模組：只用 Node 內建的 node:sqlite（需要 Node 22.13 以上）
const path = require('node:path');
const fs = require('node:fs');
let DatabaseSync;
try { ({ DatabaseSync } = require('node:sqlite')); } catch (e) {
  console.error(`這個網站需要 Node.js 22.13 或更新版本（目前是 ${process.version}）。請到 https://nodejs.org 安裝後再啟動。`);
  process.exit(1);
}

const DB_PATH = process.env.DB_PATH || path.join(__dirname, 'data', 'breakfast.db');
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

db.exec(`
CREATE TABLE IF NOT EXISTS groups_ (id TEXT PRIMARY KEY, name TEXT NOT NULL, color TEXT NOT NULL, sort INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS cats (id TEXT PRIMARY KEY, grp TEXT NOT NULL REFERENCES groups_(id), shop TEXT NOT NULL, icon TEXT NOT NULL, sort INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS items (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, cat TEXT NOT NULL REFERENCES cats(id), price INTEGER NOT NULL CHECK(price >= 0),
  descr TEXT NOT NULL DEFAULT '', img TEXT NOT NULL DEFAULT '', pair TEXT NOT NULL DEFAULT '[]', options TEXT NOT NULL DEFAULT '[]', info TEXT NOT NULL DEFAULT '{}',
  active INTEGER NOT NULL DEFAULT 1, sort INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS combos (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, descr TEXT NOT NULL DEFAULT '', img TEXT NOT NULL DEFAULT '', price INTEGER NOT NULL CHECK(price >= 0),
  fixed TEXT NOT NULL DEFAULT '[]', slots TEXT NOT NULL DEFAULT '[]', active INTEGER NOT NULL DEFAULT 1, sort INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT NOT NULL UNIQUE, name TEXT NOT NULL, phone TEXT NOT NULL DEFAULT '',
  pw_salt TEXT NOT NULL, pw_hash TEXT NOT NULL, created TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY, view_key TEXT NOT NULL, user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  mode TEXT NOT NULL, service TEXT NOT NULL, pay TEXT NOT NULL, name TEXT NOT NULL, phone TEXT NOT NULL,
  tbl TEXT NOT NULL DEFAULT '', pickup_date TEXT NOT NULL DEFAULT '', pickup_time TEXT NOT NULL DEFAULT '',
  subtotal INTEGER NOT NULL, discount INTEGER NOT NULL, total INTEGER NOT NULL, coupon TEXT NOT NULL DEFAULT '',
  paid TEXT NOT NULL, stage INTEGER NOT NULL DEFAULT 0, created TEXT NOT NULL, payment_at TEXT NOT NULL DEFAULT '',
  ready TEXT NOT NULL DEFAULT '', done TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS order_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT, order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  type TEXT NOT NULL, ref TEXT NOT NULL, name TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '',
  unit INTEGER NOT NULL, qty INTEGER NOT NULL, contents TEXT NOT NULL DEFAULT '[]');
CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(user_id, created);
CREATE INDEX IF NOT EXISTS idx_orders_phone ON orders(phone);
`);

// 舊資料庫升級：早期版本沒有 items.info（備餐時間／份量／過敏原）欄位
if (!db.prepare('PRAGMA table_info(items)').all().some(c => c.name === 'info')) db.exec("ALTER TABLE items ADD COLUMN info TEXT NOT NULL DEFAULT '{}'");

// 舊資料庫升級：忘記密碼用的「復原碼」（只存雜湊，不存明碼）
if (!db.prepare('PRAGMA table_info(users)').all().some(c => c.name === 'rec_hash')) {
  db.exec("ALTER TABLE users ADD COLUMN rec_salt TEXT NOT NULL DEFAULT ''"); db.exec("ALTER TABLE users ADD COLUMN rec_hash TEXT NOT NULL DEFAULT ''");
}

// 第一次啟動（items 是空的）才灌入預設菜單（data/menu.json，靜態示範模式也讀同一份）；之後菜單以資料庫為準，不會被覆蓋
function seedIfEmpty() {
  const n = db.prepare('SELECT COUNT(*) AS n FROM items').get().n;
  if (n > 0) return false;
  const seed = JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'menu.json'), 'utf8'));
  importMenu(seed);
  return true;
}

function tx(fn) {
  db.exec('BEGIN');
  try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
}

// 匯入整份菜單（取代現有）。含基本檢查，避免寫進壞資料
function importMenu(m) {
  const ids = new Set((m.items || []).map(i => i.id));
  const cats = new Set((m.cats || []).map(c => c.id));
  const groups = new Set((m.groups || []).map(g => g.id));
  for (const c of m.cats) if (!groups.has(c.group)) throw new Error(`分類「${c.id}」的街區 ${c.group} 不存在`);
  for (const g of m.groups) if (m.cats.filter(c => c.group === g.id).length > 2) throw new Error(`街區「${g.name}」超過 2 個分類：3D 地圖每條街目前最多放 2 間店（要放更多需先擴充 assets/city.js 的 layout）`);
  for (const i of m.items) {
    if (!cats.has(i.cat)) throw new Error(`品項「${i.name}」的分類 ${i.cat} 不存在`);
    if (!Number.isInteger(i.price) || i.price < 0) throw new Error(`品項「${i.name}」價格必須是 0 以上的整數`);
    for (const p of i.pair || []) if (!ids.has(p)) throw new Error(`品項「${i.name}」推薦搭配的品項 ${p} 不存在`);
  }
  for (const c of m.combos || []) {
    for (const f of c.fixed) if (!ids.has(f)) throw new Error(`套餐「${c.name}」固定品項 ${f} 不存在`);
    for (const s of c.slots) if (!ids.has(s.def) || !cats.has(s.cat)) throw new Error(`套餐「${c.name}」的可換品項設定有誤`);
  }
  tx(() => {
    db.exec('DELETE FROM combos; DELETE FROM items; DELETE FROM cats; DELETE FROM groups_;');
    const g = db.prepare('INSERT INTO groups_(id,name,color,sort) VALUES(?,?,?,?)');
    m.groups.forEach((x, k) => g.run(x.id, x.name, x.color, k));
    const c = db.prepare('INSERT INTO cats(id,grp,shop,icon,sort) VALUES(?,?,?,?,?)');
    m.cats.forEach((x, k) => c.run(x.id, x.group, x.shop, x.icon, k));
    const i = db.prepare('INSERT INTO items(id,name,cat,price,descr,img,pair,options,info,active,sort) VALUES(?,?,?,?,?,?,?,?,?,?,?)');
    m.items.forEach((x, k) => i.run(x.id, x.name, x.cat, x.price, x.desc || '', x.img || '', JSON.stringify(x.pair || []), JSON.stringify(x.options || []), JSON.stringify(x.info || {}), x.active === false ? 0 : 1, k));
    const b = db.prepare('INSERT INTO combos(id,name,descr,img,price,fixed,slots,active,sort) VALUES(?,?,?,?,?,?,?,?,?)');
    (m.combos || []).forEach((x, k) => b.run(x.id, x.name, x.desc || '', x.img || '', x.price, JSON.stringify(x.fixed), JSON.stringify(x.slots), x.active === false ? 0 : 1, k));
  });
}

// 給前端的菜單。includeHidden=true 時連下架品項一起輸出（匯出用）
function loadMenu(includeHidden = false) {
  const act = includeHidden ? '' : 'WHERE active=1';
  const groups = db.prepare('SELECT id,name,color FROM groups_ ORDER BY sort').all();
  const cats = db.prepare('SELECT id,grp AS "group",shop,icon FROM cats ORDER BY sort').all();
  const items = db.prepare(`SELECT id,name,cat,price,descr AS desc,img,pair,options,info,active FROM items ${act} ORDER BY sort`).all()
    .map(r => ({ ...r, pair: JSON.parse(r.pair), options: JSON.parse(r.options), info: JSON.parse(r.info), active: !!r.active }));
  const live = new Set(items.map(i => i.id));
  for (const i of items) i.pair = i.pair.filter(p => live.has(p));
  const combos = db.prepare(`SELECT id,name,descr AS desc,img,price,fixed,slots,active FROM combos ${act} ORDER BY sort`).all()
    .map(r => ({ ...r, fixed: JSON.parse(r.fixed), slots: JSON.parse(r.slots), active: !!r.active }))
    // 套餐裡有任何品項下架時，整個套餐一起隱藏，避免客人點到買不到的東西
    .filter(c => includeHidden || (c.fixed.every(f => live.has(f)) && c.slots.every(s => live.has(s.def))));
  if (!includeHidden) for (const i of items) delete i.active;
  if (!includeHidden) for (const c of combos) delete c.active;
  return { groups, cats, items, combos };
}

module.exports = { db, DB_PATH, seedIfEmpty, importMenu, loadMenu, tx };
