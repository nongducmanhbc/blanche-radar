// YouTube Data API v3 bằng key của người dùng: có bộ nhớ đệm để tiết kiệm quota, và đếm quota đã dùng trong ngày.
const YT = (() => {
  const BASE = localStorage.getItem('br.apiBase') || 'https://www.googleapis.com/youtube/v3/';
  const COST = { search: 100 };
  const DAY = 86400000;
  let KEY = '';
  const mem = new Map();

  // Quota YouTube tính lại lúc 0h giờ Thái Bình Dương.
  const ptDay = () => new Date(Date.now() - 8 * 3600000).toISOString().slice(0, 10);
  function quota() { try { const q = JSON.parse(localStorage.getItem('br.quota') || '{}'); return q.day === ptDay() ? q.used : 0; } catch (e) { return 0; } }
  function addQuota(n) { localStorage.setItem('br.quota', JSON.stringify({ day: ptDay(), used: quota() + n })); }

  function cacheGet(k) {
    if (mem.has(k)) { const e = mem.get(k); if (Date.now() < e.exp) return e.v; }
    try { const e = JSON.parse(localStorage.getItem('br.c.' + k)); if (e && Date.now() < e.exp) { mem.set(k, e); return e.v; } } catch (e) {}
    return undefined;
  }
  function cacheSet(k, v, ttl) {
    const e = { v, exp: Date.now() + ttl }; mem.set(k, e);
    try { localStorage.setItem('br.c.' + k, JSON.stringify(e)); } catch (err) { prune(true); try { localStorage.setItem('br.c.' + k, JSON.stringify(e)); } catch (e2) {} }
  }
  // Dọn bộ nhớ đệm hết hạn (hoặc một nửa số mục cũ nhất khi đầy).
  function prune(hard) {
    const ks = []; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.startsWith('br.c.')) ks.push(k); }
    const items = ks.map((k) => { try { return [k, JSON.parse(localStorage.getItem(k)).exp || 0]; } catch (e) { return [k, 0]; } });
    items.filter((x) => x[1] < Date.now()).forEach((x) => localStorage.removeItem(x[0]));
    if (hard) items.filter((x) => x[1] >= Date.now()).sort((a, b) => a[1] - b[1]).slice(0, Math.ceil(items.length / 2)).forEach((x) => localStorage.removeItem(x[0]));
  }
  function clearCache() { mem.clear(); const ks = []; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.startsWith('br.c.')) ks.push(k); } ks.forEach((k) => localStorage.removeItem(k)); }

  async function call(path, params) {
    if (!KEY) { const e = new Error('Chưa nhập YouTube API key (vào Cài đặt).'); e.code = 'nokey'; throw e; }
    const u = new URL(path, BASE);
    for (const [k, v] of Object.entries(params)) if (v != null && v !== '') u.searchParams.set(k, v);
    u.searchParams.set('key', KEY);
    const r = await fetch(u, { cache: 'no-store' });
    addQuota(COST[path] || 1);
    const d = await r.json().catch(() => ({}));
    if (!r.ok) {
      const er = ((d.error || {}).errors || [])[0] || {}, reason = er.reason || '', msg = (d.error || {}).message || '';
      let t = 'YouTube lỗi ' + r.status + (msg ? ': ' + msg : '');
      if (/quota/i.test(reason)) t = 'Đã hết quota YouTube hôm nay (10.000/ngày). Quota tính lại lúc 14h–15h giờ Việt Nam.';
      else if (/keyInvalid|API_KEY_INVALID/i.test(reason + msg)) t = 'YouTube API key không đúng.';
      else if (/referer|referrer|blocked/i.test(reason + msg)) t = 'Key đang giới hạn trang web được dùng. Vào Google Cloud → Credentials → key → thêm địa chỉ app vào HTTP referrers, hoặc bỏ giới hạn.';
      else if (/accessNotConfigured|SERVICE_DISABLED/i.test(reason + msg)) t = 'Project của key chưa bật YouTube Data API v3.';
      const e = new Error(t); e.code = reason; throw e;
    }
    return d;
  }
  async function cached(k, ttl, fn) { const v = cacheGet(k); if (v !== undefined) return v; const r = await fn(); cacheSet(k, r, ttl); return r; }

  const isoDur = (s) => { const m = String(s || '').match(/P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/); return m ? ((+m[1] || 0) * 86400 + (+m[2] || 0) * 3600 + (+m[3] || 0) * 60 + (+m[4] || 0)) : 0; };
  const thumb = (t) => { t = t || {}; return (t.medium || t.high || t.default || {}).url || ''; };
  const n = (x) => x == null ? null : +x;

  function slimVideo(v) {
    const s = v.snippet || {}, st = v.statistics || {}, cd = v.contentDetails || {};
    const dur = isoDur(cd.duration);
    return { id: v.id, title: s.title || '', cid: s.channelId || '', ch: s.channelTitle || '', pub: s.publishedAt || '', views: n(st.viewCount), likes: n(st.likeCount), comments: n(st.commentCount), dur, short: dur > 0 && (dur <= 60 || (dur <= 180 && /#shorts?\b/i.test((s.title || '') + ' ' + (s.description || '')))), live: s.liveBroadcastContent && s.liveBroadcastContent !== 'none' ? s.liveBroadcastContent : '', thumb: thumb(s.thumbnails), tags: (s.tags || []).slice(0, 20), desc: (s.description || '').slice(0, 800), cat: s.categoryId || '' };
  }
  function slimChannel(c) {
    const s = c.snippet || {}, st = c.statistics || {};
    return { id: c.id, title: s.title || '', handle: s.customUrl || '', av: thumb(s.thumbnails), country: s.country || '', created: s.publishedAt || '', desc: (s.description || '').slice(0, 400), subs: st.hiddenSubscriberCount ? null : n(st.subscriberCount), views: n(st.viewCount), videos: n(st.videoCount), uploads: ((c.contentDetails || {}).relatedPlaylists || {}).uploads || '' };
  }

  // Thông tin video theo lô 50 mã, mỗi lô 1 quota.
  async function videos(ids) {
    ids = [...new Set(ids.filter(Boolean))]; const out = {}, need = [];
    ids.forEach((id) => { const v = cacheGet('v.' + id); if (v) out[id] = v; else need.push(id); });
    for (let i = 0; i < need.length; i += 50) {
      const d = await call('videos', { part: 'snippet,statistics,contentDetails', id: need.slice(i, i + 50).join(','), maxResults: 50 });
      (d.items || []).forEach((it) => { const v = slimVideo(it); out[v.id] = v; cacheSet('v.' + v.id, v, 3 * 3600000); });
    }
    return out;
  }
  async function channels(ids, force) {
    ids = [...new Set(ids.filter(Boolean))]; const out = {}, need = [];
    ids.forEach((id) => { const c = !force && cacheGet('c.' + id); if (c) out[id] = c; else need.push(id); });
    for (let i = 0; i < need.length; i += 50) {
      const d = await call('channels', { part: 'snippet,statistics,contentDetails', id: need.slice(i, i + 50).join(','), maxResults: 50 });
      (d.items || []).forEach((it) => { const c = slimChannel(it); out[c.id] = c; cacheSet('c.' + c.id, c, 6 * 3600000); });
    }
    return out;
  }

  // 50 video mới nhất của kênh, kèm số đo sức mạnh (2 quota).
  async function recent(ch, force) {
    const k = 'r.' + ch.id;
    if (!force) { const v = cacheGet(k); if (v) return v; }
    const pl = ch.uploads || 'UU' + ch.id.slice(2);
    let items = [];
    try { items = (await call('playlistItems', { part: 'contentDetails', playlistId: pl, maxResults: 50 })).items || []; } catch (e) { if (e.code !== 'playlistNotFound') throw e; }
    const ids = items.map((x) => (x.contentDetails || {}).videoId).filter(Boolean);
    const vm = await videos(ids);
    const list = ids.map((id) => vm[id]).filter(Boolean).sort((a, b) => new Date(b.pub) - new Date(a.pub));
    const now = Date.now(), in30 = list.filter((v) => now - new Date(v.pub) < 30 * DAY && !v.live);
    const last10 = list.filter((v) => !v.live).slice(0, 10);
    const r = {
      list: list.map((v) => v.id),
      views30: in30.reduce((s, v) => s + (v.views || 0), 0),
      up30: in30.length,
      avg10: last10.length ? Math.round(last10.reduce((s, v) => s + (v.views || 0), 0) / last10.length) : null,
      lastPub: list[0] ? list[0].pub : '',
      at: now,
    };
    cacheSet(k, r, 6 * 3600000);
    return r;
  }

  // Tìm video (100 quota mỗi lần, nên giữ kết quả 24 giờ).
  async function search(q, region, extra) {
    return cached('s.' + region + '.' + q.toLowerCase() + '.' + JSON.stringify(extra || {}), DAY, async () => {
      const d = await call('search', Object.assign({ part: 'snippet', type: 'video', q, maxResults: 50, regionCode: region || undefined }, extra || {}));
      return (d.items || []).map((x) => (x.id || {}).videoId).filter(Boolean);
    });
  }
  async function searchChannels(q, region) {
    return cached('sc.' + region + '.' + q.toLowerCase(), DAY, async () => {
      const d = await call('search', { part: 'snippet', type: 'channel', q, maxResults: 25, regionCode: region || undefined });
      return (d.items || []).map((x) => (x.id || {}).channelId || (x.snippet || {}).channelId).filter(Boolean);
    });
  }
  async function trending(region, cat) {
    return cached('t.' + region + '.' + (cat || 0), 30 * 60000, async () => {
      const d = await call('videos', { part: 'snippet,statistics,contentDetails', chart: 'mostPopular', regionCode: region, videoCategoryId: cat && cat !== '0' ? cat : undefined, maxResults: 50 });
      return (d.items || []).map((it) => { const v = slimVideo(it); cacheSet('v.' + v.id, v, 3 * 3600000); return v; });
    });
  }

  // Link / @handle / tên kênh -> mã kênh UC…
  async function resolveChannel(input) {
    const s = String(input || '').trim();
    let m = s.match(/UC[\w-]{22}/); if (m) return m[0];
    m = s.match(/(?:youtube\.com\/)?(@[\w.\-·]+)/i);
    if (m) return cached('h.' + m[1].toLowerCase(), 30 * DAY, async () => { const d = await call('channels', { part: 'id', forHandle: m[1] }); const id = ((d.items || [])[0] || {}).id; if (!id) throw new Error('Không tìm thấy kênh ' + m[1]); return id; });
    m = s.match(/youtube\.com\/user\/([\w.\-]+)/i);
    if (m) { const d = await call('channels', { part: 'id', forUsername: m[1] }); const id = ((d.items || [])[0] || {}).id; if (id) return id; }
    m = s.match(/youtube\.com\/c\/([^/?#]+)/i);
    const q = m ? decodeURIComponent(m[1]) : s;
    if (/^https?:/i.test(q)) throw new Error('Không đọc được link kênh này');
    const ids = await searchChannels(q, '');
    if (!ids.length) throw new Error('Không tìm thấy kênh "' + q + '"');
    return ids[0];
  }

  return { setKey: (k) => { KEY = (k || '').trim(); }, hasKey: () => !!KEY, quota, videos, channels, recent, search, searchChannels, trending, resolveChannel, clearCache, prune, cacheGet, cacheSet };
})();
