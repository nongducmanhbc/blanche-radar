// Đồng bộ dữ liệu chung giữa tiện ích Niche Radar Plus (máy tính) và app Blanche Radar (điện thoại).
// Dữ liệu chung: các chủ đề (tên + danh sách mã kênh UC…) và kênh đã xem. Nơi lưu: Firestore trong project Google Cloud blanche-radar-ze9r, khóa bằng mã đồng bộ ngẫu nhiên.
// Dùng được ở cả service worker của tiện ích (importScripts) lẫn trang web (thẻ <script>).
(function (g) {
  const SEEN_MAX = 4000;
  const TOMB_MS = 90 * 86400000;
  const isCid = (x) => /^UC[\w-]{22}$/.test(x);

  function cleanTopics(topics) {
    return (Array.isArray(topics) ? topics : []).filter((t) => t && t.id).map((t) => {
      const ids = [...new Set((t.ids || []).filter(isCid))];
      const o = { id: String(t.id), name: String(t.name || '').slice(0, 80), ids };
      // kênh gắn sao: luôn đứng đầu chủ đề. Chỉ ghi khi có, để chủ đề không sao giữ nguyên dạng cũ.
      const star = [...new Set(Array.isArray(t.star) ? t.star : [])].filter((x) => ids.includes(x));
      if (star.length) o.star = star;
      return o;
    });
  }
  const sig = (t) => JSON.stringify(t.star && t.star.length ? [t.name, t.ids, t.star] : [t.name, t.ids]);
  const sameArr = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

  function cleanSeen(s) {
    const map = {}; s = s || {};
    for (const [k, v] of Object.entries(s.map || {})) if (isCid(k) && +v > 0) map[k] = +v;
    return { map, last: isCid(s.last) ? s.last : '' };
  }

  // Gắn dấu thời gian cho các thay đổi ở máy này, so với lần đồng bộ trước (snap).
  function stamp(snap, local, now) {
    const topics = cleanTopics(local.topics);
    const prev = {}; ((snap && snap.topics) || []).forEach((t) => { prev[t.id] = t; });
    const out = topics.map((t) => { const p = prev[t.id]; return Object.assign({}, t, { t: p && sig(p) === sig(t) ? p.t : now }); });
    const deleted = Object.assign({}, (snap && snap.deleted) || {});
    const here = new Set(topics.map((t) => t.id));
    Object.keys(prev).forEach((id) => { if (!here.has(id)) deleted[id] = now; });
    const order = topics.map((t) => t.id);
    const orderT = snap ? (sameArr(order, snap.order || []) ? snap.orderT || 0 : now) : (order.length ? now : 0);
    return { v: 1, topics: out, order, orderT, deleted, seen: cleanSeen(local.seen), updated: now };
  }

  function mergeSeen(a, b) {
    const map = Object.assign({}, a.map);
    for (const [k, v] of Object.entries(b.map || {})) if (!map[k] || v > map[k]) map[k] = v;
    let ks = Object.keys(map);
    if (ks.length > SEEN_MAX) { ks.sort((x, y) => map[y] - map[x]); ks.slice(SEEN_MAX).forEach((k) => delete map[k]); ks = ks.slice(0, SEEN_MAX); }
    let last = '', lt = 0;
    for (const k of ks) if (map[k] > lt) { lt = map[k]; last = k; }
    return { map, last };
  }

  // Gộp hai bản: chủ đề nào sửa sau thì thắng; chủ đề bị xóa sau lần sửa cuối thì biến mất.
  function merge(a, b) {
    const now = Date.now();
    const deleted = Object.assign({}, a.deleted || {});
    for (const [k, v] of Object.entries(b.deleted || {})) if (!deleted[k] || v > deleted[k]) deleted[k] = v;
    const A = {}, B = {}; (a.topics || []).forEach((t) => { A[t.id] = t; }); (b.topics || []).forEach((t) => { B[t.id] = t; });
    const alive = {};
    new Set([...Object.keys(A), ...Object.keys(B)]).forEach((id) => {
      const ta = A[id], tb = B[id];
      const pick = !ta ? tb : !tb ? ta : (ta.t >= tb.t ? ta : tb);
      if (deleted[id] && deleted[id] >= pick.t) return;
      alive[id] = pick; delete deleted[id];
    });
    const first = (a.orderT || 0) >= (b.orderT || 0) ? a : b, second = first === a ? b : a;
    const order = [];
    [...(first.order || []), ...(second.order || []), ...Object.keys(alive)].forEach((id) => { if (alive[id] && !order.includes(id)) order.push(id); });
    Object.keys(deleted).forEach((k) => { if (now - deleted[k] > TOMB_MS) delete deleted[k]; });
    return { v: 1, topics: order.map((id) => alive[id]), order, orderT: Math.max(a.orderT || 0, b.orderT || 0), deleted, seen: mergeSeen(cleanSeen(a.seen), cleanSeen(b.seen)), updated: Math.max(a.updated || 0, b.updated || 0) };
  }
  const keyOf = (d) => JSON.stringify([d.topics, d.order, d.deleted, d.seen]);

  // ---------- nơi lưu: Firestore (Google Cloud), mỗi mã đồng bộ là một tài liệu br/<mã> ----------
  // Ai có mã mới đọc/ghi được tài liệu đó; luật Firestore cấm liệt kê nên không dò được mã của người khác.
  const FS_BASE = 'https://firestore.googleapis.com/v1/projects/blanche-radar-ze9r/databases/(default)/documents';
  const isTok = (x) => /^br_[A-Za-z0-9]{40}$/.test(String(x || ''));
  function newToken() {
    const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    let s = '';
    while (s.length < 40) { const b = new Uint8Array(48); crypto.getRandomValues(b); for (const x of b) if (x < 248 && s.length < 40) s += A[x % 62]; }
    return 'br_' + s;
  }
  async function fsReq(cfg, opt) {
    opt = opt || {};
    const r = await fetch((cfg.api || FS_BASE) + '/br/' + cfg.token + (opt.q || ''), {
      method: opt.method || 'GET', cache: 'no-store', credentials: 'omit',
      headers: opt.body ? { 'Content-Type': 'application/json' } : {},
      body: opt.body ? JSON.stringify(opt.body) : undefined,
    });
    if (r.status === 404 && opt.soft404) return null;
    if (!r.ok) {
      let code = ''; try { code = (await r.json()).error.status || ''; } catch (e) {}
      const e = new Error(r.status === 403 ? 'Máy chủ đồng bộ từ chối (HTTP 403)' : 'Máy chủ đồng bộ lỗi HTTP ' + r.status + (code ? ' ' + code : ''));
      e.status = r.status; e.code = code; throw e;
    }
    return r.json();
  }
  async function readDoc(cfg) {
    const d = await fsReq(cfg, { soft404: true });
    if (!d) return { doc: null, ut: '' };
    let j = null; try { j = JSON.parse(d.fields.data.stringValue); } catch (e) {}
    return { doc: j && j.v ? j : null, ut: d.updateTime || '' };
  }
  // Ghi kèm điều kiện: tài liệu chưa bị máy khác sửa kể từ lúc đọc (updateTime), hoặc chưa tồn tại.
  function writeDoc(cfg, doc, ut) {
    const q = '?' + (ut ? 'currentDocument.updateTime=' + encodeURIComponent(ut) : 'currentDocument.exists=false');
    return fsReq(cfg, { method: 'PATCH', q, body: { fields: { data: { stringValue: JSON.stringify(doc) }, at: { integerValue: String(doc.updated) } } } });
  }
  const raced = (e) => e && (e.code === 'FAILED_PRECONDITION' || e.code === 'ALREADY_EXISTS' || e.status === 409);

  // Một lượt đồng bộ. cfg = { token, snap, api }, local = { topics, seen }.
  // Trả về { snap, topics, seen }: topics/seen là dữ liệu đã gộp, máy gọi tự ghi lại vào bộ nhớ của mình.
  async function syncOnce(cfg, local) {
    if (!cfg || !cfg.token) throw new Error('Chưa có mã đồng bộ');
    if (!isTok(cfg.token)) throw new Error('Mã đồng bộ không đúng dạng');
    const now = Date.now();
    const L = stamp(cfg.snap || null, local, now);
    for (let i = 0; ; i++) {
      const { doc: R, ut } = await readDoc(cfg);
      const M = R ? merge(L, R) : L;
      if (!R || keyOf(M) !== keyOf(R)) {
        M.updated = now;
        try { await writeDoc(cfg, M, ut); } catch (e) { if (i < 4 && raced(e)) continue; throw e; }
      }
      return { snap: M, topics: M.topics.map((t) => Object.assign({ id: t.id, name: t.name, ids: t.ids.slice() }, t.star && t.star.length ? { star: t.star.slice() } : {})), seen: M.seen };
    }
  }

  g.BRSync = { syncOnce, stamp, merge, cleanTopics, cleanSeen, isTok, newToken, APP_URL: 'https://nongducmanhbc.github.io/blanche-radar/' };
})(typeof self !== 'undefined' ? self : this);
