#!/usr/bin/env node
'use strict';
// 菜單管理工具：不用改程式就能調整價格、上下架、匯出入菜單
// 用法：node tools/menu.js <指令>
const fs = require('node:fs');
const { db, seedIfEmpty, importMenu, loadMenu } = require('../db');
seedIfEmpty();
const [cmd, ...a] = process.argv.slice(2);
const help = `指令：
  list                          列出所有品項與套餐
  set-price <品項id|套餐id> <價格>  修改價格
  hide <品項id|套餐id>            下架（客人看不到；含該品項的套餐也會暫時隱藏）
  show <品項id|套餐id>            重新上架
  export <檔案.json>             匯出整份菜單（含下架品項）
  import <檔案.json>             用檔案取代整份菜單（先檢查，有錯就整個不套用）`;
const kind = id => (db.prepare('SELECT 1 FROM items WHERE id=?').get(Number(id)) ? 'items' : db.prepare('SELECT 1 FROM combos WHERE id=?').get(id) ? 'combos' : null);
const key = (k, id) => (k === 'items' ? Number(id) : id);
try {
  if (cmd === 'list') {
    const m = loadMenu(true);
    for (const i of m.items) console.log(`品項 ${String(i.id).padEnd(3)} ${i.name.padEnd(8, '　')} $${i.price}  [${i.cat}]${i.active ? '' : '  (已下架)'}`);
    for (const c of m.combos) console.log(`套餐 ${c.id.padEnd(8)} ${c.name.padEnd(8, '　')} $${c.price}${c.active ? '' : '  (已下架)'}`);
  } else if (cmd === 'set-price') {
    const p = Number(a[1]); const k = kind(a[0]);
    if (!k || !Number.isInteger(p) || p < 0) throw new Error('用法：set-price <id> <0 以上的整數>；id 要存在');
    db.prepare(`UPDATE ${k} SET price=? WHERE id=?`).run(p, key(k, a[0])); console.log('已更新');
  } else if (cmd === 'hide' || cmd === 'show') {
    const k = kind(a[0]); if (!k) throw new Error('找不到這個 id');
    db.prepare(`UPDATE ${k} SET active=? WHERE id=?`).run(cmd === 'show' ? 1 : 0, key(k, a[0])); console.log(cmd === 'show' ? '已上架' : '已下架');
  } else if (cmd === 'export' && a[0]) {
    fs.writeFileSync(a[0], JSON.stringify(loadMenu(true), null, 2)); console.log('已匯出到', a[0]);
  } else if (cmd === 'import' && a[0]) {
    importMenu(JSON.parse(fs.readFileSync(a[0], 'utf8'))); console.log('已匯入');
  } else console.log(help);
} catch (e) { console.error('失敗：' + e.message); process.exitCode = 1; }
