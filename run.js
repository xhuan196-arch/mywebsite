'use strict';
// 啟動一個用暫存資料庫的伺服器，跑 API 測試，結束後清掉
const { spawn } = require('node:child_process');
const path = require('node:path'); const os = require('node:os'); const fs = require('node:fs');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bk-test-'));
const port = 3199;
const srv = spawn(process.execPath, ['--no-warnings', path.join(__dirname, '..', 'server.js')], { env: { ...process.env, PORT: String(port), DB_PATH: path.join(dir, 't.db'), DEMO: '1' }, stdio: 'ignore' });
const done = code => { srv.kill(); fs.rmSync(dir, { recursive: true, force: true }); process.exit(code); };
setTimeout(() => {
  const t = spawn(process.execPath, [path.join(__dirname, 'api.test.js')], { env: { ...process.env, BASE: `http://127.0.0.1:${port}` }, stdio: 'inherit' });
  t.on('exit', done);
}, 1200);
