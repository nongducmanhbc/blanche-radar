// Blanche Radar: app điện thoại. Dữ liệu chủ đề và kênh đã xem dùng chung với tiện ích Niche Radar Plus qua Firestore trên Google Cloud (sync-core.js), khóa bằng mã đồng bộ.
(() => {
  const VERSION = '1.4.0';
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => [...(r || document).querySelectorAll(s)];
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const DAY = 86400000;
  const fmt = (n) => { if (n == null || isNaN(n)) return '–'; n = +n; const a = Math.abs(n); if (a >= 1e9) return (n / 1e9).toFixed(a >= 1e10 ? 0 : 1).replace(/\.0$/, '') + 'B'; if (a >= 1e6) return (n / 1e6).toFixed(a >= 1e7 ? 0 : 1).replace(/\.0$/, '') + 'M'; if (a >= 1e3) return (n / 1e3).toFixed(a >= 1e4 ? 0 : 1).replace(/\.0$/, '') + 'K'; return '' + Math.round(n); };
  const grp = (n) => n == null ? '–' : (+n).toLocaleString('vi-VN');
  const ago = (ts) => { if (!ts) return ''; const d = (Date.now() - new Date(ts).getTime()) / 1000; if (d < 3600) return Math.max(1, Math.round(d / 60)) + ' phút'; if (d < 86400) return Math.round(d / 3600) + ' giờ'; if (d < 86400 * 60) return Math.round(d / 86400) + ' ngày'; if (d < 86400 * 730) return Math.round(d / 86400 / 30.4) + ' tháng'; return (d / 86400 / 365).toFixed(1).replace(/\.0$/, '') + ' năm'; };
  const dur = (s) => { if (!s) return ''; const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(x).padStart(2, '0'); };
  const perDay = (v) => v && v.views != null && v.pub ? v.views / Math.max(1, (Date.now() - new Date(v.pub)) / DAY) : null;
  const uid = () => 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const isCid = (x) => /^UC[\w-]{22}$/.test(x);

  // ---------- lưu trữ ----------
  const ls = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } };
  const put = (k, v) => localStorage.setItem(k, JSON.stringify(v));
  const S = {
    topics: ls('br.topics', []),
    seen: Object.assign({ map: {}, last: '' }, ls('br.seen', {})),
    prefs: Object.assign({ tab: 'follow', sort: 'views30', region: '', scanSort: 'views30', scanTab: 'ch', scanKind: 'all', vSort: 'views', trRegion: 'VN', trCat: '0', trTab: 'vd', trSort: 'views' }, ls('br.prefs', {})),
    key: localStorage.getItem('br.key') || '',
    sync: ls('br.sync', {}),
  };
  YT.setKey(S.key);
  const saveTopics = () => { put('br.topics', S.topics); queueSync(2500); };
  const saveSeen = () => { put('br.seen', S.seen); queueSync(8000); };
  const savePrefs = () => put('br.prefs', S.prefs);
  const saveSync = () => put('br.sync', S.sync);

  function toast(t, ms) { const el = $('#toast'); el.textContent = t; el.classList.add('on'); clearTimeout(toast.h); toast.h = setTimeout(() => el.classList.remove('on'), ms || 2600); }

  // ---------- đồng bộ ----------
  let syncT = 0, syncing = false, syncAgain = false;
  function queueSync(ms) { if (!S.sync.token) return; clearTimeout(syncT); syncT = setTimeout(syncNow, ms); }
  async function syncNow() {
    if (!S.sync.token) { syncUi(); return; }
    if (syncing) { syncAgain = true; return; }
    syncing = true; syncUi();
    const tB = JSON.stringify(S.topics), sB = JSON.stringify(S.seen);
    try {
      const r = await BRSync.syncOnce({ token: S.sync.token, snap: S.sync.snap, api: localStorage.getItem('br.fsBase') || undefined }, { topics: S.topics, seen: S.seen });
      const edited = JSON.stringify(S.topics) !== tB || JSON.stringify(S.seen) !== sB;
      if (edited) syncAgain = true;
      else {
        let changed = false;
        if (JSON.stringify(r.topics) !== tB) { S.topics = r.topics; put('br.topics', S.topics); changed = true; }
        if (JSON.stringify(r.seen) !== sB) { S.seen = r.seen; put('br.seen', S.seen); changed = true; }
        S.sync.snap = r.snap;
        if (changed) rerenderSoft();
      }
      Object.assign(S.sync, { at: Date.now(), err: '' });
    } catch (e) {
      Object.assign(S.sync, { err: String(e.message || e), errAt: Date.now() });
    } finally {
      saveSync(); syncing = false; syncUi();
      if (syncAgain) { syncAgain = false; queueSync(2000); }
    }
  }
  function useToken(k) { if (k !== S.sync.token) { S.sync = { token: k }; saveSync(); } syncNow(); }
  function syncUi() {
    const d = $('#syncdot'), s = S.sync;
    d.className = 'syncdot' + (!s.token ? '' : syncing ? ' busy' : s.err && (!s.at || s.errAt > s.at) ? ' err' : s.at ? ' ok' : '');
    $('#synctxt').textContent = !s.token ? 'Chưa đồng bộ' : syncing ? 'Đang đồng bộ' : s.err && (!s.at || s.errAt > s.at) ? 'Lỗi đồng bộ' : 'Đã đồng bộ';
    if (S.prefs.tab === 'set') { const st = $('#syncst'); if (st) st.innerHTML = syncStatusHtml(); }
  }
  function syncStatusHtml() {
    const s = S.sync;
    if (!s.token) return '<span class="mut">Chưa bật đồng bộ.</span>';
    if (syncing) return '<span class="gold">Đang đồng bộ…</span>';
    if (s.err && (!s.at || s.errAt > s.at)) return '<span class="err">Lỗi: ' + esc(s.err) + '</span>';
    if (s.at) return '<span class="ok">✓ Đã đồng bộ lúc ' + new Date(s.at).toLocaleTimeString('vi-VN') + '</span> · ' + S.topics.length + ' chủ đề';
    return '<span class="mut">Chưa đồng bộ lần nào.</span>';
  }

  // ---------- số liệu kênh ----------
  const failed = {};
  const pending = new Set();
  let statT = 0;
  function chInfo(id) { return YT.cacheGet('c.' + id) || null; }
  function chRec(id) { return YT.cacheGet('r.' + id) || null; }
  // Lấy số cho các kênh còn thiếu (hoặc tất cả khi force). Gộp lại thành lô để tiết kiệm quota.
  async function ensureStats(ids, force) {
    if (!YT.hasKey()) return;
    ids = [...new Set(ids)].filter((id) => isCid(id) && (force || ((!chInfo(id) || !chRec(id)) && !(failed[id] > Date.now() - 10 * 60000))) && !pending.has(id));
    if (!ids.length) return;
    ids.forEach((id) => pending.add(id));
    try {
      const cm = await YT.channels(ids, force);
      ids.forEach((id) => { if (!cm[id]) failed[id] = Date.now(); });
      const q = ids.filter((id) => cm[id]);
      let i = 0;
      const worker = async () => { while (i < q.length) { const id = q[i++]; try { await YT.recent(cm[id], force); } catch (e) { failed[id] = Date.now(); if (/quota|key/i.test(e.message)) { toast(e.message, 5000); i = q.length; } } scheduleStatRender(); } };
      await Promise.all([worker(), worker(), worker(), worker()]);
    } catch (e) { ids.forEach((id) => { failed[id] = Date.now(); }); toast(e.message, 5000); }
    finally { ids.forEach((id) => pending.delete(id)); scheduleStatRender(); }
  }
  function scheduleStatRender() { clearTimeout(statT); statT = setTimeout(rerenderSoft, 250); }

  const SORTS = { views30: 'View video 30 ngày', subs: 'Người đăng ký', views: 'Tổng view', avg10: 'TB view 10 video', up30: 'Số video 30 ngày', last: 'Mới đăng gần nhất' };
  function metric(id, key, extra) {
    const c = chInfo(id) || {}, r = chRec(id) || {};
    if (key === 'last') return r.lastPub ? new Date(r.lastPub).getTime() : null;
    if (key === 'n' || key === 'sumv') return extra ? extra[key] : null;
    return key in r ? r[key] : c[key] != null ? c[key] : null;
  }
  function valHtml(id, key, extra) {
    const v = metric(id, key, extra);
    if (key === 'last') return v ? '<b>' + ago(v) + '</b><span>trước</span>' : '<b>–</b>';
    const unit = { views30: 'view 30 ngày', subs: 'sub', views: 'tổng view', avg10: 'TB/video', up30: 'video 30 ngày', n: 'video liên quan', sumv: 'view liên quan' }[key];
    return '<b>' + (key === 'n' || key === 'up30' ? (v == null ? '–' : v) : fmt(v)) + '</b><span>' + unit + '</span>';
  }
  function chRow(id, i, key, o) {
    o = o || {};
    const c = chInfo(id) || {}, r = chRec(id) || {};
    const name = c.title || o.title || id;
    const seen = S.seen.map[id];
    const sub = [c.subs != null ? fmt(c.subs) + ' sub' : '', c.videos != null ? grp(c.videos) + ' video' : '', r.lastPub ? 'đăng ' + ago(r.lastPub) + ' trước' : ''].filter(Boolean).join(' · ') || (YT.hasKey() ? 'đang lấy số…' : 'cần API key để xem số');
    return `<div class="row ch${seen ? ' seen' : ''}${S.seen.last === id ? ' last' : ''}${o.star ? ' star' : ''}${o.starEnd ? ' starend' : ''}" data-cid="${esc(id)}"><span class="rk${i < 3 ? ' t' : ''}">${i + 1}</span>${c.av ? `<img class="av" src="${esc(c.av)}" loading="lazy" alt="">` : '<span class="av"></span>'}<div class="tx"><div class="nm">${esc(name)}${o.seed ? '<span class="tag-seed">GỐC</span>' : ''}${o.own ? '<span class="tag-seed own">THEO DÕI</span>' : ''}</div><div class="sub">${esc(sub)}</div></div><div class="val">${valHtml(id, key, o)}</div>${o.rm ? `<button class="sbtn${o.star ? ' on' : ''}" data-act="star" data-tid="${esc(o.rm)}" data-id="${esc(id)}" aria-label="${o.star ? 'Bỏ sao' : 'Gắn sao'}">${o.star ? '★' : '☆'}</button>` : ''}${o.rm ? `<button class="xbtn" data-act="rm" data-tid="${esc(o.rm)}" data-id="${esc(id)}" aria-label="Bỏ khỏi chủ đề">×</button>` : ''}${o.add ? `<button class="xbtn add" data-act="addt" data-tid="${esc(o.add)}" data-id="${esc(id)}" aria-label="Thêm vào chủ đề">＋</button>` : ''}</div>`;
  }
  function vRow(v, i, showCh) {
    const pd = perDay(v);
    return `<div class="row vd" data-vid="${esc(v.id)}"><span class="rk${i < 3 ? ' t' : ''}">${i + 1}</span><div class="vt-w"><img class="vt" src="${esc(v.thumb || 'https://i.ytimg.com/vi/' + v.id + '/mqdefault.jpg')}" loading="lazy" alt="">${v.dur ? '<em>' + dur(v.dur) + '</em>' : ''}</div><div class="tx"><div class="nm">${esc(v.title)}</div><div class="sub">${showCh !== false ? esc(v.ch) + ' · ' : ''}${v.live ? '🔴 trực tiếp' : esc(ago(v.pub)) + ' trước'}</div><div class="sub"><b class="gold">${fmt(v.views)}</b> view${pd != null ? ' · ' + fmt(pd) + '/ngày' : ''}</div></div></div>`;
  }
  const sortIds = (ids, key, extra) => ids.slice().sort((a, b) => { const x = metric(a, key, extra && extra[a]), y = metric(b, key, extra && extra[b]); return (y == null ? -1 : y) - (x == null ? -1 : x); });

  // ---------- đánh dấu kênh đã xem ----------
  function markSeen(id) {
    if (!isCid(id)) return;
    S.seen.map[id] = Date.now(); S.seen.last = id;
    const ks = Object.keys(S.seen.map);
    if (ks.length > 4000) ks.sort((a, b) => S.seen.map[a] - S.seen.map[b]).slice(0, ks.length - 4000).forEach((k) => delete S.seen.map[k]);
    saveSeen();
    $$('#view [data-cid]').forEach((el) => { const c = el.dataset.cid; el.classList.toggle('seen', !!S.seen.map[c]); el.classList.toggle('last', c === id); });
    jumpBtn();
  }

  // ---------- chuyển tab ----------
  let scrollPos = {};
  function go(tab) {
    scrollPos[S.prefs.tab] = window.scrollY;
    S.prefs.tab = tab; savePrefs();
    $$('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
    render();
    window.scrollTo(0, scrollPos[tab] || 0);
  }
  function render() { ({ follow: renderFollow, scan: renderScan, trend: renderTrend, set: renderSet }[S.prefs.tab] || renderFollow)(); jumpBtn(); }
  // Vẽ lại mà giữ chỗ cuộn (dùng khi số liệu về hoặc đồng bộ xong).
  function rerenderSoft() {
    if (document.activeElement && document.activeElement.matches('input, textarea, select') && $('#view').contains(document.activeElement)) { scheduleStatRender(); return; }
    const y = window.scrollY, cols = $('.cols'), x = cols ? cols.scrollLeft : 0;
    const lists = $$('.col .rows').map((el) => el.scrollTop);
    render();
    window.scrollTo(0, y);
    const c2 = $('.cols'); if (c2) c2.scrollLeft = x;
    $$('.col .rows').forEach((el, i) => { el.scrollTop = lists[i] || 0; });
  }

  // ---------- tab Theo dõi ----------
  function renderFollow() {
    const v = $('#view');
    if (!S.topics.length) {
      v.innerHTML = `<div class="bar"><h2 class="h1 grow">Kênh theo dõi</h2><button class="btn pri" data-act="addtopic">＋ Chủ đề</button></div>
        <div class="empty">Chưa có chủ đề nào.<br><br>${S.sync.token ? 'Đang chờ đồng bộ từ máy tính…' : 'Bấm <b>＋ Chủ đề</b> để tạo, hoặc quét mã QR ở trang ☁ Đồng bộ của tiện ích trên máy tính để lấy các chủ đề.'}</div>`;
      return;
    }
    const key = S.prefs.sort;
    const all = S.topics.flatMap((t) => t.ids);
    v.innerHTML = `<div class="bar"><select class="sel" data-pref="sort">${Object.entries(SORTS).map(([k, l]) => `<option value="${k}"${k === key ? ' selected' : ''}>Xếp: ${l}</option>`).join('')}</select><span class="grow"></span><button class="btn" data-act="refresh" title="Lấy lại số mới nhất">↻</button><button class="btn pri" data-act="addtopic">＋ Chủ đề</button></div>
      <div class="chips">${S.topics.map((t, i) => `<button class="chip" data-act="chip" data-i="${i}">${esc(t.name || 'Chủ đề')}<i>${t.ids.length}</i></button>`).join('')}</div>
      <div class="cols">${S.topics.map((t) => {
        const st = new Set(t.star || []), sorted = sortIds(t.ids, key);
        const ids = sorted.filter((x) => st.has(x)).concat(sorted.filter((x) => !st.has(x))); // kênh gắn sao đứng đầu
        const nst = ids.filter((x) => st.has(x)).length;
        return `<div class="col" data-tid="${esc(t.id)}"><div class="colh"><div class="cn">${esc(t.name || 'Chủ đề')}</div><span class="cc">${t.ids.length} kênh</span><button class="ib scanb" data-act="tscan" data-tid="${esc(t.id)}" aria-label="Quét chủ đề"${t.ids.length ? '' : ' disabled'}>🔎 Quét</button><button class="ib" data-act="tmenu" data-tid="${esc(t.id)}" aria-label="Tùy chọn chủ đề">⋯</button></div>
          <div class="rows">${ids.map((id, i) => chRow(id, i, key, { rm: t.id, star: st.has(id), starEnd: i === nst - 1 && nst < ids.length })).join('') || '<div class="empty small">Chưa có kênh. Dán link kênh, @handle hoặc tên kênh vào ô dưới.</div>'}</div>
          <form class="addf" data-tid="${esc(t.id)}"><input class="inp" placeholder="Link kênh, @handle, tên kênh…" enterkeyhint="done"><button class="btn">Thêm</button></form></div>`;
      }).join('')}</div>
      ${YT.hasKey() ? '' : '<div class="card small mut">Chưa có YouTube API key nên chưa có số liệu. Vào <b>Cài đặt</b> để nhập key.</div>'}`;
    const cols = $('.cols', v);
    const chipOn = () => { const w = cols.firstElementChild ? cols.firstElementChild.offsetWidth + 12 : 1; const i = Math.round(cols.scrollLeft / w); $$('.chip', v).forEach((c, j) => c.classList.toggle('on', j === i)); };
    cols.addEventListener('scroll', () => { clearTimeout(chipOn.h); chipOn.h = setTimeout(chipOn, 80); }, { passive: true });
    // mỗi chủ đề chỉ cao bằng 5 kênh, nhiều hơn thì cuộn trong cột
    $$('.col .rows', v).forEach((el) => { const rs = el.querySelectorAll(':scope > .row'); const h = rs.length > 5 ? rs[5].offsetTop - rs[0].offsetTop : 0; el.style.maxHeight = h > 0 ? h + 'px' : ''; el.classList.toggle('more', h > 0); });
    chipOn();
    ensureStats(all);
  }
  function jumpBtn() {
    let b = $('#jump');
    const last = S.seen.last, show = S.prefs.tab === 'follow' && last && S.topics.some((t) => t.ids.includes(last)) && !$('#sheet').classList.contains('on');
    if (!show) { if (b) b.remove(); return; }
    if (!b) { b = document.createElement('button'); b.id = 'jump'; b.className = 'jump'; b.textContent = '↧ Kênh vừa xem'; b.onclick = jumpToLast; document.body.appendChild(b); }
  }
  function jumpToLast() {
    const el = $('#view .row[data-cid="' + S.seen.last + '"]'); if (!el) return;
    const col = el.closest('.col'), cols = $('.cols');
    if (col && cols) cols.scrollTo({ left: col.offsetLeft - 14, behavior: 'smooth' });
    setTimeout(() => { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash'); }, 250);
  }
  async function addChannel(tid, input) {
    const t = S.topics.find((x) => x.id === tid); if (!t || !input.trim()) return;
    if (!YT.hasKey() && !/UC[\w-]{22}/.test(input)) { toast('Cần YouTube API key để tìm kênh theo link hoặc tên. Có thể dán mã kênh UC… trực tiếp.', 4500); return; }
    try {
      const id = await YT.resolveChannel(input);
      if (t.ids.includes(id)) { toast('Kênh đã có trong chủ đề này'); return; }
      t.ids.push(id); saveTopics(); rerenderSoft(); ensureStats([id]);
      const c = (await YT.channels([id]).catch(() => ({})))[id];
      toast('Đã thêm ' + (c ? c.title : id) + ' vào ' + t.name);
    } catch (e) { toast(e.message, 4500); }
  }
  function addTo(tid, cid) {
    const t = S.topics.find((x) => x.id === tid); if (!t) return;
    if (!t.ids.includes(cid)) { t.ids.push(cid); saveTopics(); toast('Đã thêm vào ' + t.name); }
    else toast('Đã có trong ' + t.name);
  }
  function removeFrom(tid, cid) {
    const t = S.topics.find((x) => x.id === tid); if (!t) return;
    t.ids = t.ids.filter((x) => x !== cid); if (t.star) { t.star = t.star.filter((x) => x !== cid); if (!t.star.length) delete t.star; } saveTopics(); rerenderSoft();
  }
  function toggleStar(tid, cid) {
    const t = S.topics.find((x) => x.id === tid); if (!t) return;
    const s = (t.star || []).filter((x) => t.ids.includes(x)); const k = s.indexOf(cid);
    if (k >= 0) s.splice(k, 1); else s.push(cid);
    if (s.length) t.star = s; else delete t.star;
    saveTopics(); rerenderSoft(); toast(k >= 0 ? 'Đã bỏ sao' : '★ Đã gắn sao, kênh lên đầu chủ đề');
  }
  function topicMenu(tid) {
    const i = S.topics.findIndex((t) => t.id === tid); if (i < 0) return;
    const t = S.topics[i];
    menu(t.name, [
      ['🔎 Quét chủ đề (kênh + video 30 ngày)', () => { go('scan'); runTopicScan(t.id); }, !t.ids.length],
      ['✎ Đổi tên', () => { const n = prompt('Tên chủ đề', t.name); if (n && n.trim()) { t.name = n.trim(); saveTopics(); rerenderSoft(); } }],
      ['‹ Chuyển sang trái', () => { [S.topics[i - 1], S.topics[i]] = [S.topics[i], S.topics[i - 1]]; saveTopics(); rerenderSoft(); }, i === 0],
      ['Chuyển sang phải ›', () => { [S.topics[i + 1], S.topics[i]] = [S.topics[i], S.topics[i + 1]]; saveTopics(); rerenderSoft(); }, i === S.topics.length - 1],
      ['🗑 Xóa chủ đề', () => { if (confirm('Xóa chủ đề "' + t.name + '" (' + t.ids.length + ' kênh)? Máy tính cũng sẽ mất chủ đề này khi đồng bộ.')) { S.topics.splice(i, 1); saveTopics(); rerenderSoft(); } }, false, 'danger'],
    ]);
  }
  function menu(title, items) {
    const m = $('#menu');
    m.innerHTML = (title ? `<div class="mt">${esc(title)}</div>` : '') + items.map((x, i) => `<button data-mi="${i}"${x[2] ? ' disabled' : ''} class="${x[3] || ''}">${esc(x[0])}</button>`).join('') + '<button data-mi="-1" class="mut">Hủy</button>';
    m.classList.add('on'); $('#backdrop').classList.add('on');
    m.onclick = (e) => { const b = e.target.closest('[data-mi]'); if (!b) return; closeMenu(); const it = items[+b.dataset.mi]; if (it) setTimeout(it[1], 30); };
  }
  function closeMenu() { $('#menu').classList.remove('on'); if (!$('#sheet').classList.contains('on')) $('#backdrop').classList.remove('on'); }

  // ---------- tab Quét ----------
  const REGIONS = [['', 'Tự đoán theo tiêu đề'], ['VN', 'Việt Nam'], ['JP', 'Nhật'], ['US', 'Mỹ'], ['KR', 'Hàn'], ['UA', 'Ukraina'], ['TW', 'Đài Loan'], ['TH', 'Thái Lan'], ['ID', 'Indonesia'], ['IN', 'Ấn Độ'], ['GB', 'Anh'], ['DE', 'Đức'], ['FR', 'Pháp'], ['BR', 'Brazil'], ['RU', 'Nga'], ['ES', 'Tây Ban Nha']];
  let SC = ls('br.lastScan', null), scanRun = 0;
  if (SC) SC.busy = false;
  function glOf(s) {
    s = String(s || '');
    if (/[぀-ヿ]/.test(s)) return 'JP';
    if (/[가-힯]/.test(s)) return 'KR';
    if (/[ăâđêôơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]/i.test(s)) return 'VN';
    if (/[Ѐ-ӿ]/.test(s)) return 'UA';
    if (/[฀-๿]/.test(s)) return 'TH';
    if (/[一-鿿]/.test(s)) return 'TW';
    return 'US';
  }
  const cleanTitle = (t) => String(t || '').replace(/#[^\s#]+/g, ' ').replace(/[\u{1F000}-\u{1FFFF}☀-➿]/gu, ' ').replace(/\s+/g, ' ').trim();
  const STOP = new Set(['the', 'and', 'for', 'with', 'from', 'this', 'that', 'you', 'are', 'was', 'how', 'why', 'what', 'new', 'video', 'official', 'shorts', 'live', 'full', 'news', 'của', 'và', 'những', 'các', 'trong', 'với', 'cho', 'này', 'một', 'không']);
  function toks(s) {
    const out = new Set(); s = cleanTitle(s).toLowerCase();
    (s.match(/[\p{L}\p{N}]+/gu) || []).forEach((w) => {
      if (/[぀-ヿ一-鿿가-힯]/.test(w)) { for (let i = 0; i < w.length - 1; i++) out.add(w.slice(i, i + 2)); }
      else if (w.length >= 3 && !STOP.has(w)) out.add(w);
    });
    return out;
  }
  function relScore(vocab, title) { let n = 0; for (const t of toks(title)) if (vocab.has(t)) n += /^[\p{Script=Latin}\p{N}]+$/u.test(t) ? 1 : 0.5; return n; }
  function queriesFrom(titles, tags) {
    const qs = [];
    titles.slice(0, 3).forEach((t, i) => {
      const c = cleanTitle(t); if (!c) return;
      const segs = c.split(/[|｜【】\[\]「」『』()（）!！?？:：。,，–—→⇒・\/／〜~]+/).map((s) => s.trim()).filter((s) => s.length >= 4).sort((a, b) => b.length - a.length);
      if (i === 0) qs.push(c.slice(0, 80));
      segs.filter((g) => toks(g).size >= 2).slice(0, i === 0 ? 2 : 1).forEach((g) => { if (g !== c) qs.push(g.split(' ').slice(0, 8).join(' ').slice(0, 60)); });
    });
    if (tags && tags.length) qs.push(tags.slice(0, 3).join(' '));
    return [...new Set(qs.filter(Boolean))];
  }
  function parseInput(s) {
    s = String(s || '').trim();
    let m = s.match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|live\/|embed\/)|youtu\.be\/|nicheradar\.cloud\/video\/)([\w-]{11})/);
    if (m) return { type: 'video', id: m[1] };
    if (/UC[\w-]{22}/.test(s) || /youtube\.com\/(@|c\/|user\/|channel\/)/i.test(s) || /^@[\w.\-]{2,}$/.test(s)) return { type: 'channel', input: s };
    return { type: 'kw', q: s };
  }
  function linkFromShare(text) { const m = String(text || '').match(/https?:\/\/\S+/); return m ? m[0] : String(text || '').trim(); }

  async function runScan(input) {
    input = String(input || '').trim(); if (!input) return;
    if (!YT.hasKey()) { toast('Cần YouTube API key để quét. Vào Cài đặt để nhập.', 4000); return; }
    const run = ++scanRun; S.prefs.scanView = 'rel'; savePrefs();
    const p = parseInput(input);
    SC = { input, busy: true, status: 'Đang đọc ' + (p.type === 'video' ? 'video' : p.type === 'channel' ? 'kênh' : 'từ khóa') + '…', seed: null, qs: [], chans: [], vids: [], meta: {}, err: '', at: Date.now() };
    if (S.prefs.tab === 'scan') renderScan();
    const alive = () => run === scanRun;
    try {
      let titles = [], tags = [], seedCid = '', seedVid = '';
      if (p.type === 'video') {
        const v = (await YT.videos([p.id]))[p.id];
        if (!v) throw new Error('Không tìm thấy video này (có thể đã bị ẩn hoặc xóa).');
        titles = [v.title]; tags = v.tags; seedCid = v.cid; seedVid = v.id;
        SC.seed = { kind: 'video', id: v.id, title: v.title, sub: v.ch + ' · ' + fmt(v.views) + ' view', img: v.thumb };
      } else if (p.type === 'channel') {
        const id = await YT.resolveChannel(p.input);
        const ch = (await YT.channels([id]))[id];
        if (!ch) throw new Error('Không tìm thấy kênh này.');
        const rec = await YT.recent(ch);
        const vm = await YT.videos(rec.list);
        const top = rec.list.map((x) => vm[x]).filter((x) => x && !x.live).sort((a, b) => (b.views || 0) - (a.views || 0)).slice(0, 5);
        titles = top.map((x) => x.title);
        const freq = {}; top.forEach((x) => (x.tags || []).forEach((t) => { freq[t] = (freq[t] || 0) + 1; }));
        tags = Object.keys(freq).sort((a, b) => freq[b] - freq[a]).slice(0, 5);
        if (!titles.length) titles = [ch.title];
        seedCid = id;
        SC.seed = { kind: 'channel', id, title: ch.title, sub: fmt(ch.subs) + ' sub · ' + grp(ch.videos) + ' video', img: ch.av };
      } else {
        titles = [p.q];
        SC.seed = { kind: 'kw', title: p.q, sub: 'Từ khóa' };
      }
      if (!alive()) return;
      const region = S.prefs.region || glOf(titles.join(' '));
      const qs = queriesFrom(titles, tags).slice(0, p.type === 'kw' ? 1 : 3);
      SC.qs = qs; SC.region = region; SC.status = 'Đang tìm trên YouTube (' + qs.length + ' cụm từ)…'; if (S.prefs.tab === 'scan') renderScan();
      const vocab = toks(titles.join(' ') + ' ' + tags.join(' '));
      const relNeed = Math.min(2, Math.max(1, vocab.size / 8));
      const errs = [];
      const results = await Promise.all(qs.map((q) => YT.search(q, region).catch((e) => { errs.push(e); return []; })));
      if (!alive()) return;
      if (errs.length === qs.length && errs.length) throw errs[0];
      const vm = await YT.videos(results.flat());
      if (!alive()) return;
      const vids = [], have = new Set([seedVid]);
      results.forEach((ids, qi) => ids.forEach((id, ri) => {
        const v = vm[id]; if (!v || have.has(id)) return;
        const rel = relScore(vocab, v.title + ' ' + (v.tags || []).join(' '));
        if (!(qi === 0 && ri < 10) && rel < relNeed) return;
        have.add(id); vids.push(id);
      }));
      const meta = {};
      vids.forEach((id) => { const v = vm[id]; if (!v.cid) return; const m = meta[v.cid] || (meta[v.cid] = { n: 0, sumv: 0, title: v.ch }); m.n++; m.sumv += v.views || 0; });
      if (seedCid) { meta[seedCid] = Object.assign(meta[seedCid] || { n: 0, sumv: 0 }, { seed: true }); }
      SC.vids = vids.map((id) => vm[id]);
      SC.meta = meta; SC.chans = Object.keys(meta);
      SC.status = 'Đang lấy số kênh…'; if (S.prefs.tab === 'scan') renderScan();
      await YT.channels(SC.chans);
      if (!alive()) return;
      SC.busy = false; SC.status = '';
      saveScan(); if (S.prefs.tab === 'scan') rerenderSoft();
      // Đo sức mạnh (view video 30 ngày…) cho 20 kênh có nhiều view liên quan nhất, và kênh gốc.
      const top = SC.chans.slice().sort((a, b) => (meta[b].seed ? 1e15 : meta[b].sumv) - (meta[a].seed ? 1e15 : meta[a].sumv)).slice(0, 20);
      await ensureStats(top);
      if (alive()) saveScan();
    } catch (e) {
      if (!alive()) return;
      SC.busy = false; SC.err = e.message || String(e); SC.status = '';
      if (S.prefs.tab === 'scan') renderScan();
    }
  }
  // ---------- quét cả chủ đề ----------
  // Truy vấn = cặp từ hay gặp nhất trong tiêu đề video của mọi kênh trong chủ đề (bỏ phần 【…】 câu view).
  // Dùng nguyên tiêu đề thì YouTube chỉ trả lại đúng video đó.
  const HYPE = /【[^】]*】|\[[^\]]*\]/g;
  function terms(t) {
    const s = cleanTitle(String(t || '').replace(HYPE, ' ')).toLowerCase(); const out = new Set();
    (s.match(/[\p{Script=Katakana}ー]{2,}|\p{Script=Han}{2,}|[\p{Script=Latin}\p{N}]{3,}|\p{Script=Hangul}{2,}|\p{Script=Cyrillic}{3,}/gu) || []).forEach((w) => { if (!STOP.has(w) && !/^\d+$/.test(w)) out.add(w); });
    return out;
  }
  function topicQueries(titles) {
    const df = new Map();
    titles.forEach((t) => terms(t).forEach((w) => df.set(w, (df.get(w) || 0) + 1)));
    const T = [...df.entries()].filter((x) => x[1] >= 2).sort((a, b) => b[1] - a[1] || b[0].length - a[0].length).map((x) => x[0]);
    if (T.length < 2) return queriesFrom(titles, []);
    return [...new Set([[0, 1], [0, 2], [1, 2], [0, 3]].filter(([a, b]) => T[a] && T[b]).map(([a, b]) => T[a] + ' ' + T[b]))];
  }
  const in30 = (v) => v && v.pub && Date.now() - new Date(v.pub) < 30 * DAY;
  async function runTopicScan(tid) {
    const t = S.topics.find((x) => x.id === tid); if (!t) return;
    if (!t.ids.length) { toast('Chủ đề chưa có kênh'); return; }
    if (!YT.hasKey()) { toast('Cần YouTube API key để quét. Vào Cài đặt để nhập.', 4000); return; }
    const run = ++scanRun; const alive = () => run === scanRun;
    S.prefs.scanSort = 'views30'; S.prefs.vSort = 'views'; S.prefs.scanView = 'rel'; savePrefs();
    SC = { input: '', topic: { id: t.id, name: t.name }, busy: true, status: 'Đang đọc video của ' + t.ids.length + ' kênh trong chủ đề…', seed: { kind: 'topic', title: 'Chủ đề ' + t.name, sub: t.ids.length + ' kênh đang theo dõi · kênh xếp theo view 30 ngày, video đăng trong 30 ngày' }, qs: [], chans: [], vids: [], meta: {}, err: '', at: Date.now() };
    if (S.prefs.tab === 'scan') renderScan();
    try {
      const ids = t.ids.filter(isCid).slice(0, 30);
      const cm = await YT.channels(ids);
      const recs = {}; let i = 0, qerr = null;
      const worker = async () => { while (i < ids.length && !qerr) { const id = ids[i++]; if (!cm[id]) continue; try { recs[id] = await YT.recent(cm[id]); } catch (e) { if (/quota|key/i.test(e.message)) qerr = e; } } };
      await Promise.all([worker(), worker(), worker(), worker()]);
      if (qerr) throw qerr;
      if (!alive()) return;
      const allIds = Object.values(recs).flatMap((r) => r.list);
      const vm0 = await YT.videos(allIds);
      const ownV = allIds.map((id) => vm0[id]).filter((v) => v && !v.live);
      if (!ownV.length) throw new Error('Chưa đọc được video nào của các kênh trong chủ đề.');
      const titles = ownV.map((v) => v.title);
      const region = S.prefs.region || glOf(titles.join(' '));
      const qs = topicQueries(titles).slice(0, 3);
      SC.qs = qs; SC.region = region; SC.status = 'Đang tìm video 30 ngày trên YouTube (' + qs.length + ' cụm từ)…'; if (S.prefs.tab === 'scan') renderScan();
      const after = new Date(Math.floor(Date.now() / DAY) * DAY - 30 * DAY).toISOString(); // làm tròn theo ngày để dùng lại kết quả đã lưu
      const reqs = qs.map((q) => ({ q, extra: { publishedAfter: after }, free: 10 })).concat(qs.slice(0, 1).map((q) => ({ q, extra: { publishedAfter: after, order: 'viewCount' }, free: 0 })));
      const errs = [];
      const results = await Promise.all(reqs.map((x) => YT.search(x.q, region, x.extra).catch((e) => { errs.push(e); return []; })));
      if (!alive()) return;
      if (errs.length && errs.length === reqs.length) throw errs[0];
      const vm = await YT.videos(results.flat());
      if (!alive()) return;
      const vocab = new Set(); titles.forEach((x) => toks(x).forEach((w) => vocab.add(w)));
      const relNeed = Math.min(2, Math.max(1, vocab.size / 8));
      const have = new Set(), vids = [];
      ownV.filter(in30).forEach((v) => { have.add(v.id); vids.push(v); });
      results.forEach((list, qi) => list.forEach((id, ri) => {
        const v = vm[id]; if (!v || v.live || have.has(id) || !in30(v)) return;
        if (ri >= reqs[qi].free && relScore(vocab, v.title + ' ' + (v.tags || []).join(' ')) < relNeed) return;
        have.add(id); vids.push(v);
      }));
      const meta = {};
      vids.forEach((v) => { if (!v.cid) return; const m = meta[v.cid] || (meta[v.cid] = { n: 0, sumv: 0, title: v.ch }); m.n++; m.sumv += v.views || 0; });
      ids.forEach((id) => { meta[id] = Object.assign(meta[id] || { n: 0, sumv: 0, title: (cm[id] || {}).title }, { own: true }); });
      Object.keys(meta).forEach((id) => { if (!meta[id].own) meta[id].add = t.id; });
      SC.vids = vids; SC.meta = meta; SC.chans = Object.keys(meta);
      SC.status = 'Đang lấy số kênh…'; if (S.prefs.tab === 'scan') renderScan();
      await YT.channels(SC.chans);
      if (!alive()) return;
      SC.busy = false; SC.status = '';
      saveScan(); if (S.prefs.tab === 'scan') rerenderSoft();
      // view video 30 ngày cho 20 kênh mới có nhiều view liên quan nhất (kênh trong chủ đề đã có số)
      await ensureStats(SC.chans.filter((id) => !meta[id].own).sort((a, b) => meta[b].sumv - meta[a].sumv).slice(0, 20));
      if (alive()) saveScan();
    } catch (e) {
      if (!alive()) return;
      SC.busy = false; SC.err = e.message || String(e); SC.status = '';
      if (S.prefs.tab === 'scan') renderScan();
    }
  }
  function saveScan() { try { put('br.lastScan', SC); } catch (e) {} }

  // ---------- quét trùng lặp: tìm bản chép / reup của một video (mobile/dup-core.js) ----------
  let DS = ls('br.lastDup', null), dupRun = 0;
  if (DS) DS.busy = false;
  function saveDup() { try { put('br.lastDup', DS); } catch (e) {} }
  async function runDup(input) {
    input = String(input || '').trim(); if (!input) return;
    if (!YT.hasKey()) { toast('Cần YouTube API key để quét. Vào Cài đặt để nhập.', 4000); return; }
    const p = parseInput(input);
    const id = p.type === 'video' ? p.id : (/^[\w-]{11}$/.test(input) ? input : null);
    S.prefs.scanView = 'dup'; savePrefs();
    const run = ++dupRun; const alive = () => run === dupRun;
    if (!id) { DS = { input, busy: false, err: 'Ô trùng lặp cần link một video YouTube (youtube.com/watch?v=…, youtu.be/…, /shorts/…).', qs: [], list: [] }; if (S.prefs.tab === 'scan') renderScan(); return; }
    DS = { input, busy: true, status: 'Đang đọc video…', seed: null, qs: [], list: [], err: '', at: Date.now() };
    if (S.prefs.tab === 'scan') renderScan();
    try {
      const sv = (await YT.videos([id]))[id];
      if (!sv) throw new Error('Không tìm thấy video này (có thể đã bị ẩn hoặc xóa).');
      const seed = { id, title: sv.title, dur: sv.dur, pub: sv.pub, views: sv.views, cid: sv.cid, ch: sv.ch };
      const region = S.prefs.region || glOf(sv.title);
      const qs = DUP.queries(sv.title).slice(0, 2); // 100 quota mỗi lượt tìm
      Object.assign(DS, { seed, qs, region, status: 'Đang tìm trên YouTube (' + qs.length + ' lượt tìm)…' });
      if (S.prefs.tab === 'scan') renderScan();
      const errs = [];
      const res = await Promise.all(qs.map((q) => YT.search(q, region).catch((e) => { errs.push(e); return []; })));
      if (errs.length && errs.length === qs.length) throw errs[0];
      const vm = await YT.videos(res.flat());
      if (!alive()) return;
      const list = Object.values(vm).filter((v) => v.id !== id && !v.live);
      list.forEach((v) => { v.pre = DUP.score(seed, v).score; });
      const top = list.slice().sort((a, b) => b.pre - a.pre).slice(0, 40);
      DS.status = 'Đang so thumbnail của ' + top.length + ' video…'; if (S.prefs.tab === 'scan') renderScan();
      const H = await DUP.thumbHashes([id].concat(top.map((v) => v.id)), 6);
      if (!alive()) return;
      const sh = Object.assign({}, seed, { hash: H[id] || null });
      DS.list = list.map((v) => ({ id: v.id, title: v.title, ch: v.ch, cid: v.cid, views: v.views, pub: v.pub, dur: v.dur, short: v.short, m: DUP.score(sh, Object.assign({}, v, { hash: H[v.id] || null })) }))
        .filter((x) => x.m.level > 0).sort((a, b) => b.m.score - a.m.score || (b.views || 0) - (a.views || 0)).slice(0, 60);
      DS.n = list.length; DS.nh = Object.keys(H).length; DS.busy = false; DS.status = '';
      saveDup(); if (S.prefs.tab === 'scan') renderScan();
    } catch (e) {
      if (!alive()) return;
      DS.busy = false; DS.err = e.message || String(e); DS.status = '';
      if (S.prefs.tab === 'scan') renderScan();
    }
  }
  function dupRow(x) {
    const s = DS.seed, m = x.m;
    const span = (n) => n < 60 ? n + ' ngày' : n < 730 ? Math.round(n / 30.4) + ' tháng' : Math.round(n / 365) + ' năm';
    let when = '';
    if (x.pub && s.pub) { const d = Math.round((Date.parse(x.pub) - Date.parse(s.pub)) / DAY); if (d < -1) when = `<span class="chip warn">Đăng TRƯỚC ${span(-d)}</span>`; else if (d > 1) when = `<span class="chip">Đăng sau ${span(d)}</span>`; }
    const chips = `<span class="chip${m.title >= 85 ? ' ok' : ''}">Tiêu đề ${m.title}%</span>${m.thumb != null ? `<span class="chip${m.thumb >= 88 ? ' ok' : ''}">Ảnh ${m.thumb}%${m.flip ? ' lật' : ''}</span>` : ''}${m.dur == null ? '' : m.dur === 1 ? '<span class="chip ok">Cùng độ dài</span>' : `<span class="chip">Dài ${dur(x.dur)}</span>`}${when}`;
    return `<div class="row vd dv" data-vid="${esc(x.id)}"><div class="vt-w"><img class="vt" src="https://i.ytimg.com/vi/${esc(x.id)}/mqdefault.jpg" loading="lazy" alt="">${x.dur ? '<em>' + dur(x.dur) + '</em>' : ''}</div><div class="tx"><div class="nm">${esc(x.title)}</div><div class="sub">${esc(x.ch)}${x.cid && x.cid === s.cid ? ' <span class="tag-seed">CÙNG KÊNH</span>' : ''} · ${fmt(x.views)} view${x.pub ? ' · ' + esc(ago(x.pub)) + ' trước' : ''}</div><div class="chips">${chips}</div></div><div class="dsc l${m.level}">${Math.round(m.score * 100)}%<small>${DUP.LEVEL[m.level]}</small></div></div>`;
  }
  function dupHtml() {
    let h = ''; const s = DS.seed;
    if (s) h += `<div class="seed" data-vid="${esc(s.id)}"><img src="https://i.ytimg.com/vi/${esc(s.id)}/mqdefault.jpg" alt=""><div class="tx"><div class="sub">⧉ Quét trùng lặp cho video</div><div class="nm">${esc(s.title)}</div><div class="sub">${esc(s.ch)} · ${fmt(s.views)} view${s.dur ? ' · ' + dur(s.dur) : ''}${s.pub ? ' · ' + new Date(s.pub).toLocaleDateString('vi-VN') : ''}${DS.region ? ' · vùng ' + esc(DS.region) : ''}</div></div></div>`;
    if (DS.qs && DS.qs.length) h += `<div class="qs">${DS.qs.map((q) => '<span>' + esc(q) + '</span>').join('')}</div>`;
    if (DS.err) h += `<div class="card err">${esc(DS.err)}</div>`;
    if (DS.busy) h += `<div class="load">${esc(DS.status)}</div>`;
    if (!DS.busy && !DS.err && s) {
      h += `<div class="small mut" style="padding:0 14px 6px">So ${DS.n || 0} video${DS.nh > 1 ? ', so ảnh thumbnail ' + (DS.nh - 1) + ' video' : ''} · điểm = tiêu đề + thumbnail + độ dài</div>`;
      const groups = [[3, 'Rất giống: khả năng cao là bản chép / reup'], [2, 'Giống: nên mở ra xem'], [1, 'Có thể: chỉ giống một phần']];
      const body = groups.map(([lv, name]) => { const g = DS.list.filter((x) => x.m.level === lv); return g.length ? `<div class="sec dsec l${lv}">${name} · ${g.length}</div><div class="list">${g.map(dupRow).join('')}</div>` : ''; }).join('');
      h += body || '<div class="empty">Không thấy video nào trùng. Có thể video này chưa bị chép, hoặc bản chép đã đổi tiêu đề sang ngôn ngữ khác (đổi Vùng rồi quét lại).</div>';
    }
    return h;
  }

  function renderScan() {
    const v = $('#view');
    const reg = S.prefs.region;
    let html = `<div class="scanbox"><input class="inp" id="scanq" placeholder="Dán link video, link kênh, @handle hoặc từ khóa" value="${esc(SC ? SC.input : '')}" enterkeyhint="search" autocomplete="off"><button class="btn" data-act="paste" title="Dán">📋</button><button class="btn pri" data-act="scan">Quét</button></div>
      <div class="bar" style="padding-top:4px"><select class="sel" data-pref="region">${REGIONS.map(([k, l]) => `<option value="${k}"${k === reg ? ' selected' : ''}>Vùng: ${l}</option>`).join('')}</select><span class="small mut">Mỗi lần quét tốn khoảng 300–400 quota, quét chủ đề khoảng 450, quét trùng khoảng 200. Đã dùng hôm nay: ${grp(YT.quota())}/10.000</span></div>
      <div class="scanbox dupbox"><input class="inp" id="dupq" placeholder="⧉ Trùng lặp: dán link video để tìm bản chép / reup" value="${esc(DS ? DS.input : '')}" enterkeyhint="search" autocomplete="off"><button class="btn" data-act="dpaste" title="Dán">📋</button><button class="btn pri dupb" data-act="dup">Quét trùng</button></div>`;
    if (SC && DS) html += `<div class="bar"><div class="seg"><button data-act="sview" data-v="rel" class="${S.prefs.scanView !== 'dup' ? 'on' : ''}">🔎 Liên quan</button><button data-act="sview" data-v="dup" class="${S.prefs.scanView === 'dup' ? 'on' : ''}">⧉ Trùng lặp</button></div></div>`;
    if (DS && (S.prefs.scanView === 'dup' || !SC)) { v.innerHTML = html + dupHtml(); return; }
    if (!SC) {
      html += `<div class="empty">Dán link một video hoặc một kênh rồi bấm <b>Quét</b>.<br><br>Kết quả gồm các kênh liên quan, xếp từ mạnh đến yếu, và các video liên quan, xếp từ nhiều view đến ít view.<br><br>Muốn quét cả một chủ đề: ở tab Theo dõi bấm <b>🔎 Quét</b> trên đầu chủ đề đó.<br><br>Ô <b>⧉ Trùng lặp</b>: dán link một video để tìm các bản chép / reup của nó, xếp theo mức giống (tiêu đề, ảnh thumbnail kể cả lật ngang, độ dài).<br><br>Trong app YouTube, bấm <b>Chia sẻ</b> → <b>Blanche Radar</b> để quét thẳng. Cần cài app vào màn hình chính trước.</div>`;
      v.innerHTML = html; return;
    }
    if (SC.seed) html += `<div class="seed"${SC.seed.kind === 'video' ? ` data-vid="${esc(SC.seed.id)}"` : SC.seed.kind === 'channel' ? ` data-cid="${esc(SC.seed.id)}"` : ''}>${SC.seed.img ? `<img src="${esc(SC.seed.img)}" class="${SC.seed.kind === 'channel' ? 'round' : ''}" alt="">` : ''}<div class="tx"><div class="nm">${esc(SC.seed.title)}</div><div class="sub">${esc(SC.seed.sub)}${SC.region ? ' · vùng ' + esc(SC.region) : ''}</div></div></div>`;
    if (SC.qs && SC.qs.length) html += `<div class="qs">${SC.qs.map((q) => '<span>' + esc(q) + '</span>').join('')}</div>`;
    if (SC.err) html += `<div class="card err">${esc(SC.err)}</div>`;
    if (SC.busy) html += `<div class="load">${esc(SC.status)}</div>`;
    if (!SC.busy && !SC.err) {
      const tab = S.prefs.scanTab;
      html += `<div class="bar"><div class="seg"><button data-act="stab" data-v="ch" class="${tab === 'ch' ? 'on' : ''}">Kênh (${SC.chans.length})</button><button data-act="stab" data-v="vd" class="${tab === 'vd' ? 'on' : ''}">${SC.topic ? 'Video 30 ngày' : 'Video'} (${SC.vids.length})</button></div><span class="grow"></span>`;
      if (tab === 'ch') {
        const CS = Object.assign({}, SORTS, { n: 'Số video liên quan', sumv: 'View video liên quan' }); delete CS.last;
        html += `<select class="sel" data-pref="scanSort">${Object.entries(CS).map(([k, l]) => `<option value="${k}"${k === S.prefs.scanSort ? ' selected' : ''}>${l}</option>`).join('')}</select></div>`;
        const key = S.prefs.scanSort;
        const ids = sortIds(SC.chans, key, SC.meta);
        const seed = ids.filter((id) => SC.meta[id].seed), rest = ids.filter((id) => !SC.meta[id].seed);
        html += `<div class="list">${[...seed, ...rest].map((id, i) => chRow(id, i, key, SC.meta[id])).join('') || '<div class="empty">Không có kênh nào.</div>'}</div>`;
      } else {
        html += `<select class="sel" data-pref="scanKind"><option value="all"${S.prefs.scanKind === 'all' ? ' selected' : ''}>Tất cả</option><option value="long"${S.prefs.scanKind === 'long' ? ' selected' : ''}>Video dài</option><option value="short"${S.prefs.scanKind === 'short' ? ' selected' : ''}>Shorts</option></select><select class="sel" data-pref="vSort"><option value="views"${S.prefs.vSort === 'views' ? ' selected' : ''}>Nhiều view</option><option value="pd"${S.prefs.vSort === 'pd' ? ' selected' : ''}>View/ngày</option><option value="new"${S.prefs.vSort === 'new' ? ' selected' : ''}>Mới nhất</option></select></div>`;
        html += `<div class="list">${sortVids(SC.vids.filter((x) => S.prefs.scanKind === 'all' || (S.prefs.scanKind === 'short') === !!x.short)).map((x, i) => vRow(x, i)).join('') || '<div class="empty">Không có video nào.</div>'}</div>`;
      }
    }
    v.innerHTML = html;
  }
  function sortVids(list) {
    const k = S.prefs.vSort;
    return list.slice().sort((a, b) => k === 'new' ? new Date(b.pub) - new Date(a.pub) : k === 'pd' ? (perDay(b) || 0) - (perDay(a) || 0) : (b.views || 0) - (a.views || 0));
  }

  // ---------- tab Thịnh hành ----------
  const CATS = [['0', 'Tất cả'], ['25', 'Tin tức & Chính trị'], ['10', 'Âm nhạc'], ['20', 'Trò chơi'], ['24', 'Giải trí'], ['22', 'Mọi người & Blog'], ['27', 'Giáo dục'], ['28', 'Khoa học & Công nghệ'], ['26', 'Hướng dẫn & Phong cách'], ['23', 'Hài'], ['17', 'Thể thao'], ['1', 'Phim & Hoạt hình'], ['2', 'Ô tô & Xe cộ'], ['15', 'Thú cưng']];
  let TR = null, trKey = '';
  async function loadTrend(force) {
    const k = S.prefs.trRegion + '.' + S.prefs.trCat;
    if (!force && TR && trKey === k) return;
    trKey = k; TR = { busy: true };
    if (S.prefs.tab === 'trend') renderTrend();
    try { const list = await YT.trending(S.prefs.trRegion, S.prefs.trCat); if (trKey !== k) return; TR = { list }; YT.channels([...new Set(list.map((v) => v.cid))]).then(scheduleStatRender, () => {}); }
    catch (e) { if (trKey !== k) return; TR = { err: e.message }; }
    if (S.prefs.tab === 'trend') rerenderSoft();
  }
  function renderTrend() {
    const v = $('#view');
    let html = `<div class="bar"><select class="sel" data-pref="trRegion">${REGIONS.slice(1).map(([k, l]) => `<option value="${k}"${k === S.prefs.trRegion ? ' selected' : ''}>${l}</option>`).join('')}</select><select class="sel" data-pref="trCat">${CATS.map(([k, l]) => `<option value="${k}"${k === S.prefs.trCat ? ' selected' : ''}>${l}</option>`).join('')}</select></div>`;
    if (!YT.hasKey()) { v.innerHTML = html + '<div class="empty">Cần YouTube API key để xem thịnh hành. Vào <b>Cài đặt</b> để nhập.</div>'; return; }
    if (!TR || trKey !== S.prefs.trRegion + '.' + S.prefs.trCat) { v.innerHTML = html + '<div class="load">Đang tải…</div>'; loadTrend(); return; }
    if (TR.busy) { v.innerHTML = html + '<div class="load">Đang tải…</div>'; return; }
    if (TR.err) { v.innerHTML = html + `<div class="card err">${esc(TR.err)}</div>`; return; }
    const tab = S.prefs.trTab;
    const meta = {}; TR.list.forEach((x) => { const m = meta[x.cid] || (meta[x.cid] = { n: 0, sumv: 0, title: x.ch }); m.n++; m.sumv += x.views || 0; });
    html += `<div class="bar" style="padding-top:0"><div class="seg"><button data-act="ttab" data-v="vd" class="${tab === 'vd' ? 'on' : ''}">Video (${TR.list.length})</button><button data-act="ttab" data-v="ch" class="${tab === 'ch' ? 'on' : ''}">Kênh (${Object.keys(meta).length})</button></div><span class="grow"></span>`;
    if (tab === 'vd') {
      html += `<select class="sel" data-pref="trSort"><option value="rank"${S.prefs.trSort === 'rank' ? ' selected' : ''}>Thứ hạng YouTube</option><option value="views"${S.prefs.trSort === 'views' ? ' selected' : ''}>Nhiều view</option><option value="pd"${S.prefs.trSort === 'pd' ? ' selected' : ''}>View/ngày</option></select><button class="btn" data-act="trefresh">↻</button></div>`;
      const list = S.prefs.trSort === 'rank' ? TR.list : TR.list.slice().sort((a, b) => S.prefs.trSort === 'pd' ? (perDay(b) || 0) - (perDay(a) || 0) : (b.views || 0) - (a.views || 0));
      html += `<div class="list">${list.map((x, i) => vRow(x, i)).join('')}</div>`;
    } else {
      html += `<button class="btn" data-act="trefresh">↻</button></div>`;
      const ids = Object.keys(meta).sort((a, b) => meta[b].sumv - meta[a].sumv);
      html += `<div class="list">${ids.map((id, i) => chRow(id, i, 'sumv', meta[id])).join('')}</div>`;
    }
    v.innerHTML = html;
  }

  // ---------- tab Cài đặt ----------
  function renderSet() {
    const v = $('#view');
    v.innerHTML = `<div class="card"><h3>YouTube API key</h3>
        <div class="field"><div class="row2"><input class="inp" id="keyin" type="password" autocomplete="off" placeholder="${S.key ? '•••••••• (đã lưu ' + esc(S.key.slice(0, 6)) + '…)' : 'AIza…'}"><button class="btn pri" data-act="savekey">Lưu</button></div>
        <div class="note">Dùng chung key với HNG YouTube Tracking cũng được. Quota hôm nay đã dùng: <b class="gold">${grp(YT.quota())}</b> / 10.000 (ước tính trên máy này).
        <ol><li>Vào <a href="https://console.cloud.google.com/apis/credentials" target="_blank" rel="noopener">Google Cloud → Credentials</a>, chọn hoặc tạo API key, bật YouTube Data API v3.</li><li>Nếu key có giới hạn HTTP referrer, thêm địa chỉ của app này: <code>${esc(location.origin)}/*</code></li></ol></div></div>
        ${S.key ? '<button class="btn" data-act="testkey">Thử key</button> <button class="btn" data-act="delkey">Xóa key</button>' : ''}</div>
      <div class="card"><h3>☁ Đồng bộ với máy tính</h3>
        <div class="field"><div class="row2"><input class="inp" id="tokin" type="text" autocomplete="off" spellcheck="false" placeholder="${S.sync.token ? 'đang dùng ' + esc(S.sync.token.slice(0, 6)) + '••••••••' : 'br_…'}"><button class="btn pri" data-act="savetok">Lưu</button></div>
        <div class="note" id="syncst">${syncStatusHtml()}</div>
        <div class="note">Cách nhanh nhất: trên máy tính mở trang <b>☁ Đồng bộ</b> của tiện ích Niche Radar Plus rồi quét mã QR bằng camera. Hoặc dán mã đồng bộ (br_…) vào ô trên. Chủ đề, kênh theo dõi và kênh đã xem sẽ dùng chung. Chưa có mã ở đâu thì bấm <b>Tạo mã mới</b> rồi dán mã đó vào tiện ích.</div></div>
        ${S.sync.token ? '<button class="btn" data-act="syncnow">Đồng bộ ngay</button> <button class="btn" data-act="copytok">Chép mã</button> <button class="btn" data-act="synoff">Ngắt đồng bộ</button>' : '<button class="btn" data-act="gentok">Tạo mã mới</button>'}</div>
      <div class="card"><h3>Sao lưu</h3>
        <button class="btn" data-act="export">Xuất chủ đề (JSON)</button> <button class="btn" data-act="import">Nhập từ JSON</button> <button class="btn" data-act="clearcache">Xóa bộ nhớ đệm số liệu</button>
        <div class="note">Bộ nhớ đệm giữ số kênh 6 giờ, kết quả tìm 24 giờ để tiết kiệm quota.</div></div>
      <div class="pad small mut">Blanche Radar ${VERSION}. Số liệu lấy từ YouTube Data API. Không thu thập dữ liệu, mọi thứ lưu trên máy này; chủ đề và kênh đã xem được đồng bộ qua project Google Cloud riêng của bạn, khóa bằng mã đồng bộ.</div>`;
  }

  // ---------- khung chi tiết ----------
  const STACK = [];
  function openSheet(item) {
    const sh = $('#sheet');
    STACK.push(item);
    history.pushState({ br: STACK.length }, '');
    sh.classList.add('on'); sh.setAttribute('aria-hidden', 'false'); $('#backdrop').classList.add('on');
    paintSheet(); jumpBtn();
  }
  function paintSheet() {
    const it = STACK[STACK.length - 1]; if (!it) return;
    $('#sh-back').style.visibility = STACK.length > 1 ? 'visible' : 'hidden';
    $('#sh-body').scrollTop = 0;
    if (it.kind === 'channel') fillChannel(it.id); else fillVideo(it.id);
  }
  function closeSheetUi() {
    const sh = $('#sheet'); sh.classList.remove('on'); sh.setAttribute('aria-hidden', 'true'); $('#backdrop').classList.remove('on');
    $('#sh-body').innerHTML = ''; jumpBtn();
  }
  window.addEventListener('popstate', (e) => {
    if ($('#menu').classList.contains('on')) closeMenu();
    if (!STACK.length) return;
    const n = Math.max(0, Math.min(STACK.length - 1, (e.state && e.state.br) || 0));
    STACK.length = n;
    if (n) paintSheet(); else closeSheetUi();
  });
  const topicPick = (cid) => `<select class="sel" data-addto="${esc(cid)}"><option value="">＋ Thêm vào chủ đề…</option>${S.topics.map((t) => `<option value="${esc(t.id)}"${t.ids.includes(cid) ? ' disabled' : ''}>${esc(t.name)}${t.ids.includes(cid) ? ' ✓' : ''}</option>`).join('')}<option value="__new">＋ Chủ đề mới…</option></select>`;

  async function fillChannel(id, force) {
    const b = $('#sh-body');
    markSeen(id);
    const c0 = chInfo(id);
    $('#sh-title').textContent = c0 ? c0.title : 'Kênh';
    if (!YT.hasKey()) { b.innerHTML = `<div class="empty">Cần YouTube API key để xem số kênh.</div><div class="acts"><a class="btn" href="https://www.youtube.com/channel/${esc(id)}" target="_blank" rel="noopener">YouTube ↗</a><a class="btn" href="https://nicheradar.cloud/channel/${esc(id)}" target="_blank" rel="noopener">Niche Radar ↗</a></div>`; return; }
    if (!c0 || force) b.innerHTML = '<div class="load">Đang tải…</div>';
    try {
      const c = (await YT.channels([id], force))[id];
      if (!c) throw new Error('Không tìm thấy kênh này.');
      const r = await YT.recent(c, force);
      const vm = await YT.videos(r.list);
      if (STACK[STACK.length - 1].id !== id) return;
      $('#sh-title').textContent = c.title;
      const list = r.list.map((x) => vm[x]).filter(Boolean);
      const age = c.created ? (Date.now() - new Date(c.created)) / DAY / 365 : null;
      const sortBy = fillChannel.sort || 'new';
      const shown = sortBy === 'views' ? list.slice().sort((a, b2) => (b2.views || 0) - (a.views || 0)) : list;
      b.innerHTML = `<div class="chead">${c.av ? `<img src="${esc(c.av)}" alt="">` : ''}<div class="tx"><div class="nm">${esc(c.title)}</div><div class="sub">${esc([c.handle, c.country, age != null ? 'kênh ' + (age < 1 ? Math.round(age * 12) + ' tháng' : age.toFixed(1).replace(/\.0$/, '') + ' năm') : ''].filter(Boolean).join(' · '))}</div></div></div>
        <div class="stats">
          <div class="stat"><b>${c.subs == null ? 'ẩn' : fmt(c.subs)}</b><span>Người đăng ký</span></div>
          <div class="stat"><b>${fmt(c.views)}</b><span>Tổng view</span></div>
          <div class="stat"><b>${grp(c.videos)}</b><span>Số video</span></div>
          <div class="stat"><b>${fmt(r.views30)}</b><span>View video 30 ngày</span></div>
          <div class="stat"><b>${r.up30}</b><span>Video 30 ngày</span></div>
          <div class="stat"><b>${fmt(r.avg10)}</b><span>TB 10 video gần</span></div>
          <div class="stat"><b>${c.videos ? fmt(c.views / c.videos) : '–'}</b><span>TB view/video</span></div>
          <div class="stat"><b>${r.lastPub ? ago(r.lastPub) : '–'}</b><span>Video mới nhất</span></div>
          <div class="stat"><b>${c.subs && c.views ? (c.views / c.subs).toFixed(0) : '–'}</b><span>View / sub</span></div>
        </div>
        <div class="acts"><a class="btn" href="https://www.youtube.com/channel/${esc(id)}" target="_blank" rel="noopener">YouTube ↗</a><a class="btn" href="https://nicheradar.cloud/channel/${esc(id)}" target="_blank" rel="noopener">Niche Radar ↗</a><button class="btn" data-act="scanthis" data-input="https://www.youtube.com/channel/${esc(id)}">🔎 Quét liên quan</button></div>
        <div class="acts">${topicPick(id)}<button class="btn" data-act="chreload" data-id="${esc(id)}">↻</button></div>
        <div class="sec"><span>Video gần đây (${list.length})</span><div class="seg"><button data-act="chsort" data-v="new" class="${sortBy === 'new' ? 'on' : ''}">Mới</button><button data-act="chsort" data-v="views" class="${sortBy === 'views' ? 'on' : ''}">Nhiều view</button></div></div>
        <div class="list">${shown.map((x, i) => vRow(x, i, false)).join('') || '<div class="empty">Không có video.</div>'}</div>
        ${c.desc ? `<div class="sec">Giới thiệu</div><div class="desc">${esc(c.desc)}</div>` : ''}`;
      scheduleStatRender();
    } catch (e) { b.innerHTML = `<div class="card err">${esc(e.message)}</div>`; }
  }
  async function fillVideo(id) {
    const b = $('#sh-body');
    $('#sh-title').textContent = 'Video';
    if (!YT.hasKey()) { b.innerHTML = `<div class="empty">Cần YouTube API key để xem số video.</div><div class="acts"><a class="btn" href="https://www.youtube.com/watch?v=${esc(id)}" target="_blank" rel="noopener">YouTube ↗</a></div>`; return; }
    b.innerHTML = '<div class="load">Đang tải…</div>';
    try {
      const v = (await YT.videos([id]))[id];
      if (!v) throw new Error('Không tìm thấy video này.');
      if (STACK[STACK.length - 1].id !== id) return;
      $('#sh-title').textContent = v.title;
      let c = chInfo(v.cid);
      if (!c && v.cid) c = (await YT.channels([v.cid]).catch(() => ({})))[v.cid];
      const pd = perDay(v);
      b.innerHTML = `<div class="play" data-act="play" data-id="${esc(id)}"><img src="${esc('https://i.ytimg.com/vi/' + id + '/hqdefault.jpg')}" alt=""><b>▶</b></div>
        <div class="vtitle">${esc(v.title)}</div>
        <div class="stats">
          <div class="stat"><b>${fmt(v.views)}</b><span>Lượt xem</span></div>
          <div class="stat"><b>${pd != null ? fmt(pd) : '–'}</b><span>View / ngày</span></div>
          <div class="stat"><b>${v.likes != null ? fmt(v.likes) : 'ẩn'}</b><span>Like${v.likes != null && v.views ? ' · ' + (v.likes / v.views * 100).toFixed(1) + '%' : ''}</span></div>
          <div class="stat"><b>${v.comments != null ? fmt(v.comments) : 'tắt'}</b><span>Bình luận</span></div>
          <div class="stat"><b>${v.pub ? new Date(v.pub).toLocaleDateString('vi-VN') : '–'}</b><span>${v.pub ? ago(v.pub) + ' trước' : 'Ngày đăng'}</span></div>
          <div class="stat"><b>${v.live ? 'LIVE' : dur(v.dur) || '–'}</b><span>${v.short ? 'Shorts' : 'Thời lượng'}</span></div>
        </div>
        ${v.cid ? `<div class="list">${chRow(v.cid, 0, 'views30', { title: v.ch })}</div>` : ''}
        <div class="acts" style="padding-top:10px"><a class="btn" href="https://www.youtube.com/watch?v=${esc(id)}" target="_blank" rel="noopener">YouTube ↗</a><button class="btn" data-act="scanthis" data-input="https://youtu.be/${esc(id)}">🔎 Quét liên quan</button><button class="btn" data-act="dupthis" data-input="https://youtu.be/${esc(id)}">⧉ Quét trùng lặp</button></div>
        ${v.cid ? `<div class="acts">${topicPick(v.cid)}</div>` : ''}
        ${v.tags && v.tags.length ? `<div class="sec">Tag</div><div class="tags">${v.tags.map((t) => '<span>' + esc(t) + '</span>').join('')}</div>` : ''}
        ${v.desc ? `<div class="sec">Mô tả</div><div class="desc">${esc(v.desc)}</div>` : ''}`;
      if (v.cid) ensureStats([v.cid]);
    } catch (e) { b.innerHTML = `<div class="card err">${esc(e.message)}</div>`; }
  }

  // ---------- sự kiện ----------
  document.addEventListener('click', async (e) => {
    const t = e.target;
    if (t.closest('#tabs button')) { go(t.closest('#tabs button').dataset.tab); return; }
    if (t.closest('#syncdot')) { go('set'); return; }
    if (t.closest('#sh-back')) { history.back(); return; }
    if (t.closest('#sh-close')) { if (STACK.length) history.go(-STACK.length); return; }
    if (t.closest('#backdrop')) { if ($('#menu').classList.contains('on')) closeMenu(); else if (STACK.length) history.go(-STACK.length); return; }
    const a = t.closest('[data-act]');
    if (a) {
      const act = a.dataset.act;
      if (act === 'addtopic') { const n = prompt('Tên chủ đề mới', 'Chủ đề ' + String.fromCharCode(65 + (S.topics.length % 26))); if (n && n.trim()) { S.topics.push({ id: uid(), name: n.trim(), ids: [] }); saveTopics(); render(); setTimeout(() => { const c = $('.cols'); if (c) c.scrollTo({ left: c.scrollWidth, behavior: 'smooth' }); }, 50); } return; }
      if (act === 'refresh') { if (!YT.hasKey()) { toast('Cần YouTube API key'); return; } a.disabled = true; toast('Đang cập nhật số…'); await ensureStats(S.topics.flatMap((x) => x.ids), true); toast('Đã cập nhật số liệu'); rerenderSoft(); return; }
      if (act === 'chip') { const c = $('.cols'), col = c && c.children[+a.dataset.i]; if (col) c.scrollTo({ left: col.offsetLeft - 14, behavior: 'smooth' }); return; }
      if (act === 'tmenu') { topicMenu(a.dataset.tid); return; }
      if (act === 'star') { e.stopPropagation(); toggleStar(a.dataset.tid, a.dataset.id); return; }
      if (act === 'rm') { e.stopPropagation(); const tp = S.topics.find((x) => x.id === a.dataset.tid); const c = chInfo(a.dataset.id); if (tp && confirm('Bỏ ' + (c ? c.title : 'kênh này') + ' khỏi ' + tp.name + '?')) removeFrom(a.dataset.tid, a.dataset.id); return; }
      if (act === 'scan') { runScan($('#scanq').value); return; }
      if (act === 'dup') { runDup($('#dupq').value); return; }
      if (act === 'dpaste') { try { const s = await navigator.clipboard.readText(); $('#dupq').value = s.trim(); runDup(s); } catch (err) { toast('Không đọc được bộ nhớ tạm. Giữ ngón tay trong ô rồi chọn Dán.'); } return; }
      if (act === 'sview') { S.prefs.scanView = a.dataset.v; savePrefs(); renderScan(); return; }
      if (act === 'dupthis') { const inp = a.dataset.input; if (STACK.length) history.go(-STACK.length); setTimeout(() => { go('scan'); runDup(inp); }, 120); return; }
      if (act === 'tscan') { go('scan'); runTopicScan(a.dataset.tid); return; }
      if (act === 'addt') { addTo(a.dataset.tid, a.dataset.id); const m = SC && SC.meta[a.dataset.id]; if (m) { m.own = true; m.add = ''; saveScan(); } rerenderSoft(); return; }
      if (act === 'paste') { try { const s = await navigator.clipboard.readText(); $('#scanq').value = s.trim(); runScan(s); } catch (err) { toast('Không đọc được bộ nhớ tạm. Giữ ngón tay trong ô rồi chọn Dán.'); } return; }
      if (act === 'stab') { S.prefs.scanTab = a.dataset.v; savePrefs(); renderScan(); return; }
      if (act === 'ttab') { S.prefs.trTab = a.dataset.v; savePrefs(); renderTrend(); return; }
      if (act === 'trefresh') { loadTrend(true); return; }
      if (act === 'scanthis') { const inp = a.dataset.input; if (STACK.length) history.go(-STACK.length); setTimeout(() => { go('scan'); runScan(inp); }, 120); return; }
      if (act === 'chreload') { fillChannel(a.dataset.id, true); return; }
      if (act === 'chsort') { fillChannel.sort = a.dataset.v; fillChannel(STACK[STACK.length - 1].id); return; }
      if (act === 'play') { a.innerHTML = `<iframe src="https://www.youtube-nocookie.com/embed/${esc(a.dataset.id)}?autoplay=1&playsinline=1&rel=0" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe>`; a.removeAttribute('data-act'); return; }
      if (act === 'savekey') { const k = $('#keyin').value.trim(); if (!/^AIza[\w-]{30,}$/.test(k)) { toast('Key không đúng dạng (bắt đầu bằng AIza…)', 3500); return; } S.key = k; localStorage.setItem('br.key', k); YT.setKey(k); toast('Đã lưu key'); renderSet(); return; }
      if (act === 'delkey') { if (confirm('Xóa YouTube API key khỏi máy này?')) { S.key = ''; localStorage.removeItem('br.key'); YT.setKey(''); renderSet(); } return; }
      if (act === 'testkey') { try { await YT.trending('US', '0'); toast('✓ Key dùng được'); } catch (err) { toast(err.message, 5000); } renderSet(); return; }
      if (act === 'savetok') { const k = $('#tokin').value.trim().replace(/^.*#sync=/, ''); if (!BRSync.isTok(k)) { toast('Mã đồng bộ không đúng dạng (br_… dài 43 ký tự)', 3500); return; } useToken(k); renderSet(); return; }
      if (act === 'gentok') { useToken(BRSync.newToken()); renderSet(); toast('Đã tạo mã. Bấm Chép mã rồi dán vào tiện ích trên máy tính.', 4500); return; }
      if (act === 'copytok') { try { await navigator.clipboard.writeText(S.sync.token); toast('Đã chép mã đồng bộ'); } catch (err) { prompt('Chép mã này:', S.sync.token); } return; }
      if (act === 'syncnow') { syncNow(); return; }
      if (act === 'synoff') { if (confirm('Ngắt đồng bộ trên điện thoại này? Dữ liệu vẫn giữ nguyên.')) { S.sync = {}; saveSync(); syncUi(); renderSet(); } return; }
      if (act === 'export') { const blob = new Blob([JSON.stringify({ app: 'blanche-radar', v: 1, topics: S.topics }, null, 1)], { type: 'application/json' }); const u = URL.createObjectURL(blob); const l = document.createElement('a'); l.href = u; l.download = 'blanche-radar-chu-de.json'; l.click(); setTimeout(() => URL.revokeObjectURL(u), 5000); return; }
      if (act === 'import') { const f = document.createElement('input'); f.type = 'file'; f.accept = 'application/json,.json'; f.onchange = async () => { try { const j = JSON.parse(await f.files[0].text()); const tp = BRSync.cleanTopics(j.topics || (j.nrp && j.nrp.topics)); if (!tp.length) throw new Error('File không có chủ đề'); tp.forEach((x) => { const ex = S.topics.find((y) => y.id === x.id); if (ex) { ex.name = x.name; ex.ids = [...new Set([...ex.ids, ...x.ids])]; } else S.topics.push(x); }); saveTopics(); toast('Đã nhập ' + tp.length + ' chủ đề'); } catch (err) { toast('Không nhập được: ' + err.message, 4000); } }; f.click(); return; }
      if (act === 'clearcache') { YT.clearCache(); TR = null; toast('Đã xóa bộ nhớ đệm'); return; }
    }
    const v = t.closest('[data-vid]');
    if (v && !t.closest('a, button, select, input, form')) { openSheet({ kind: 'video', id: v.dataset.vid }); return; }
    const c = t.closest('[data-cid]');
    if (c && !t.closest('a, button, select, input, form')) { openSheet({ kind: 'channel', id: c.dataset.cid }); return; }
  });
  document.addEventListener('submit', (e) => {
    const f = e.target.closest('.addf'); if (!f) return;
    e.preventDefault(); const inp = f.querySelector('input'); const val = inp.value; inp.value = ''; inp.blur(); addChannel(f.dataset.tid, val);
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.id === 'scanq') { e.preventDefault(); e.target.blur(); runScan(e.target.value); } });
  document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.id === 'dupq') { e.preventDefault(); e.target.blur(); runDup(e.target.value); } });
  document.addEventListener('change', (e) => {
    const t = e.target;
    if (t.dataset.pref) {
      S.prefs[t.dataset.pref] = t.value; savePrefs();
      if (S.prefs.tab === 'trend' && /^tr(Region|Cat)$/.test(t.dataset.pref)) loadTrend(); else rerenderSoft();
      return;
    }
    if (t.dataset.addto != null) {
      const cid = t.dataset.addto;
      if (t.value === '__new') { const n = prompt('Tên chủ đề mới'); if (n && n.trim()) { const tp = { id: uid(), name: n.trim(), ids: [cid] }; S.topics.push(tp); saveTopics(); toast('Đã tạo ' + tp.name + ' và thêm kênh'); } }
      else if (t.value) addTo(t.value, cid);
      t.outerHTML = topicPick(cid);
      rerenderSoft();
    }
  });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') syncNow(); });
  setInterval(() => { if (document.visibilityState === 'visible') syncNow(); }, 90000);

  // ---------- khởi động ----------
  // Link từ mã QR ở trang ☁ Đồng bộ của tiện ích: …/#sync=br_… (phần sau # không gửi lên máy chủ nào)
  function takeHashToken() {
    const hs = /[#&]sync=(br_[A-Za-z0-9]{40})/.exec(location.hash);
    if (!hs) return;
    history.replaceState(history.state, '', location.pathname + location.search);
    if (hs[1] !== S.sync.token) { useToken(hs[1]); if (S.prefs.tab === 'set') renderSet(); setTimeout(() => toast('✓ Đã nhận mã đồng bộ từ máy tính', 3500), 300); }
  }
  takeHashToken();
  window.addEventListener('hashchange', takeHashToken);
  const qp = new URLSearchParams(location.search);
  const shared = qp.get('url') || qp.get('text') || qp.get('title');
  $$('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === S.prefs.tab));
  if (shared) {
    history.replaceState(null, '', location.pathname);
    S.prefs.tab = 'scan'; $$('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === 'scan'));
    render(); runScan(linkFromShare(qp.get('url') || qp.get('text') || '') || shared);
  } else render();
  syncUi(); syncNow();
  YT.prune(false);
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
})();
