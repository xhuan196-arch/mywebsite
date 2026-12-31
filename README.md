# 早安廚房 Breakfast Kitchen

低多邊形早餐街區點餐網站：首頁是展示用 3D 街區，菜單頁是可點擊的點餐地圖；有購物車、結帳、訂單進度動畫、訂單查詢與會員。
這一版加上了**後端**：菜單、訂單、會員都存在伺服器的 SQLite 資料庫裡。

- 後端：Node.js 內建模組（`http`、`crypto`、`node:sqlite`），**不需要 `npm install`**
- 前端：原生 HTML / CSS / JavaScript，3D 街區是自寫的 Canvas 2D 引擎（`assets/city.js`）

## 啟動

需要 **Node.js 22.13 或更新版本**（`node -v` 可以查看）。

```bash
cd breakfast-kitchen
node server.js          # 或 npm start（會隱藏 node:sqlite 的實驗性警告）
```

然後開瀏覽器到 <http://localhost:3000>。第一次啟動會自動建立資料庫 `data/breakfast.db` 並放入預設菜單。

> ⚠️ 不能再用「點兩下 `index.html`」的方式開了：菜單和訂單要向伺服器要資料。直接開檔案時，頁面上方會出現「連不到點餐伺服器」的提示。

想用手機測試（同一個 Wi-Fi）：`HOST=0.0.0.0 node server.js`，再用 `http://電腦的區網IP:3000` 開。

### 環境變數（都是選填）

| 變數 | 預設 | 說明 |
|---|---|---|
| `PORT` | `3000` | 連接埠 |
| `HOST` | `127.0.0.1` | 只給本機連線；要開放給別台裝置用 `0.0.0.0` |
| `DB_PATH` | `data/breakfast.db` | 資料庫檔位置 |
| `PUBLIC_URL` | 自動判斷 | 正式網址（例如 `https://example.com`），會寫進分享預覽（og:image）。有 HTTPS 時 cookie 會自動加 `Secure` |
| `DEMO` | `1` | `1`＝訂單頁顯示「模擬更新訂單進度」按鈕。**正式營運請設 `0`**（見「已知限制」） |
| `TRUST_PROXY` | `0` | 放在反向代理（Nginx 等）後面時設 `1`，才會採用 `X-Forwarded-*` 標頭 |

## 資料夾

```
server.js          伺服器：靜態網頁 + JSON API
db.js              資料庫結構、種子資料匯入、菜單讀取
data/breakfast.db  資料庫（自動建立，已加進 .gitignore）
tools/menu.js      菜單管理工具
tests/             API 測試（npm test）
*.html             9 個頁面（放在根目錄，和你原本的 repo 結構一樣）
assets/            js / css / 圖片
data/menu.json     預設菜單（伺服器第一次啟動時匯入資料庫；示範模式直接讀它）
data/store.json    店家資訊（營業時間、地址、電話、取餐位置）
assets/local-api.js  示範模式：沒有伺服器時，把資料存在瀏覽器
.github/workflows/pages.yml  GitHub Pages 自動發布
.devcontainer/     GitHub Codespaces 設定
```

## 要你補的內容：店家資訊

`data/store.json` 裡的營業時間、地址、電話、取餐位置目前都是 **「待補」**（我不能替你編造）。
填好後存檔，重新整理網頁即可（頁尾會顯示；不用重啟）。

```json
{ "name": "早安廚房", "hours": "週一至週日 06:30–12:00", "address": "…", "phone": "…", "pickup": "…", "prep": "約 8–12 分鐘", "allergen": "含蛋、奶、麩質、大豆", "note": "" }
```

`prep`（備餐時間）與 `allergen`（過敏原提醒）也是「待補」，會顯示在頁尾與結帳頁。

### 每個品項的備餐時間／份量／過敏原

菜單裡每個品項可以多一個 `info`（沒填就不顯示，菜單頁會提醒「待補」）：

```json
{ "id": 9, "name": "培根蛋堡", "price": 65, "info": { "prep": 6, "portion": "約 180 g", "allergens": ["蛋", "麩質", "大豆"] } }
```

`prep` 單位是分鐘。這些資料只有店家知道，**我沒有替你編**。

## 兩種執行方式（同一份程式）

| | 有後端（`node server.js`） | 示範模式（GitHub Pages 等靜態空間） |
|---|---|---|
| 菜單 | 資料庫 | 讀 `data/menu.json` |
| 會員／訂單 | 存在伺服器資料庫，所有人共用 | 只存在**這個瀏覽器**，換瀏覽器或清資料就消失 |
| 切換方式 | 自動：伺服器送出網頁時會標記「有後端」，沒有標記就走示範模式，頁面上方會出現「示範模式」提示條 | |

示範模式適合展示畫面與流程；真的要收訂單請用有後端的方式。示範模式的價格計算與驗證規則和後端相同（寫在 `local-api.js`），但沒有任何防竄改能力，因為資料就在使用者自己的瀏覽器裡。

## 放到 GitHub

**A. GitHub Pages（示範模式，免費、最簡單）**
1. 把這些檔案放進 GitHub 的一個 repo（預設分支 `main`）。
2. repo 的 Settings → Pages → Build and deployment → Source 選 **GitHub Actions**。
3. 之後每次 push 到 `main`，`.github/workflows/pages.yml` 會自動發布網頁檔，網址是 `https://帳號.github.io/repo名稱/`。

**B. Codespaces（有後端，臨時展示）**
1. repo 頁面 Code → Codespaces → Create codespace。
2. 開好後會自動執行 `npm start`；到下方「Ports」分頁找到 3000，右鍵 → Port Visibility → Public，就能把網址給別人看。
3. 不用時要停止（甚至刪除）Codespace，避免消耗免費額度。關掉之後網址就失效。

**C. 要長期有後端**：租能跑 Node.js 的主機，並選有持久磁碟的方案（否則重啟後資料庫會被清空）。

## 目前菜單（範例價格，請依實際調整）

6 個分類、23 個品項、7 種套餐：漢堡、吐司、蛋餅、**飯糰（新增，副餐街）**、小點、飲料。新增的品項與價格是我依一般早餐店行情「提案」的，不是你的真實價格，請用下面的工具或直接改 `data/menu.json` 調整。舊的資料庫會自動補上 `info` 欄位（不會遺失訂單）。

## 管理菜單（不用改程式）

```bash
node tools/menu.js list                     # 看目前所有品項與套餐
node tools/menu.js set-price 6 45           # 品項 6 改成 $45
node tools/menu.js hide 8                   # 下架品項 8（含它的套餐會暫時隱藏）
node tools/menu.js show 8                   # 重新上架
node tools/menu.js export menu.json         # 匯出整份菜單，用文字編輯器改
node tools/menu.js import menu.json         # 改完匯入（先檢查，有錯整份都不套用）
```

新增品項／分類：匯出 → 在 JSON 加一筆 → 匯入。地圖上的店面會自己長出來。（只用示範模式的話，直接改 `data/menu.json`。資料庫一旦建好，之後菜單以資料庫為準，改這個檔不會影響，要用上面的工具。）
改價格後，客人瀏覽器裡舊的購物車會用新價格重算；已下架的品項會從購物車自動移除並提示。

## 功能與 API

- 訂單：結帳時**價格一律由伺服器重算**（不信任瀏覽器送來的金額）；套餐只接受「飲料位」換成同分類的品項，補差額；優惠碼 `GOOD50`（滿 $200 折 $50）。
- 訂單編號隨機產生；看訂單需要「分享連結裡的 key」或「用編號＋下單電話查詢」或「登入的訂單擁有者」。
- 會員：Email＋密碼註冊／登入。密碼用 scrypt 加鹽雜湊；登入狀態是 HttpOnly + SameSite=Lax 的 cookie（資料庫只存 token 的雜湊）；登入／註冊／查詢有簡單的次數限制；跨站 POST 會被擋。
- 會員的訂單會記在 `account.html`；訪客也可以下單。

| 方法 | 路徑 | 說明 |
|---|---|---|
| GET | `/api/menu` `/api/store` `/api/me` | 菜單、店家資訊、目前登入者 |
| POST | `/api/register` `/api/login` `/api/logout` | 會員 |
| POST | `/api/orders` | 建立訂單 |
| GET | `/api/orders` | 我的訂單（需登入） |
| GET | `/api/orders/:id?key=…` | 單筆訂單 |
| POST | `/api/orders/lookup` | 用編號＋電話換取查看用的 key |
| POST | `/api/orders/:id/advance` | 示範用：推進進度（`DEMO=1` 才有效） |

## 備份

停止伺服器後，複製 `data/breakfast.db`（若有 `-wal`、`-shm` 檔也一起）即可。

## 已知限制（誠實版）

1. **沒有店員後台。** 訂單進度目前只能用示範按鈕推進，所以預設 `DEMO=1`。真的營運前需要做後台（或用 `DEMO=0` 並自行更新資料庫）——下一輪可以做。
2. **付款是模擬的。** 選線上付款只會跳出確認框並標記「已付款」，不會扣款。要收錢必須接金流（綠界、藍新、LINE Pay 等），需要你申請商家帳號。
3. **沒有「忘記密碼」與 Email 驗證**（需要寄信服務）。
4. 登入／下單的次數限制存在記憶體裡，重啟會歸零；對外公開時建議前面再放反向代理並開 HTTPS。
5. **3D 地圖每條街目前最多放 2 間店**（超過時匯入菜單會提示）。要放更多需要擴充 `assets/city.js` 的 `layout()`。
6. **GitHub Pages 這類純靜態空間無法執行後端**，只能用示範模式。要長期上線並共用訂單，需要能跑 Node.js 的主機（有「持久磁碟」的方案）。`pages.yml` 與 `.devcontainer` 我只在本機模擬過（靜態空間的子路徑、兩種模式的完整流程），還沒有真的推上 GitHub 跑過。
7. 客製化選項（`options`）在資料庫已預留欄位，介面還沒做。

## 這一輪的修版對照（健檢報告 16 項）

| # | 項目 | 處理 |
|---|---|---|
| 1 | 清單版套餐飲料選擇被忽略 | 每張套餐卡有自己的選單編號，只讀自己那張 |
| 2 | 購物車有不存在的品項會整頁壞掉 | 載入時檢查並移除，並顯示提示 |
| 3 | 選餐窗口在手機太矮、筆電被切掉 | 手機改成貼底抽屜（內容區 113px → 約 290px）；桌機舞台高度扣掉上方標題，結帳鈕完整在視窗內 |
| 4 | 街名牌壓住店名；結帳大樓被裁掉 | 街名牌自動避開所有標籤；初始鏡頭重新對焦（五種螢幕寬度實測） |
| 5 | 首頁文字卡蓋住街區 | 手機上改成地圖在上、文字在下 |
| 6 | 沒有店家資訊 | 頁尾加營業時間／地址／電話／取餐位置，內容標「待補」等你填 |
| 7 | 結帳頁看不到餐點 | 摘要列出品項與套餐內容 |
| 8 | 11 個欄位標籤沒有關聯 | 全部加上 `for`／`id` |
| 9 | 對比度不足 | 橘色調深（白字 2.13 → 5.08）、說明文字 4.0 → 5.9、未完成步驟 2.5 → 5.0 |
| 10 | 地圖閒置也全速重繪 | 閒置上限 30fps、捲出畫面完全停止（2 秒 110 幀 → 60 幀 → 0 幀） |
| 11 | 餐點圖名稱是 □□□ | 8 張圖重畫成正確中文名稱 |
| 12 | 示範站定位 | 訂單、會員改為真的存資料庫；仍標明付款是模擬、進度按鈕是示範 |
| 13 | 缺 meta／og／favicon | 全部頁面補上 |
| 14 | 地圖無法用鍵盤操作 | 地圖上方加「快速前往」店面按鈕列（鍵盤、手機都能用） |
| 15 | 標題跳級、數量鈕太小 | 標題層級依序；數量鈕 27px → 40px；另加「跳到主要內容」連結 |
| 16 | README 過時 | 本檔 |

另外順手修了兩個健檢時沒列到的問題：手機版選單連結完全被隱藏（現在是一排可橫向捲動的連結）；手機的清單版套餐卡片會造成頁面橫向捲動。

## 上傳到 GitHub 時的注意事項

- 網頁上傳不會帶上以「.」開頭的隱藏資料夾／檔案：`.github/`（自動部署 Pages）、`.devcontainer/`（Codespaces 自動啟動）、`.gitignore`。這三個要用 git／GitHub Desktop 上傳，或在 GitHub 網頁按 Add file → Create new file，檔名輸入完整路徑（如 `.github/workflows/pages.yml`）貼上內容。
- 舊的 `README.txt` 已被本檔取代，請在 repo 刪掉。

## 測試

```bash
npm test      # 49 項 API 測試：價格重算、驗證、權限、登入、路徑穿越……
```
