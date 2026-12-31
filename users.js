#!/usr/bin/env node
'use strict';
// 會員管理工具（店家／管理者在伺服器上執行）：列出會員、幫忘記密碼又沒有復原碼的人重設密碼
// 用法：node tools/users.js list | reset-password <email>
const crypto = require('node:crypto');
const { db } = require('../db');
const [cmd, email] = process.argv.slice(2);
if (cmd === 'list') {
  const rows = db.prepare('SELECT id,email,name,phone,created FROM users ORDER BY id').all();
  console.log(rows.length ? rows.map(u => `${u.id}\t${u.email}\t${u.name}\t${u.phone}\t${u.created}`).join('\n') : '（還沒有會員）');
} else if (cmd === 'reset-password' && email) {
  const u = db.prepare('SELECT id FROM users WHERE email=?').get(String(email).toLowerCase());
  if (!u) { console.error('找不到這個 Email'); process.exit(1); }
  const tmp = crypto.randomBytes(9).toString('base64url');          // 12 字元的暫時密碼
  const salt = crypto.randomBytes(16).toString('hex'), hash = crypto.scryptSync(tmp, Buffer.from(salt, 'hex'), 64).toString('hex');
  db.prepare('UPDATE users SET pw_salt=?,pw_hash=? WHERE id=?').run(salt, hash, u.id);
  db.prepare('DELETE FROM sessions WHERE user_id=?').run(u.id);
  console.log(`已重設。暫時密碼：${tmp}\n請交給本人，並請他登入後立刻到「忘記密碼」頁換成自己的密碼。`);
} else { console.log('用法：node tools/users.js list | reset-password <email>'); }
