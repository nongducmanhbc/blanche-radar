// Dự phòng: đưa app lên Firebase Hosting (https://blanche-radar-ze9r.web.app) bằng REST API. App chính chạy ở GitHub Pages (https://nongducmanhbc.github.io/blanche-radar/).
// dùng phiên đăng nhập gcloud có sẵn trên máy (không cần cài firebase-tools).
//   node deploy.mjs          đưa app lên
//   node deploy.mjs rules    cập nhật luật Firestore (firestore.rules)
import { execSync } from 'node:child_process';
import fs from 'node:fs'; import path from 'node:path'; import zlib from 'node:zlib'; import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const P = 'blanche-radar-ze9r';
const DIR = path.dirname(fileURLToPath(import.meta.url));
const FILES = ['index.html', 'app.css', 'app.js', 'ytapi.js', 'sync-core.js', 'sw.js', 'manifest.webmanifest', ...fs.readdirSync(path.join(DIR, 'icons')).map((f) => 'icons/' + f)];
const TOKEN = execSync('gcloud auth print-access-token', { encoding: 'utf8' }).trim();
const H = { Authorization: 'Bearer ' + TOKEN, 'x-goog-user-project': P };

async function api(url, opt = {}) {
  const r = await fetch(url, { method: opt.method || 'GET', headers: Object.assign({}, H, opt.body ? { 'Content-Type': 'application/json' } : {}), body: opt.body ? JSON.stringify(opt.body) : undefined });
  const t = await r.text();
  if (!r.ok) throw new Error(r.status + ' ' + url + '\n' + t.slice(0, 500));
  return t ? JSON.parse(t) : {};
}

async function rules() {
  const content = fs.readFileSync(path.join(DIR, 'firestore.rules'), 'utf8');
  const rs = await api(`https://firebaserules.googleapis.com/v1/projects/${P}/rulesets`, { method: 'POST', body: { source: { files: [{ name: 'firestore.rules', content }] } } });
  const name = `projects/${P}/releases/cloud.firestore`;
  await api(`https://firebaserules.googleapis.com/v1/${name}`, { method: 'PATCH', body: { release: { name, rulesetName: rs.name } } });
  console.log('✓ Đã cập nhật luật Firestore:', rs.name);
}

async function hosting() {
  const B = 'https://firebasehosting.googleapis.com/v1beta1';
  const site = `sites/${P}`;
  const ver = await api(`${B}/${site}/versions`, { method: 'POST', body: { config: { headers: [
    { glob: '**/*.@(html|js|css|webmanifest)', headers: { 'Cache-Control': 'no-cache' } },
    { glob: '/icons/**', headers: { 'Cache-Control': 'public, max-age=604800' } },
  ] } } });
  const gz = {}, map = {};
  for (const f of FILES) {
    const z = zlib.gzipSync(fs.readFileSync(path.join(DIR, f)), { level: 9 });
    const h = crypto.createHash('sha256').update(z).digest('hex');
    gz[h] = z; map['/' + f] = h;
  }
  const pop = await api(`${B}/${ver.name}:populateFiles`, { method: 'POST', body: { files: map } });
  for (const h of pop.uploadRequiredHashes || []) {
    const r = await fetch(pop.uploadUrl + '/' + h, { method: 'POST', headers: Object.assign({}, H, { 'Content-Type': 'application/octet-stream' }), body: gz[h] });
    if (!r.ok) throw new Error('upload ' + r.status + ' ' + (await r.text()).slice(0, 300));
  }
  await api(`${B}/${ver.name}?update_mask=status`, { method: 'PATCH', body: { status: 'FINALIZED' } });
  await api(`${B}/${site}/releases?versionName=${encodeURIComponent(ver.name)}`, { method: 'POST', body: { message: 'Blanche Radar' } });
  console.log(`✓ Đã đưa ${FILES.length} file lên (tải mới ${(pop.uploadRequiredHashes || []).length}): https://${P}.web.app/`);
}

(process.argv[2] === 'rules' ? rules() : hosting()).catch((e) => { console.error('✗', e.message); process.exit(1); });
