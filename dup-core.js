// Quét trùng lặp: tìm video bị chép / reup của một video. So 3 thứ: tiêu đề, thời lượng, thumbnail.
// Dùng chung cho tiện ích Niche Radar Plus (service worker + trang) và app Blanche Radar (thẻ <script>).
(function (g) {
  const HYPE = /【[^】]*】|\[[^\]]*\]|〖[^〗]*〗|\([^)]*\)|（[^）]*）/g;
  const SEPS = /[|｜【】\[\]「」『』()（）!！?？:：。,，–—→⇒・\/／〜~]+/;
  const base = (t) => String(t || '').normalize('NFKC').toLowerCase()
    .replace(/https?:\/\/\S+/g, ' ').replace(/#[^\s#]+/g, ' ')
    .replace(/[\u{1F000}-\u{1FFFF}☀-➿️]/gu, ' ');
  const squash = (s) => s.replace(/[^\p{L}\p{N}]+/gu, '');
  const norm = (t) => squash(base(t));
  const core = (t) => squash(base(t).replace(HYPE, ' '));

  // độ giống chuỗi theo cặp ký tự (Dice), không phụ thuộc ngôn ngữ, chịu được chữ Nhật/Hàn không có dấu cách
  function grams(s) { const m = new Map(); for (let i = 0; i < s.length - 1; i++) { const k = s.slice(i, i + 2); m.set(k, (m.get(k) || 0) + 1); } return m; }
  function dice(a, b) {
    if (!a || !b) return 0; if (a === b) return 1; if (a.length < 2 || b.length < 2) return 0;
    const A = grams(a), B = grams(b); let n = 0;
    for (const [k, c] of A) n += Math.min(c, B.get(k) || 0);
    return (2 * n) / (a.length + b.length - 2);
  }
  function titleSim(a, b) {
    const ca = core(a), cb = core(b);
    // so phần chính (bỏ ngoặc như "(Official Video) (4K Remaster)", vì kênh nào cũng có đuôi đó);
    // phần chính quá ngắn thì mới so cả tiêu đề
    let s = ca.length >= 8 && cb.length >= 8 ? dice(ca, cb) : Math.max(dice(norm(a), norm(b)), dice(ca, cb));
    // tiêu đề này nằm trọn trong tiêu đề kia (reup hay thêm chữ ở đầu/cuối)
    const [sh, lo] = ca.length <= cb.length ? [ca, cb] : [cb, ca];
    if (sh.length >= 10 && lo.includes(sh)) s = Math.max(s, 0.9);
    return s;
  }
  // thời lượng: lệch ≤ 2 giây coi như trùng (reup cắt đầu/cuối vài giây thì vẫn gần)
  function durSim(a, b) {
    if (!a || !b) return null;
    const d = Math.abs(a - b), r = d / Math.max(a, b);
    return d <= 2 ? 1 : r <= 0.03 ? 0.85 : r <= 0.1 ? 0.5 : r <= 0.25 ? 0.2 : 0;
  }

  // ---- thumbnail: dHash 64 bit (ảnh thu nhỏ 9×8, xám), kèm bản lật ngang vì reup hay lật ảnh ----
  let THUMB = 'https://i.ytimg.com/vi/';
  function hashGrid(gr) {
    let mean = 0; for (const x of gr) mean += x; mean /= gr.length;
    let v = 0; for (const x of gr) v += (x - mean) * (x - mean);
    if (Math.sqrt(v / gr.length) < 4) return null; // ảnh gần như một màu: không so được
    let n = '', m = '';
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
      n += gr[r * 9 + c] > gr[r * 9 + c + 1] ? '1' : '0';
      m += gr[r * 9 + 8 - c] > gr[r * 9 + 7 - c] ? '1' : '0';
    }
    return { n, m };
  }
  async function thumbHash(id) {
    const r = await fetch(THUMB + encodeURIComponent(id) + '/mqdefault.jpg', { credentials: 'omit' });
    if (!r.ok) return null;
    const bmp = await createImageBitmap(await r.blob());
    const W = 90, H = 80;
    const cv = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(W, H) : Object.assign(document.createElement('canvas'), { width: W, height: H });
    const x = cv.getContext('2d', { willReadFrequently: true });
    x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high';
    x.drawImage(bmp, 0, 0, W, H); if (bmp.close) bmp.close();
    const d = x.getImageData(0, 0, W, H).data, gr = new Float64Array(72);
    for (let y = 0; y < H; y++) for (let xx = 0; xx < W; xx++) { const i = (y * W + xx) * 4; gr[((y / 10) | 0) * 9 + ((xx / 10) | 0)] += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]; }
    for (let i = 0; i < 72; i++) gr[i] /= 100;
    return hashGrid(gr);
  }
  // nhiều thumbnail, tối đa n ảnh cùng lúc; ảnh lỗi thì bỏ qua
  async function thumbHashes(ids, n) {
    const out = {}; let i = 0; ids = [...new Set(ids.filter(Boolean))];
    await Promise.all(Array.from({ length: Math.min(n || 6, ids.length) }, async () => { while (i < ids.length) { const id = ids[i++]; try { const h = await thumbHash(id); if (h) out[id] = h; } catch (e) {} } }));
    return out;
  }
  const ham = (a, b) => { let k = 0; for (let i = 0; i < 64; i++) if (a[i] !== b[i]) k++; return k; };

  const clamp = (x) => Math.max(0, Math.min(1, x));
  // seed / v: { title, dur (giây), hash: {n, m} | null }
  function score(seed, v) {
    const t = titleSim(seed.title, v.title);
    const d = durSim(seed.dur, v.dur);
    let p = null, flip = false, dist = null;
    if (seed.hash && v.hash) {
      const a = ham(seed.hash.n, v.hash.n), b = ham(seed.hash.n, v.hash.m);
      dist = Math.min(a, b); flip = b + 4 < a; p = 1 - dist / 64;
    }
    // hai ảnh khác nhau thường lệch ~32/64 bit, hai tiêu đề khác nhau thường giống ~0.1–0.3: đổi về thang 0–1
    const tA = clamp((t - 0.25) / 0.65), pA = p == null ? null : clamp((p - 0.6) / 0.35);
    let s = 0.5 * tA, w = 0.5;
    if (d != null) { s += 0.2 * d; w += 0.2; }
    if (pA != null) { s += 0.3 * pA; w += 0.3; }
    s /= w;
    if (dist != null && dist <= 6) s = Math.max(s, 0.85);                         // cùng thumbnail
    if (d === 1 && t >= 0.6) s = Math.max(s, 0.8);                               // cùng thời lượng + tiêu đề gần giống
    if (d === 1 && seed.dur >= 120 && dist != null && dist <= 12) s = Math.max(s, 0.85);
    if (d === 0 && dist != null && dist > 12) s = Math.min(s, 0.6);              // khác hẳn độ dài, ảnh khác: khó là reup
    const level = s >= 0.75 ? 3 : s >= 0.5 ? 2 : s >= 0.35 ? 1 : 0;
    return { score: Math.round(s * 100) / 100, level, title: Math.round(t * 100), dur: d, thumb: p == null ? null : Math.round(p * 100), flip };
  }
  const LEVEL = ['', 'Có thể', 'Giống', 'Rất giống'];

  // truy vấn tìm: nguyên tiêu đề (đã bỏ hashtag, emoji), tiêu đề bỏ phần trong ngoặc, đoạn dài nhất
  function queries(title) {
    const clean = base(title).replace(/\s+/g, ' ').trim();
    const raw = String(title || '').replace(/https?:\/\/\S+/g, ' ').replace(/#[^\s#]+/g, ' ').replace(/[\u{1F000}-\u{1FFFF}☀-➿️]/gu, ' ').replace(/\s+/g, ' ').trim();
    const q = [raw.slice(0, 100)];
    const nb = raw.replace(HYPE, ' ').replace(/\s+/g, ' ').trim();
    if (nb.length >= 6 && nb !== raw) q.push(nb.slice(0, 100));
    const seg = raw.split(SEPS).map((s) => s.trim()).filter((s) => s.length >= 8).sort((a, b) => b.length - a.length)[0];
    if (seg && !q.includes(seg)) q.push(seg.slice(0, 80));
    return [...new Set(q.filter((s) => s && clean))].slice(0, 3);
  }

  g.DUP = { titleSim, durSim, score, queries, thumbHash, thumbHashes, hashGrid, ham, LEVEL, setThumbBase: (b) => { THUMB = b; } };
})(globalThis);
