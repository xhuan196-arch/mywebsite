/* 菜單頁：街區地圖 + 側邊選餐窗口。點建築 → 窗口「立刻」打開；小車同步出發，只是視覺回饋，絕不等它。 */
window.CITY_PAGE = true;
const cityUI = (function () {
  let map = null, active = null, stage, panel, body, head, lastAdded = null;
  const store = {
    get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} }
  };
  const isMobile = () => window.innerWidth < 800;
  function infoOf(id) {
    if (id === PLAZA.id) return { name: PLAZA.shop, icon: PLAZA.icon, sub: '固定組合更划算，只有飲料可以換', color: PLAZA.color };
    if (id === CHECKOUT.id) return { name: CHECKOUT.shop, icon: CHECKOUT.icon, sub: '確認餐點後送出訂單', color: CHECKOUT.color };
    const c = CATS.find(c => c.id === id);
    return { name: c.shop, icon: c.icon, sub: GROUPS[c.group].name, color: GROUPS[c.group].color };
  }
  /* 手機：選餐窗口是貼底的抽屜（高度見 style.css 的 --sheet-h）；地圖只在抽屜上方剩下的那塊對焦 */
  const sheetH = () => Math.min(window.innerHeight * .66, 540);
  const topbarH = () => { const t = $('.topbar'); return t ? t.offsetHeight : 0; };
  function focusRect() {
    const w = stage.clientWidth, h = stage.clientHeight;
    if (!panel.classList.contains('open')) return { x: 0, y: 0, w, h };
    if (isMobile()) return { x: 0, y: 0, w, h: Math.max(150, Math.min(h, window.innerHeight - sheetH() - topbarH() - 8)) };
    return { x: 0, y: 0, w: w - 410, h };
  }
  /* 購物車內容（地圖上的小購物車與「結帳大樓」窗口共用）：可直接加減數量 */
  const cartLinesHtml = () => views().map(v => `<div class="mc-row"><div class="mc-name"><strong>${esc(v.name)}</strong>${v.parts.length ? `<small class="muted">${v.parts.map(esc).join(' ＋ ')}</small>` : ''}</div><div class="qty sm"><button type="button" onclick="change('${v.key}',-1)" aria-label="減少一份${esc(v.name)}">−</button><b aria-live="polite">${v.qty}</b><button type="button" onclick="change('${v.key}',1)" aria-label="增加一份${esc(v.name)}">＋</button></div><span class="mc-price">${money(v.total)}</span></div>`).join('');
  const cartSumHtml = () => `${discount() ? `<div class="line"><span>優惠折抵</span><strong>-${money(discount())}</strong></div>` : ''}<div class="line total"><span>應付金額</span><strong>${money(total())}</strong></div>`;
  function renderMiniCart() {
    const box = $('#mini-cart'); if (!box || box.hidden) return;
    box.innerHTML = `<div class="mc-head"><b>🛒 我的購物車</b><button type="button" class="ph-x" id="mc-close" aria-label="收起購物車">✕</button></div>`
      + (qty() ? `<div class="mc-list">${cartLinesHtml()}</div>${cartSumHtml()}<div class="mc-act"><a class="btn light" href="cart.html">優惠碼／明細</a><button type="button" class="btn primary" onclick="goCheckout()">結帳 →</button></div>`
        : '<div class="empty">還沒有餐點，點街上的店面加入吧！</div>');
    const x = $('#mc-close'); if (x) x.onclick = () => toggleMiniCart(false);
  }
  function toggleMiniCart(open) {
    const box = $('#mini-cart'), btn = $('#stage-cart'); if (!box || !btn) return;
    const want = open === undefined ? box.hidden : open;
    box.hidden = !want; btn.setAttribute('aria-expanded', String(want));
    if (want) renderMiniCart();
  }
  const miniCard = x => `<div class="mini-card"><img src="${x.img}" alt="${x.name}"><div><h3>${x.name}</h3><p>${x.desc}</p>${infoLine(x)}<span class="price">${money(x.price)}</span></div><button class="add" onclick="add(${x.id})" aria-label="加入${x.name}">＋</button></div>`;
  function bodyHtml(id) {
    if (id === PLAZA.id) return `<p class="panel-hint">滑過或點一個套餐，組成它的店面會在地圖上亮起並出現光帶。</p>${COMBOS.map(c => comboCard(c, { hover: true, scope: 'p' })).join('')}`;
    if (id === CHECKOUT.id) {
      const vs = views();
      return vs.length
        ? `<div class="mini-lines">${cartLinesHtml()}${cartSumHtml()}</div><button class="btn primary wide" onclick="goCheckout()">前往結帳 →</button><a class="btn light wide" href="cart.html">優惠碼／明細</a>`
        : '<div class="empty">購物車還是空的，先去街上逛逛吧！</div>';
    }
    const items = ITEMS.filter(x => x.cat === id);
    const reco = lastAdded && ITEM(lastAdded) ? recoHtml(ITEM(lastAdded).pair, `吃了「${ITEM(lastAdded).name}」，推薦搭配`) : '';
    return reco + (items.length ? items.map(miniCard).join('') : '<div class="empty">這間店還在準備新菜色。</div>');
  }
  const footHtml = () => `<div class="cart-bar"><span>🛒 <b id="cb-n">${qty()}</b> 件　<b id="cb-t">${money(total())}</b></span><button type="button" class="btn light" onclick="cityUI.select('checkout')">購物車</button><button class="btn primary" onclick="goCheckout()">結帳 →</button></div>`;
  function render() {
    if (!active) return;
    const f = infoOf(active), st = body.scrollTop;
    head.innerHTML = `<span class="ph-icon" style="background:${f.color}">${f.icon}</span><div><h2>${f.name}</h2><small>${f.sub}</small></div><button class="ph-x" onclick="cityUI.close()" aria-label="關閉">✕</button>`;
    body.innerHTML = bodyHtml(active); body.scrollTop = st;
    $('#panel-foot').innerHTML = footHtml();
  }
  function select(id) {
    if (!id) return;
    active = id; lastAdded = null;
    panel.classList.add('open'); stage.classList.add('has-panel');
    document.body.classList.toggle('panel-open', isMobile());
    render(); body.scrollTop = 0;
    /* 讓整個地圖區域落在視窗內，窗口底部的「結帳」才不會被切掉 */
    if (isMobile()) window.scrollTo({ top: stage.getBoundingClientRect().top + window.scrollY - topbarH() - 4 });
    else stage.scrollIntoView({ block: 'nearest' });
    map.highlight([]); map.select(id);
    document.querySelectorAll('#shop-chips button').forEach(b => b.setAttribute('aria-pressed', b.dataset.id === id ? 'true' : 'false'));
  }
  function close() {
    active = null; panel.classList.remove('open'); stage.classList.remove('has-panel');
    document.querySelectorAll('#shop-chips button').forEach(b => b.setAttribute('aria-pressed', 'false'));
    document.body.classList.remove('panel-open');
    map.highlight([]); map.select(null);
  }
  window.comboHover = id => { if (active !== PLAZA.id || !map) return; const c = id && COMBO(id); map.highlight(c ? comboCats(c) : []); };
  function refreshCartBits() {
    const n = $('#sc-n'), t = $('#sc-t'); if (n) n.textContent = qty(); if (t) t.textContent = money(total());
    const a = $('#cb-n'), b = $('#cb-t'); if (a) a.textContent = qty(); if (b) b.textContent = money(total());
    if (active === CHECKOUT.id) render();
    renderMiniCart();
  }
  function toList(forced) {
    const cv = $('#city-view'), lv = $('#list-view'), btn = $('#btn-list');
    const showList = forced || lv.hidden;
    lv.hidden = !showList; cv.style.display = showList ? 'none' : '';
    if (showList) { renderMenuList(); if (map) map.setPaused(true); }
    else if (map) map.setPaused($('#btn-pause').getAttribute('aria-pressed') === 'true');
    if (btn) btn.textContent = showList ? '🗺 街區地圖' : '☰ 文字清單';
  }
  function init() {
    stage = $('#city-stage'); panel = $('#city-panel'); body = $('#panel-body'); head = $('#panel-head');
    /* 快速前往：給鍵盤與手機用的店面按鈕（畫布本身不能用 Tab 操作） */
    const chips = $('#shop-chips');
    if (chips) {
      chips.innerHTML = [...CATS.map(c => [c.id, c.icon, c.shop]), [PLAZA.id, PLAZA.icon, PLAZA.shop], [CHECKOUT.id, CHECKOUT.icon, CHECKOUT.shop]]
        .map(([id, icon, name]) => `<button type="button" class="chip-btn" data-id="${esc(id)}" aria-pressed="false">${icon} ${esc(name)}</button>`).join('');
      chips.onclick = e => { const b = e.target.closest('button'); if (b) select(b.dataset.id); };
    }
    const sel = $('#light-sel');
    sel.innerHTML = `<option value="auto">光線：跟隨臺灣時間</option>` + Object.entries(CityMap.LIGHTS).map(([k, v]) => `<option value="${k}">${v.name}</option>`).join('');
    sel.value = store.get('bk_light') || 'auto';
    if (!sel.value) sel.value = 'auto';
    try { map = CityMap.create({ container: stage, mode: 'play', light: sel.value, focusRect, onSelect: select }); }
    catch (e) { console.error(e); toList(true); return; }
    sel.onchange = () => { map.setLight(sel.value); store.set('bk_light', sel.value); };
    const pb = $('#btn-pause'), rb = $('#btn-reduce');
    pb.onclick = () => { const p = pb.getAttribute('aria-pressed') !== 'true'; pb.setAttribute('aria-pressed', p); pb.textContent = p ? '▶ 播放動畫' : '❚❚ 暫停動畫'; map.setPaused(p); };
    rb.onclick = () => { const r = rb.getAttribute('aria-pressed') !== 'true'; rb.setAttribute('aria-pressed', r); rb.textContent = '減少動態：' + (r ? '開' : '關'); map.setReduce(r); store.set('bk_reduce', r ? '1' : '0'); };
    if (store.get('bk_reduce') === '1' || (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches)) rb.click();
    $('#z-in').onclick = () => map.zoom(.15); $('#z-out').onclick = () => map.zoom(-.15);
    $('#z-reset').onclick = () => { if (active) close(); map.resetView(); };
    $('#btn-list').onclick = () => toList(false);
    window.addEventListener('keydown', e => { if (e.key === 'Escape' && active) close(); });
    window.addEventListener('resize', () => { if (active) { document.body.classList.toggle('panel-open', isMobile()); map.refreshFocus(); } });
    const sc = $('#stage-cart'); if (sc) sc.onclick = () => toggleMiniCart();
    cartHooks.push(refreshCartBits); refreshCartBits();
    const q = new URLSearchParams(location.search);
    if (q.get('view') === 'list') toList(false);
    else if (q.get('shop')) { const id = q.get('shop'); if (CATS.some(c => c.id === id) || id === PLAZA.id || id === CHECKOUT.id) setTimeout(() => select(id), 60); }
  }
  onAppReady(init);
  return { _map: () => map, toggleCart: toggleMiniCart, select, close, toList, afterAdd(id, fromReco) { if (!fromReco) lastAdded = id; if (active && active !== PLAZA.id && active !== CHECKOUT.id) render(); } };
})();
