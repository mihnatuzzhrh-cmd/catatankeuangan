/* Zahro Finance — aplikasi catatan keuangan (PWA) yang terhubung ke Google Sheets via Apps Script */
(() => {
'use strict';
const CFG = window.APP_CONFIG || {};
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ls = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch {} },
  del(k) { try { localStorage.removeItem(k); } catch {} },
};
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 10);

/* ───────────── Format & tanggal ───────────── */
const nf = new Intl.NumberFormat('id-ID');
const rp = (n) => (n < 0 ? '-' : '') + 'Rp ' + nf.format(Math.round(Math.abs(n)));
const compact = (n) => {
  const a = Math.abs(n), f = (x, u) => (n < 0 ? '-' : '') + x.toLocaleString('id-ID', { maximumFractionDigits: 1 }) + ' ' + u;
  if (a >= 1e9) return f(a / 1e9, 'M'); if (a >= 1e6) return f(a / 1e6, 'jt'); if (a >= 1e3) return f(a / 1e3, 'rb'); return String(Math.round(n));
};
const MONTHS = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const DAYS = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const pad = (n) => String(n).padStart(2, '0');
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parse = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return iso(d); };
const diffDays = (a, b) => Math.round((parse(b) - parse(a)) / 864e5);
const todayIso = () => iso(new Date());
const fmtD = (s) => { const d = parse(s); return `${d.getDate()} ${MON[d.getMonth()]} ${d.getFullYear()}`; };
const fmtShort = (s) => { const d = parse(s); return `${d.getDate()} ${MON[d.getMonth()]}`; };
const dayLabel = (s) => {
  const t = todayIso(); const d = parse(s);
  const base = `${DAYS[d.getDay()]}, ${d.getDate()} ${MON[d.getMonth()]} ${d.getFullYear()}`;
  return s === t ? 'Hari ini · ' + base : s === addDays(t, -1) ? 'Kemarin · ' + base : base;
};

const ICON = { 'Gaji': '💼', 'Bonus / Freelance': '🎁', 'Penggantian/Titipan': '🤝', 'Pemasukan Lainnya': '➕', 'Makan & Ngopi': '🍜', 'Belanja Harian': '🛒',
  'Transportasi': '🚌', 'Bensin': '⛽', 'Tagihan': '🧾', 'Skincare & Beauty': '🧴', 'Hiburan': '🎬', 'Kesehatan': '💊', 'Top Up/Saldo': '📲', 'Lainnya': '🧩' };
const ACC_ICON = (n) => /cash/i.test(n) ? '💵' : /saving/i.test(n) ? '🐷' : /gopay|ovo|shopee/i.test(n) ? '📱' : '🏦';
const RINCIAN_MAP = {
  'Makan & Ngopi': ['Makanan', 'Minuman', 'Camilan'], 'Transportasi': ['Tol', 'Trans Jatim/GoBis', 'Ojek/Grab'], 'Bensin': ['BBM'],
  'Tagihan': ['Listrik', 'WiFi', 'AI/ChatGPT', 'Netflix', 'Kos', 'Tagihan Lainnya'], 'Hiburan': ['Jalan-jalan'],
  'Skincare & Beauty': ['Campuran (Fashion & Beauty)'], 'Penggantian/Titipan': ['Titipan/Reimburse'], 'Lainnya': ['Biaya Admin Bank'],
};
const PALETTE = ['#4f6bff', '#8b5cf6', '#14b8a6', '#38bdf8', '#f5a524', '#f06292', '#94a3b8'];

/* ───────────── State ───────────── */
const S = {
  pin: null, data: null, view: 'home', loading: false, offline: false, syncedAt: null,
  period: { type: 'month', offset: 0, from: '', to: '' },
  hist: { q: '', jenis: '', kategori: '', from: '', to: '', open: false, limit: 60 },
  trend: 'day', queue: [], chart: {}, lastHidden: 0,
};
try { S.queue = JSON.parse(ls.get('zf_queue') || '[]'); } catch { S.queue = []; }
const saveQueue = () => ls.set('zf_queue', JSON.stringify(S.queue));

/* ───────────── API ───────────── */
class ApiError extends Error { constructor(m, code) { super(m); this.code = code; } }
class NetError extends Error {}
async function api(action, payload = {}, timeout = 25000) {
  const ctrl = new AbortController(); const timer = setTimeout(() => ctrl.abort(), timeout);
  let json;
  try {
    const res = await fetch(CFG.API_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ pin: S.pin, action, ...payload }), signal: ctrl.signal, redirect: 'follow' });
    json = await res.json();
  } catch { throw new NetError('Tidak ada koneksi'); } finally { clearTimeout(timer); }
  if (!json.ok) throw new ApiError(json.error || 'Gagal', json.code);
  return json;
}

/* ───────────── UI util ───────────── */
function toast(msg, type = 'ok', ms = 3200) {
  const el = document.createElement('div'); el.className = 'toast ' + type;
  el.innerHTML = `<i>${type === 'ok' ? '✓' : type === 'err' ? '!' : '↻'}</i><span>${esc(msg)}</span>`;
  $('#toast-root').appendChild(el);
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 260); }, ms);
}
const haptic = (p = 12) => { try { navigator.vibrate && navigator.vibrate(p); } catch {} };

let sheetState = null;
function openSheet(html, onMount) {
  const root = $('#sheet-root');
  root.innerHTML = `<div class="scrim" data-act="close-sheet"></div><div class="sheet" role="dialog" aria-modal="true"><div class="grab"></div>${html}</div>`;
  if (!sheetState) { history.pushState({ sheet: 1 }, ''); sheetState = { pushed: true }; }
  document.body.style.overflow = 'hidden';
  onMount && onMount($('.sheet', root));
}
function closeSheet(instant) {
  const root = $('#sheet-root'); if (!root.firstChild) return;
  const done = () => { root.innerHTML = ''; document.body.style.overflow = ''; };
  const pushed = sheetState && sheetState.pushed; sheetState = null;
  if (instant) done(); else { $('.sheet', root).classList.add('closing'); $('.scrim', root).classList.add('closing'); setTimeout(() => { if (!sheetState) done(); }, 190); }
  if (pushed && history.state && history.state.sheet) { skipPop = true; history.back(); }
}
let skipPop = false;
window.addEventListener('popstate', () => { if (skipPop) { skipPop = false; return; } if ($('#sheet-root').firstChild) { sheetState = null; closeSheet(false); } });

function confirmDialog({ title, text, ok = 'Ya', danger = true }) {
  return new Promise((resolve) => {
    const root = $('#overlay-root');
    root.innerHTML = `<div class="scrim" style="z-index:60"></div><div class="dialog" role="alertdialog" aria-modal="true"><h3>${esc(title)}</h3><p>${esc(text)}</p>
      <div class="btn-row"><button class="btn ghost" data-r="0">Batal</button><button class="btn danger solid" data-r="1">${esc(ok)}</button></div></div>`;
    root.onclick = (e) => { const b = e.target.closest('[data-r]'); if (b || e.target.classList.contains('scrim')) { root.innerHTML = ''; root.onclick = null; resolve(b && b.dataset.r === '1'); } };
  });
}

/* ───────────── Data helpers ───────────── */
const L = () => S.data.lists;
function allTx() {
  const pend = S.queue.filter((q) => q.action === 'addTx').map((q) => ({ row: null, pending: true, rid: q.rid, date: q.data.date, jenis: q.data.jenis, kategori: q.data.kategori, detail: q.data.detail || '', akun: q.data.akun, sumber: q.data.sumber || '', nominal: q.data.nominal, rincian: q.data.rincian || '', ket: q.data.ket || '' }));
  return S.data.tx.concat(pend).filter((t) => t.date);
}
const sortDesc = (a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : (b.row ?? 1e9) - (a.row ?? 1e9));
const inRange = (rows, from, to) => rows.filter((t) => t.date >= from && t.date <= to);
function summarize(rows) {
  const o = { in: 0, out: 0, net: 0, count: rows.length, byCat: new Map(), byDay: new Map() };
  for (const t of rows) {
    if (t.jenis === 'Pemasukan') o.in += t.nominal;
    else { o.out += t.nominal; o.byCat.set(t.kategori, (o.byCat.get(t.kategori) || 0) + t.nominal); o.byDay.set(t.date, (o.byDay.get(t.date) || 0) + t.nominal); }
  }
  o.net = o.in - o.out; return o;
}
function periodRange(p) {
  const today = todayIso();
  if (p.type === 'day') { const d = addDays(today, p.offset); return { from: d, to: d, label: p.offset === 0 ? 'Hari ini' : p.offset === -1 ? 'Kemarin' : fmtD(d), sub: DAYS[parse(d).getDay()], prevName: 'hari sebelumnya' }; }
  if (p.type === 'week') {
    const dow = (parse(today).getDay() + 6) % 7; const mon = addDays(today, -dow + 7 * p.offset), sun = addDays(mon, 6);
    return { from: mon, to: sun, label: p.offset === 0 ? 'Minggu ini' : p.offset === -1 ? 'Minggu lalu' : `${fmtShort(mon)} – ${fmtShort(sun)}`, sub: `${fmtShort(mon)} – ${fmtShort(sun)} ${parse(sun).getFullYear()}`, prevName: 'minggu sebelumnya' };
  }
  if (p.type === 'month') {
    const t = parse(today); const first = new Date(t.getFullYear(), t.getMonth() + p.offset, 1), last = new Date(first.getFullYear(), first.getMonth() + 1, 0);
    return { from: iso(first), to: iso(last), label: `${MONTHS[first.getMonth()]} ${first.getFullYear()}`, sub: p.offset === 0 ? 'Bulan ini' : '', prevName: 'bulan sebelumnya' };
  }
  const from = p.from || today, to = p.to || today;
  return { from, to, label: 'Rentang kustom', sub: `${fmtD(from)} – ${fmtD(to)}`, prevName: 'periode sebelumnya' };
}
function prevRange(r, p) {
  if (p.type === 'month') { const f = parse(r.from); const a = new Date(f.getFullYear(), f.getMonth() - 1, 1), b = new Date(f.getFullYear(), f.getMonth(), 0); return { from: iso(a), to: iso(b) }; }
  const len = diffDays(r.from, r.to) + 1; return { from: addDays(r.from, -len), to: addDays(r.from, -1) };
}
function elapsedDays(r) {
  const t = todayIso(), len = diffDays(r.from, r.to) + 1;
  if (t < r.from) return 0; if (t >= r.to) return len; return diffDays(r.from, t) + 1;
}

/* ───────────── Boot ───────────── */
function setupNeeded() {
  $('#overlay-root').innerHTML = `<div class="gate"><div class="brand-mark">Rp</div><h2>Hampir siap</h2>
  <p class="setup-note">Aplikasi belum terhubung ke spreadsheet. Buka berkas <code>config.js</code>, lalu ganti <code>PASTE_URL_WEB_APP_DISINI</code> dengan URL Web App dari Apps Script. Langkahnya ada di panduan setup.</p></div>`;
}
async function boot() {
  if (!CFG.API_URL || /PASTE_URL/.test(CFG.API_URL)) return setupNeeded();
  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) navigator.serviceWorker.register('sw.js').catch(() => {});
  S.pin = ls.get('zf_pin');
  try { S.data = JSON.parse(ls.get('zf_cache') || 'null'); S.syncedAt = ls.get('zf_cache_at'); } catch { S.data = null; }
  if (!S.pin) return showPinGate();
  if (bioOn()) await showLock();
  start();
}
function start() {
  $('#app').hidden = false; $('#hi').textContent = `Halo, ${CFG.NAMA || 'kamu'} 👋`;
  render(); sync(); wireVisibility();
}

/* ───────────── PIN & kunci biometrik ───────────── */
function pinPad(onDone, { title, text, extra = '' }) {
  const root = $('#overlay-root'); let code = '';
  root.innerHTML = `<div class="gate"><div class="brand-mark">Rp</div><h2>${esc(title)}</h2><p>${esc(text)}</p>
    <div class="dots" id="dots">${'<i></i>'.repeat(6)}</div><div class="pin-err" id="pin-err" role="alert"></div>
    <div class="pad">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `<button data-k="${n}" aria-label="${n}">${n}</button>`).join('')}<button class="blank" tabindex="-1"></button><button data-k="0" aria-label="0">0</button><button data-k="del" aria-label="Hapus angka">⌫</button></div>${extra}</div>`;
  const dots = () => $$('#dots i', root).forEach((d, i) => d.classList.toggle('on', i < code.length));
  const err = (m) => { $('#pin-err', root).textContent = m; const d = $('#dots', root); d.classList.remove('shake'); void d.offsetWidth; d.classList.add('shake'); haptic([30, 40, 30]); code = ''; dots(); };
  const push = async (k) => {
    if (k === 'del') code = code.slice(0, -1); else if (code.length < 6) code += k;
    dots(); $('#pin-err', root).textContent = '';
    if (code.length === 6) { const c = code; const r = await onDone(c); if (r) err(r); }
  };
  root.onclick = (e) => { const b = e.target.closest('[data-k]'); if (b) push(b.dataset.k); };
  root.onkeydown = (e) => { if (/^\d$/.test(e.key)) push(e.key); else if (e.key === 'Backspace') push('del'); };
  root.tabIndex = -1; root.focus && root.focus();
}
function showPinGate() {
  pinPad(async (code) => {
    S.pin = code;
    try { await api('ping'); ls.set('zf_pin', code); $('#overlay-root').innerHTML = ''; start(); return ''; }
    catch (e) { S.pin = null; return e instanceof NetError ? 'Tidak ada koneksi. Coba lagi.' : e.message; }
  }, { title: 'Masukkan PIN', text: 'PIN 6 angka yang kamu tulis di Code.gs. Cukup sekali per HP.' });
}
const bioOn = () => !!ls.get('zf_bio');
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
async function bioSupported() { try { return !!(window.PublicKeyCredential && await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()); } catch { return false; } }
async function bioEnable() {
  const cred = await navigator.credentials.create({ publicKey: { challenge: crypto.getRandomValues(new Uint8Array(32)), rp: { name: 'Zahro Finance' },
    user: { id: crypto.getRandomValues(new Uint8Array(16)), name: 'zahro', displayName: 'Zahro' }, pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
    authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged' }, timeout: 60000 } });
  ls.set('zf_bio', b64(cred.rawId));
}
async function bioCheck() {
  await navigator.credentials.get({ publicKey: { challenge: crypto.getRandomValues(new Uint8Array(32)), allowCredentials: [{ type: 'public-key', id: unb64(ls.get('zf_bio')) }], userVerification: 'required', timeout: 60000 } });
}
function showLock() {
  return new Promise((resolve) => {
    const root = $('#overlay-root');
    const unlock = () => { root.innerHTML = ''; resolve(); };
    const tryBio = async () => { try { await bioCheck(); unlock(); } catch { const m = $('#lock-msg'); if (m) m.textContent = 'Belum terbuka. Coba lagi atau pakai PIN.'; } };
    root.innerHTML = `<div class="gate"><div class="brand-mark">Rp</div><h2>Aplikasi terkunci</h2><p>Buka dengan sidik jari, wajah, atau kunci layar HP.</p>
      <button class="btn primary" id="unlock" style="max-width:300px">Buka kunci</button><div class="pin-err" id="lock-msg" style="margin-top:12px"></div><button class="link" id="use-pin">Pakai PIN</button></div>`;
    $('#unlock', root).onclick = tryBio;
    $('#use-pin', root).onclick = () => pinPad(async (c) => (c === S.pin ? (unlock(), '') : 'PIN salah.'), { title: 'Masukkan PIN', text: 'PIN yang sama dengan di Code.gs.' });
    tryBio();
  });
}
function wireVisibility() {
  if (wireVisibility.done) return; wireVisibility.done = true;
  document.addEventListener('visibilitychange', async () => {
    if (document.hidden) { S.lastHidden = Date.now(); return; }
    const away = Date.now() - S.lastHidden;
    if (bioOn() && away > 60000 && !$('#overlay-root').firstChild) await showLock();
    if (away > 60000) sync({ silent: true });
  });
  window.addEventListener('online', () => { flushQueue(); });
}

/* ───────────── Sinkronisasi ───────────── */
async function sync({ silent = false } = {}) {
  if (S.loading) return; S.loading = true; setSyncUi();
  try {
    const j = await api('bootstrap'); S.data = j; S.offline = false; S.syncedAt = new Date().toISOString();
    ls.set('zf_cache', JSON.stringify(j)); ls.set('zf_cache_at', S.syncedAt);
  } catch (e) {
    if (e instanceof ApiError && (e.code === 'AUTH' || e.code === 'LOCKED')) { ls.del('zf_pin'); S.pin = null; $('#app').hidden = true; S.loading = false; return showPinGate(); }
    S.offline = e instanceof NetError;
    if (!silent) toast(e instanceof NetError ? 'Tidak bisa terhubung. Menampilkan data terakhir.' : e.message, e instanceof NetError ? 'warn' : 'err');
  } finally { S.loading = false; setSyncUi(); render(); }
  if (!S.offline && S.queue.length) flushQueue();
}
function setSyncUi() {
  const el = $('#sync-state'); if (!el) return;
  const t = S.syncedAt ? new Date(S.syncedAt) : null; const hm = t ? `${pad(t.getHours())}.${pad(t.getMinutes())}` : '';
  el.innerHTML = S.loading ? '<span class="dot"></span> Menyinkronkan…' : S.offline ? `<span class="dot off"></span> Offline${hm ? ' · data ' + hm : ''}` : `<span class="dot"></span> Tersinkron${hm ? ' · ' + hm : ''}`;
  $('[data-act=refresh]').classList.toggle('spin', S.loading);
  const b = $('#banner'); const n = S.queue.length;
  b.hidden = !n; if (n) b.innerHTML = `<span>⏳ ${n} transaksi menunggu dikirim</span><button data-act="flush">Kirim sekarang</button>`;
}
let flushing = false;
async function flushQueue() {
  if (flushing || !S.queue.length || !S.pin) return; flushing = true; let sent = 0;
  try {
    while (S.queue.length) {
      const q = S.queue[0];
      try { await api(q.action, { rid: q.rid, data: q.data }); S.queue.shift(); saveQueue(); sent++; }
      catch (e) {
        if (e instanceof NetError) { S.offline = true; break; }
        S.queue.shift(); saveQueue(); toast(`Satu transaksi ditolak: ${e.message}`, 'err', 5000);
      }
    }
  } finally { flushing = false; }
  if (sent) { toast(`${sent} transaksi tertunda berhasil dikirim`); S.loading = false; await sync({ silent: true }); } else { setSyncUi(); render(); }
}

/* ───────────── Render ───────────── */
function render() {
  setSyncUi();
  $$('.nav-item').forEach((b) => b.setAttribute('aria-current', b.dataset.nav === S.view ? 'page' : 'false'));
  const v = $('#view');
  if (!S.data) { v.innerHTML = skeleton(); return; }
  const fn = { home: viewHome, history: viewHistory, stats: viewStats, accounts: viewAccounts }[S.view];
  const keep = document.activeElement && document.activeElement.id;
  v.innerHTML = fn(); v.style.animation = 'none'; void v.offsetWidth; v.style.animation = '';
  if (S.view === 'history') fillHistList();
  if (keep && $('#' + keep)) $('#' + keep).focus();
}
const skeleton = () => `<div class="skel" style="height:190px;border-radius:26px"></div><div class="skel" style="height:64px;margin-top:12px"></div><div class="skel" style="height:90px;margin-top:22px"></div><div class="skel" style="height:90px;margin-top:10px"></div><div class="skel" style="height:62px;margin-top:22px"></div><div class="skel" style="height:62px;margin-top:8px"></div>`;

const emptySvg = `<svg viewBox="0 0 160 120" fill="none"><defs><linearGradient id="eg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#4f6bff"/><stop offset=".6" stop-color="#8b5cf6"/><stop offset="1" stop-color="#22c7b8"/></linearGradient></defs>
<rect x="28" y="26" width="104" height="72" rx="16" fill="url(#eg)" opacity=".12"/><rect x="40" y="38" width="80" height="14" rx="7" fill="url(#eg)" opacity=".35"/><rect x="40" y="60" width="52" height="10" rx="5" fill="url(#eg)" opacity=".22"/><rect x="40" y="78" width="64" height="10" rx="5" fill="url(#eg)" opacity=".16"/>
<circle cx="122" cy="34" r="16" fill="url(#eg)"/><path d="M122 27v14M115 34h14" stroke="#fff" stroke-width="3" stroke-linecap="round"/></svg>`;
const empty = (title, text, cta = true) => `<div class="empty">${emptySvg}<h4>${esc(title)}</h4><p>${esc(text)}</p>${cta ? '<button class="btn primary" data-act="add">+ Tambah transaksi</button>' : ''}</div>`;

function periodBar() {
  const p = S.period, r = periodRange(p); const chips = [['day', 'Hari ini'], ['week', 'Minggu ini'], ['month', 'Bulan ini'], ['custom', 'Custom']];
  const nav = p.type !== 'custom' ? `<div class="period-nav"><button class="nav-arrow" data-act="shift" data-d="-1" aria-label="Periode sebelumnya">‹</button>
    <div style="text-align:center"><b>${esc(r.label)}</b><small>${esc(r.sub || ' ')}</small></div><button class="nav-arrow" data-act="shift" data-d="1" aria-label="Periode berikutnya" ${p.offset >= 0 ? 'disabled' : ''}>›</button></div>`
    : `<div class="period-nav"><div><b>${esc(r.label)}</b><small>${esc(r.sub)}</small></div><button class="chip" data-act="custom">Ubah</button></div>`;
  return `<div class="period" role="group" aria-label="Periode">${chips.map(([t, n]) => `<button class="chip" data-act="period" data-p="${t}" aria-pressed="${p.type === t}">${n}</button>`).join('')}</div>${nav}`;
}

function viewHome() {
  const rows = allTx(), r = periodRange(S.period), cur = summarize(inRange(rows, r.from, r.to));
  const total = S.data.accounts.reduce((s, a) => s + a.saldo, 0);
  const rate = cur.in > 0 ? Math.round((cur.net / cur.in) * 100) : null;
  const recent = rows.slice().sort(sortDesc).slice(0, 5);
  return `${periodBar()}
  <section class="hero" aria-label="Ringkasan periode">
    <div class="hero-label">Saldo bersih · ${esc(r.label)}</div><div class="hero-amount">${rp(cur.net)}</div>
    <div class="hero-row"><div class="hero-cell"><span>↓ Pemasukan</span><b>${rp(cur.in)}</b></div><div class="hero-cell"><span>↑ Pengeluaran</span><b>${rp(cur.out)}</b></div></div>
    ${rate !== null ? `<div style="margin-top:12px"><span class="pill">${rate >= 0 ? 'Sisa ' + rate + '% dari pemasukan' : 'Defisit ' + Math.abs(rate) + '% dari pemasukan'}</span></div>` : ''}
  </section>
  <button class="card total-card" data-nav="accounts" style="width:100%;text-align:left"><div><small>Total saldo semua akun</small><b>${rp(total)}</b></div><span class="chev">›</span></button>
  <div class="h2">Insight</div>${insightsHtml(rows, r, cur)}
  <div class="h2">Transaksi terbaru <button data-nav="history">Lihat semua</button></div>
  ${recent.length ? `<div class="list">${recent.map(txItem).join('')}</div>` : empty('Belum ada transaksi', 'Catat pengeluaran atau pemasukan pertamamu. Cukup beberapa ketukan.')}`;
}

function insightsHtml(rows, r, cur) {
  if (!cur.count) return `<div class="card" style="text-align:center;color:var(--ink-2)">Belum ada transaksi pada periode ini.</div>`;
  const out = [];
  if (cur.out > 0) {
    const [cat, v] = [...cur.byCat.entries()].sort((a, b) => b[1] - a[1])[0];
    out.push(['🏆', 'Kategori pengeluaran terbesar', esc(cat), `${rp(v)} · ${Math.round((v / cur.out) * 100)}% dari total pengeluaran`]);
    const el = elapsedDays(r);
    if (el > 0) out.push(['📅', 'Rata-rata pengeluaran harian', rp(cur.out / el), `dari ${el} hari berjalan`]);
    const [day, dv] = [...cur.byDay.entries()].sort((a, b) => b[1] - a[1])[0];
    out.push(['🔥', 'Hari paling boros', fmtD(day), `${rp(dv)} dalam sehari`]);
  }
  const pr = prevRange(r, S.period); const el = elapsedDays(r), len = diffDays(r.from, r.to) + 1;
  let pt = pr.to; if (el > 0 && el < len) { const cut = addDays(pr.from, el - 1); if (cut < pt) pt = cut; }
  const prev = summarize(inRange(rows, pr.from, pt));
  if (prev.out > 0 && cur.out >= 0) {
    const d = ((cur.out - prev.out) / prev.out) * 100, up = d > 0;
    const same = el < len ? ' pada rentang hari yang sama' : '';
    out.push([up ? '📈' : '📉', `Dibanding ${r.prevName}`, `<span class="${up ? 'up' : 'down'}">Pengeluaran ${up ? 'naik' : 'turun'} ${Math.abs(Math.round(d))}%</span>`, `${rp(cur.out)} vs ${rp(prev.out)}${same}`]);
  } else if (prev.out === 0) out.push(['📊', `Dibanding ${r.prevName}`, 'Belum ada data pembanding', 'Tidak ada pengeluaran tercatat pada periode sebelumnya.']);
  return `<div class="insights">${out.map(([i, s, b, p]) => `<div class="insight"><div class="ico">${i}</div><div><small>${s}</small><b>${b}</b><p>${p}</p></div></div>`).join('')}</div>`;
}

function txItem(t) {
  const inc = t.jenis === 'Pemasukan';
  const sub = [t.detail ? t.kategori : '', t.rincian, t.akun].filter(Boolean).join(' · ');
  return `<button class="tx" data-act="open-tx" data-row="${t.row ?? ''}" data-rid="${esc(t.rid || '')}"><div class="ico">${ICON[t.kategori] || '💸'}</div>
    <div class="mid"><div class="t">${esc(t.detail || t.kategori)}${t.pending ? '<span class="tag-pending">menunggu</span>' : ''}</div><div class="s">${esc(sub)}</div></div>
    <div class="amt ${inc ? 'in' : 'out'}">${inc ? '+' : '−'}${rp(t.nominal)}</div></button>`;
}

/* ───────────── Riwayat ───────────── */
function viewHistory() {
  const h = S.hist; const cats = [...new Set(L().kategori)];
  return `<div class="search"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
    <input id="h-q" type="search" placeholder="Cari catatan, kategori, akun…" value="${esc(h.q)}" autocomplete="off" aria-label="Cari transaksi"></div>
  <div class="filters"><button class="chip" data-act="hjenis" data-v="" aria-pressed="${h.jenis === ''}">Semua</button><button class="chip" data-act="hjenis" data-v="Pengeluaran" aria-pressed="${h.jenis === 'Pengeluaran'}">Pengeluaran</button>
    <button class="chip" data-act="hjenis" data-v="Pemasukan" aria-pressed="${h.jenis === 'Pemasukan'}">Pemasukan</button><button class="chip" data-act="hfilter" aria-pressed="${h.open || !!(h.kategori || h.from || h.to)}">Filter ▾</button></div>
  ${h.open || h.kategori || h.from || h.to ? `<div class="filter-box card"><div class="full"><label class="l" style="margin-top:0">Kategori</label><select class="field" id="h-kat"><option value="">Semua kategori</option>${cats.map((c) => `<option ${h.kategori === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></div>
    <div><label class="l">Dari tanggal</label><input class="field" type="date" id="h-from" value="${esc(h.from)}"></div><div><label class="l">Sampai</label><input class="field" type="date" id="h-to" value="${esc(h.to)}"></div>
    <button class="btn ghost full" data-act="hreset" style="height:46px">Reset filter</button></div>` : ''}
  <div id="hist-list"></div>`;
}
function fillHistList() {
  const h = S.hist, el = $('#hist-list'); if (!el) return;
  const q = h.q.trim().toLowerCase();
  let rows = allTx().filter((t) => (!h.jenis || t.jenis === h.jenis) && (!h.kategori || t.kategori === h.kategori) && (!h.from || t.date >= h.from) && (!h.to || t.date <= h.to)
    && (!q || [t.detail, t.kategori, t.rincian, t.akun, t.sumber, t.ket, String(t.nominal)].join(' ').toLowerCase().includes(q))).sort(sortDesc);
  if (!rows.length) { el.innerHTML = S.data.tx.length || S.queue.length ? empty('Tidak ada hasil', 'Coba kata kunci atau filter lain.', false) : empty('Belum ada transaksi', 'Transaksi yang kamu catat akan muncul di sini.'); return; }
  const total = rows.length; rows = rows.slice(0, h.limit);
  const groups = new Map(); rows.forEach((t) => { if (!groups.has(t.date)) groups.set(t.date, []); groups.get(t.date).push(t); });
  let html = '';
  for (const [d, list] of groups) {
    const net = list.reduce((s, t) => s + (t.jenis === 'Pemasukan' ? t.nominal : -t.nominal), 0);
    html += `<div class="group-h"><span>${esc(dayLabel(d))}</span><span>${net >= 0 ? '+' : ''}${rp(net)}</span></div><div class="list">${list.map(txItem).join('')}</div>`;
  }
  if (total > rows.length) html += `<button class="btn ghost" data-act="more" style="margin-top:16px">Muat lebih banyak (${total - rows.length})</button>`;
  el.innerHTML = html;
}

/* ───────────── Statistik & grafik ───────────── */
function niceMax(v) { if (v <= 0) return 1; const p = 10 ** Math.floor(Math.log10(v)); const m = v / p; return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * p; }
function barSvg(id, { labels, full, series, names, colors, H = 168 }) {
  const W = 340, pl = 38, pr = 4, pt = 8, pb = 22, iw = W - pl - pr, ih = H - pt - pb;
  const max = niceMax(Math.max(0, ...series.flat())), n = labels.length, gw = iw / n, ns = series.length, gap = 2;
  const bw = Math.max(3, Math.min(22, (gw * 0.72 - gap * (ns - 1)) / ns));
  S.chart[id] = { full, names, series };
  let g = `<defs>${colors.map((c, i) => `<linearGradient id="${id}-g${i}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c[0]}"/><stop offset="1" stop-color="${c[1]}"/></linearGradient>`).join('')}</defs>`;
  [0, 0.5, 1].forEach((f) => { const y = pt + ih - f * ih; g += `<line x1="${pl}" x2="${W - pr}" y1="${y}" y2="${y}" stroke="#eceffa" stroke-width="1"/><text x="${pl - 6}" y="${y + 3}" text-anchor="end">${compact(max * f)}</text>`; });
  const every = Math.ceil(n / 7);
  for (let i = 0; i < n; i++) {
    const x0 = pl + gw * i + (gw - (bw * ns + gap * (ns - 1))) / 2;
    for (let s = 0; s < ns; s++) {
      const v = series[s][i], h = v > 0 ? Math.max(2, (v / max) * ih) : 0;
      g += `<rect class="bar" data-bar="${id}" data-i="${i}" data-s="${s}" x="${x0 + s * (bw + gap)}" y="${pt + ih - h}" width="${bw}" height="${Math.max(h, 0)}" rx="3" fill="url(#${id}-g${s})"><title>${esc(full[i])}: ${rp(v)}</title></rect>`;
    }
    g += `<rect data-bar="${id}" data-i="${i}" x="${pl + gw * i}" y="${pt}" width="${gw}" height="${ih}" fill="transparent" style="cursor:pointer"/>`;
    if (i % every === 0) g += `<text x="${pl + gw * i + gw / 2}" y="${H - 6}" text-anchor="middle">${esc(labels[i])}</text>`;
  }
  return `<svg class="bars" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(names.join(' dan '))}">${g}</svg>`;
}
function donutSvg(parts, total) {
  const r = 46, c = 2 * Math.PI * r; let off = 0, g = '';
  parts.forEach((p) => { const len = (p.v / total) * c, gap = parts.length > 1 ? 2.5 : 0; g += `<circle cx="60" cy="60" r="${r}" fill="none" stroke="${p.color}" stroke-width="15" stroke-dasharray="${Math.max(0, len - gap)} ${c}" stroke-dashoffset="${-off}" transform="rotate(-90 60 60)" stroke-linecap="butt"/>`; off += len; });
  return `<svg viewBox="0 0 120 120" width="190" height="190" role="img" aria-label="Pengeluaran per kategori"><circle cx="60" cy="60" r="${r}" fill="none" stroke="#f1f3fb" stroke-width="15"/>${g}</svg>`;
}
function monthsBack(anchorIso, n) {
  const a = parse(anchorIso); const out = [];
  for (let i = n - 1; i >= 0; i--) { const d = new Date(a.getFullYear(), a.getMonth() - i, 1); out.push({ y: d.getFullYear(), m: d.getMonth(), key: `${d.getFullYear()}-${pad(d.getMonth() + 1)}` }); }
  return out;
}
function viewStats() {
  const rows = allTx(), r = periodRange(S.period), cur = summarize(inRange(rows, r.from, r.to)); S.chart = {};
  let html = periodBar();
  // 1) kategori
  html += `<div class="card chart-card"><div class="chart-head"><h4>Pengeluaran per kategori</h4></div>`;
  if (!cur.out) html += `<div class="empty" style="padding:18px 8px">${'<p style="margin:0">Belum ada pengeluaran pada periode ini.</p>'}</div>`;
  else {
    const sorted = [...cur.byCat.entries()].sort((a, b) => b[1] - a[1]); const top = sorted.slice(0, 6), rest = sorted.slice(6).reduce((s, x) => s + x[1], 0);
    const parts = top.map(([k, v], i) => ({ k, v, color: PALETTE[i] })); if (rest > 0) parts.push({ k: 'Kategori kecil lainnya', v: rest, color: PALETTE[6] });
    html += `<div class="donut-wrap">${donutSvg(parts, cur.out)}<div class="donut-center"><small>Total</small><b>${compact(cur.out)}</b></div></div>
    <div class="legend">${parts.map((p) => `<div class="legend-row"><i style="background:${p.color}"></i><span>${esc(p.k)}</span><em>${Math.round((p.v / cur.out) * 100)}%</em><b>${rp(p.v)}</b></div>`).join('')}</div>`;
  }
  html += `</div>`;
  // 2) tren
  const today = todayIso(), anchor = r.to > today && r.from <= today ? today : r.to;
  html += `<div class="h2">Tren pengeluaran</div><div class="card chart-card"><div class="chart-head"><h4>${S.trend === 'day' ? 'Harian' : '12 bulan terakhir'}</h4>
    <div class="mini-seg" role="group"><button data-act="trend" data-v="day" aria-pressed="${S.trend === 'day'}">Harian</button><button data-act="trend" data-v="month" aria-pressed="${S.trend === 'month'}">Bulanan</button></div></div>`;
  if (S.trend === 'day') {
    let from = r.from; const len = diffDays(r.from, r.to) + 1; if (len > 62) from = addDays(r.to, -61);
    const days = []; for (let d = from; d <= r.to; d = addDays(d, 1)) days.push(d);
    if (!cur.out) html += `<div class="empty" style="padding:18px 8px"><p style="margin:0">Belum ada pengeluaran pada periode ini.</p></div>`;
    else html += barSvg('trend', { labels: days.map((d) => String(parse(d).getDate())), full: days.map((d) => dayLabel(d)), series: [days.map((d) => cur.byDay.get(d) || 0)], names: ['Pengeluaran'], colors: [['#8b5cf6', '#4f6bff']] }) + `<div class="readout" id="ro-trend" aria-live="polite">Ketuk batang untuk melihat nilainya.</div>` + (len > 62 ? '<div class="readout">Menampilkan 62 hari terakhir dari rentang.</div>' : '');
  } else {
    const ms = monthsBack(anchor, 12), tot = ms.map((m) => summarize(inRange(rows.filter((t) => t.date.startsWith(m.key)), m.key + '-01', m.key + '-31')).out);
    if (!tot.some(Boolean)) html += `<div class="empty" style="padding:18px 8px"><p style="margin:0">Belum ada data pengeluaran.</p></div>`;
    else html += barSvg('trendm', { labels: ms.map((m) => MON[m.m]), full: ms.map((m) => `${MONTHS[m.m]} ${m.y}`), series: [tot], names: ['Pengeluaran'], colors: [['#8b5cf6', '#4f6bff']] }) + `<div class="readout" id="ro-trendm" aria-live="polite">Ketuk batang untuk melihat nilainya.</div>`;
  }
  html += `</div>`;
  // 3) pemasukan vs pengeluaran
  const ms = monthsBack(anchor, 6), sums = ms.map((m) => summarize(rows.filter((t) => t.date.startsWith(m.key))));
  html += `<div class="h2">Pemasukan vs pengeluaran</div><div class="card chart-card"><div class="chart-head"><h4>6 bulan terakhir</h4></div>`;
  if (!sums.some((s) => s.in || s.out)) html += `<div class="empty" style="padding:18px 8px"><p style="margin:0">Belum ada data untuk dibandingkan.</p></div>`;
  else html += `<div class="leg-inline"><span><i style="background:#14b8a6"></i>Pemasukan</span><span><i style="background:#8b5cf6"></i>Pengeluaran</span></div>` +
    barSvg('cmp', { labels: ms.map((m) => MON[m.m]), full: ms.map((m) => `${MONTHS[m.m]} ${m.y}`), series: [sums.map((s) => s.in), sums.map((s) => s.out)], names: ['Pemasukan', 'Pengeluaran'], colors: [['#22c7b8', '#14b8a6'], ['#8b5cf6', '#4f6bff']] }) +
    `<div class="readout" id="ro-cmp" aria-live="polite">Ketuk batang untuk melihat nilainya.</div>
    <div class="legend" style="margin-top:10px">${ms.map((m, i) => ({ m, s: sums[i] })).filter((x) => x.s.in || x.s.out).reverse().slice(0, 3).map(({ m, s }) => `<div class="legend-row"><span>${MONTHS[m.m]} ${m.y}</span><em>selisih</em><b class="${s.net >= 0 ? 'down' : 'up'}">${s.net >= 0 ? '+' : ''}${rp(s.net)}</b></div>`).join('')}</div>`;
  html += `</div>`;
  return html;
}

/* ───────────── Akun & pengaturan ───────────── */
function viewAccounts() {
  const total = S.data.accounts.reduce((s, a) => s + a.saldo, 0);
  const tfs = S.data.tf.filter((t) => t.date).slice().sort(sortDesc).slice(0, 8);
  return `<section class="hero"><div class="hero-label">Total saldo semua akun</div><div class="hero-amount">${rp(total)}</div><span class="pill">${S.data.accounts.length} akun · dari sheet “Saldo & Akun”</span></section>
  <button class="btn primary" data-act="add-tf" style="margin-top:14px">⇄ Transfer antar akun</button>
  <div class="h2">Saldo per akun</div><div class="list">${S.data.accounts.map((a) => `<div class="acc"><div class="ico">${ACC_ICON(a.nama)}</div><div class="mid"><div class="t">${esc(a.nama)}</div><div class="s">${esc(a.catatan || '')}</div></div><b>${rp(a.saldo)}</b></div>`).join('')}</div>
  <div class="h2">Transfer terakhir</div>
  ${tfs.length ? `<div class="list">${tfs.map((t) => `<button class="tx" data-act="open-tf" data-row="${t.row}"><div class="ico">⇄</div><div class="mid"><div class="t">${esc(t.dari)} → ${esc(t.ke)}</div><div class="s">${esc(fmtD(t.date))}${t.mutasi ? ' · ' + esc(t.mutasi) : ''}${t.ket ? ' · ' + esc(t.ket) : ''}</div></div><div class="amt out">${rp(t.nominal)}</div></button>`).join('')}</div>` : empty('Belum ada transfer', 'Catat top up e-wallet atau pindah dana antar akunmu.', false)}
  <div class="h2">Pengaturan</div><div class="card" id="settings">${settingsHtml()}</div>`;
}
function settingsHtml() {
  return `<div class="set-row"><div>Kunci biometrik<small id="bio-hint">Minta sidik jari / wajah saat aplikasi dibuka</small></div><button class="switch" role="switch" aria-checked="${bioOn()}" data-act="bio" aria-label="Kunci biometrik"></button></div>
  <div class="set-row"><div>Muat ulang data<small>Ambil data terbaru dari spreadsheet</small></div><button class="chip" data-act="refresh">Muat ulang</button></div>
  <div class="set-row"><div>Keluar dari HP ini<small>Hapus PIN & salinan data dari perangkat</small></div><button class="chip" data-act="logout" style="color:var(--rose)">Keluar</button></div>`;
}

/* ───────────── Form transaksi ───────────── */
const nominalHtml = (v) => `<label class="l" for="f-nom">Nominal</label><div class="amount" id="amt-box"><span>Rp</span><input id="f-nom" inputmode="numeric" autocomplete="off" placeholder="0" value="${v ? nf.format(v) : ''}" aria-label="Nominal dalam Rupiah"></div>
  <div class="quick">${[10000, 20000, 50000, 100000].map((n) => `<button type="button" data-q="${n}">+${n / 1000}rb</button>`).join('')}</div><div class="err-msg" id="e-nom" hidden></div>`;
const dateHtml = (v) => `<label class="l">Tanggal</label><div class="chips" id="date-chips"><button type="button" class="chip" data-d="0">Hari ini</button><button type="button" class="chip" data-d="-1">Kemarin</button></div>
  <input class="field" type="date" id="f-date" value="${esc(v)}" style="margin-top:8px" aria-label="Tanggal transaksi">`;
function bindNominal(root) {
  const inp = $('#f-nom', root);
  inp.addEventListener('input', () => { const d = inp.value.replace(/\D/g, '').slice(0, 13); inp.value = d ? nf.format(Number(d)) : ''; $('#amt-box', root).classList.remove('err'); $('#e-nom', root).hidden = true; });
  $$('[data-q]', root).forEach((b) => b.addEventListener('click', () => { const cur = Number(inp.value.replace(/\D/g, '') || 0) + Number(b.dataset.q); inp.value = nf.format(cur); haptic(8); }));
  return () => Number(inp.value.replace(/\D/g, '') || 0);
}
function bindDate(root, f) {
  const inp = $('#f-date', root);
  const paint = () => { $$('#date-chips .chip', root).forEach((c) => c.setAttribute('aria-pressed', String(addDays(todayIso(), Number(c.dataset.d)) === f.date))); inp.value = f.date; };
  $$('#date-chips .chip', root).forEach((c) => c.addEventListener('click', () => { f.date = addDays(todayIso(), Number(c.dataset.d)); paint(); }));
  inp.addEventListener('change', () => { f.date = inp.value || todayIso(); paint(); }); paint();
}
const chipsHtml = (items, sel, attr) => items.map((x) => `<button type="button" class="chip" ${attr}="${esc(x)}" aria-pressed="${x === sel}">${attr === 'data-cat' ? (ICON[x] || '•') + ' ' : ''}${esc(x)}</button>`).join('');

function openTxForm(edit) {
  const f = { jenis: edit ? edit.jenis : 'Pengeluaran', kategori: edit ? edit.kategori : '', akun: edit ? edit.akun : '', date: edit ? edit.date : todayIso(), rincian: edit ? edit.rincian : '' };
  const rows = allTx();
  const freq = (key, jenis) => { const m = new Map(); rows.filter((t) => !jenis || t.jenis === jenis).forEach((t) => m.set(t[key], (m.get(t[key]) || 0) + 1)); return m; };
  if (!f.akun) { const la = ls.get('zf_lastAkun'); f.akun = L().akun.includes(la) ? la : ([...freq('akun').entries()].sort((a, b) => b[1] - a[1])[0] || [L().akun[0]])[0]; }
  const cats = () => { const list = f.jenis === 'Pemasukan' ? L().kategoriMasuk : L().kategoriKeluar; const fr = freq('kategori', f.jenis); return list.slice().sort((a, b) => (fr.get(b) || 0) - (fr.get(a) || 0)); };
  const sugDetails = [...rows.filter((t) => t.detail).reduce((m, t) => m.set(t.detail, (m.get(t.detail) || 0) + 1), new Map()).entries()].sort((a, b) => b[1] - a[1]).slice(0, 80).map((x) => x[0]);
  const html = `<div class="sheet-title"><h3>${edit ? 'Ubah transaksi' : 'Tambah transaksi'}</h3><button class="close" data-act="close-sheet" aria-label="Tutup">✕</button></div>
  <div class="seg" role="group" aria-label="Jenis"><button type="button" class="out" data-j="Pengeluaran">Pengeluaran</button><button type="button" class="in" data-j="Pemasukan">Pemasukan</button></div>
  ${nominalHtml(edit ? edit.nominal : 0)}
  <label class="l">Kategori</label><div class="chips" id="cat-chips"></div><div class="err-msg" id="e-cat" hidden>Pilih satu kategori.</div>
  <label class="l">Akun</label><div class="chips" id="acc-chips">${chipsHtml(L().akun, f.akun, 'data-acc')}</div>
  ${dateHtml(f.date)}
  <label class="l" for="f-det">Catatan (opsional)</label><input class="field" id="f-det" list="dl-det" maxlength="120" placeholder="mis. Es kopi susu" autocomplete="off" value="${esc(edit ? edit.detail : '')}"><datalist id="dl-det">${sugDetails.map((d) => `<option value="${esc(d)}">`).join('')}</datalist>
  <details class="more"><summary>Opsi lain <span>▾</span></summary><label class="l" for="f-rin" style="margin-top:6px">Rincian</label><select class="field" id="f-rin"></select>
    <label class="l" for="f-src">Sumber / Tujuan</label><input class="field" id="f-src" maxlength="120" value="${esc(edit ? edit.sumber : '')}"><label class="l" for="f-ket">Keterangan</label><input class="field" id="f-ket" maxlength="160" value="${esc(edit ? edit.ket : '')}" style="margin-bottom:12px"></details>
  <button class="btn primary" id="f-save" style="margin-top:20px">${edit ? 'Simpan perubahan' : 'Simpan'}</button>`;
  openSheet(html, (root) => {
    const getNom = bindNominal(root); bindDate(root, f);
    const paintJ = () => { $$('.seg button', root).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.j === f.jenis))); };
    const paintCats = () => { if (f.kategori && !cats().includes(f.kategori)) f.kategori = ''; $('#cat-chips', root).innerHTML = cats().map((c) => `<button type="button" class="chip" data-cat="${esc(c)}" aria-pressed="${c === f.kategori}">${ICON[c] || '•'} ${esc(c)}</button>`).join(''); paintRin(); };
    const paintRin = () => { const sug = RINCIAN_MAP[f.kategori] || [], rest = L().rincian.filter((r) => !sug.includes(r)); if (f.rincian && !L().rincian.includes(f.rincian)) f.rincian = '';
      $('#f-rin', root).innerHTML = `<option value="">— tanpa rincian —</option>${sug.length ? `<optgroup label="Disarankan">${sug.filter((r) => L().rincian.includes(r)).map((r) => `<option ${f.rincian === r ? 'selected' : ''}>${esc(r)}</option>`).join('')}</optgroup>` : ''}<optgroup label="Semua rincian">${rest.map((r) => `<option ${f.rincian === r ? 'selected' : ''}>${esc(r)}</option>`).join('')}</optgroup>`; };
    paintJ(); paintCats();
    root.addEventListener('click', (e) => {
      const j = e.target.closest('[data-j]'); if (j) { f.jenis = j.dataset.j; paintJ(); paintCats(); return; }
      const c = e.target.closest('[data-cat]'); if (c) { f.kategori = c.dataset.cat; $('#e-cat', root).hidden = true; $$('#cat-chips .chip', root).forEach((x) => x.setAttribute('aria-pressed', String(x === c))); if (!RINCIAN_MAP[f.kategori] || !RINCIAN_MAP[f.kategori].includes(f.rincian)) f.rincian = ''; paintRin(); haptic(8); return; }
      const a = e.target.closest('[data-acc]'); if (a) { f.akun = a.dataset.acc; $$('#acc-chips .chip', root).forEach((x) => x.setAttribute('aria-pressed', String(x === a))); haptic(8); }
    });
    $('#f-rin', root).addEventListener('change', (e) => { f.rincian = e.target.value; });
    $('#f-det', root).addEventListener('change', (e) => {            // isi otomatis dari transaksi serupa
      const m = rows.filter((t) => t.detail && t.detail.toLowerCase() === e.target.value.trim().toLowerCase() && t.jenis === f.jenis).sort(sortDesc)[0];
      if (m && !f.kategori && cats().includes(m.kategori)) { f.kategori = m.kategori; f.rincian = m.rincian || ''; if (L().akun.includes(m.akun)) { f.akun = m.akun; $$('#acc-chips .chip', root).forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.acc === f.akun))); } paintCats(); }
    });
    const save = $('#f-save', root);
    save.addEventListener('click', async () => {
      const nominal = getNom(); let bad = false;
      if (!(nominal > 0)) { const b = $('#amt-box', root); b.classList.remove('err'); void b.offsetWidth; b.classList.add('err'); const e = $('#e-nom', root); e.textContent = 'Nominal wajib diisi dan harus lebih dari 0.'; e.hidden = false; $('#f-nom', root).focus(); bad = true; haptic([20, 30, 20]); }
      if (!f.kategori) { $('#e-cat', root).hidden = false; if (!bad) $('#cat-chips', root).scrollIntoView({ block: 'center', behavior: 'smooth' }); bad = true; }
      if (bad) return toast('Lengkapi dulu data yang wajib diisi.', 'err');
      const data = { jenis: f.jenis, kategori: f.kategori, akun: f.akun, date: f.date, nominal, detail: $('#f-det', root).value.trim(), rincian: f.rincian, sumber: $('#f-src', root).value.trim(), ket: $('#f-ket', root).value.trim() };
      await submitTx(save, data, edit);
    });
    setTimeout(() => { if (!edit) $('#f-nom', root).focus(); }, 320);
  });
}
function setBusy(btn, busy, label) { btn.disabled = busy; btn.innerHTML = busy ? '<span class="spinner"></span> Menyimpan…' : label; }
async function submitTx(btn, data, edit) {
  const label = btn.textContent; setBusy(btn, true);
  try {
    if (edit) { await api('updateTx', { row: edit.row, sig: { date: edit.date, nominal: edit.nominal, jenis: edit.jenis }, data }); toast('Perubahan tersimpan ke spreadsheet'); }
    else { const rid = uid(); const r = await api('addTx', { rid, data }); S.data.tx.push({ row: r.row, dateText: false, ...data }); toast(`Tersimpan · ${rp(data.nominal)} · ${data.kategori}`); }
    ls.set('zf_lastAkun', data.akun); haptic(15); closeSheet(); render(); sync({ silent: true });
  } catch (e) {
    if (e instanceof NetError && !edit) { S.queue.push({ rid: uid(), action: 'addTx', data }); saveQueue(); toast('Belum ada koneksi. Disimpan di HP dan dikirim otomatis nanti.', 'warn', 4500); closeSheet(); render(); }
    else { setBusy(btn, false, label); toast(e instanceof NetError ? 'Perlu koneksi internet untuk mengubah data.' : e.message, 'err', 4500); }
  }
}

/* ───────────── Form transfer ───────────── */
function openTfForm(edit) {
  const f = { dari: edit ? edit.dari : (ls.get('zf_tfFrom') && L().akun.includes(ls.get('zf_tfFrom')) ? ls.get('zf_tfFrom') : L().akun[0]), ke: edit ? edit.ke : '', date: edit ? edit.date : todayIso(), mutasi: edit ? edit.mutasi : '' };
  const html = `<div class="sheet-title"><h3>${edit ? 'Ubah transfer' : 'Transfer antar akun'}</h3><button class="close" data-act="close-sheet" aria-label="Tutup">✕</button></div>
  ${nominalHtml(edit ? edit.nominal : 0)}
  <label class="l">Dari akun</label><div class="chips" id="from-chips">${chipsHtml(L().akun, f.dari, 'data-from')}</div>
  <label class="l">Ke akun</label><div class="chips" id="to-chips">${chipsHtml(L().akun, f.ke, 'data-to')}</div><div class="err-msg" id="e-to" hidden></div>
  ${dateHtml(f.date)}
  <label class="l" for="f-mut">Jenis mutasi (opsional)</label><select class="field" id="f-mut"><option value="">— pilih —</option>${L().mutasi.map((m) => `<option ${f.mutasi === m ? 'selected' : ''}>${esc(m)}</option>`).join('')}${f.mutasi && !L().mutasi.includes(f.mutasi) ? `<option selected>${esc(f.mutasi)}</option>` : ''}</select>
  <label class="l" for="f-ket">Catatan (opsional)</label><input class="field" id="f-ket" maxlength="160" value="${esc(edit ? edit.ket : '')}">
  <button class="btn primary" id="f-save" style="margin-top:20px">${edit ? 'Simpan perubahan' : 'Simpan transfer'}</button>`;
  openSheet(html, (root) => {
    const getNom = bindNominal(root); bindDate(root, f);
    root.addEventListener('click', (e) => {
      const a = e.target.closest('[data-from]'), b = e.target.closest('[data-to]');
      if (a) { f.dari = a.dataset.from; $$('#from-chips .chip', root).forEach((x) => x.setAttribute('aria-pressed', String(x === a))); }
      if (b) { f.ke = b.dataset.to; $('#e-to', root).hidden = true; $$('#to-chips .chip', root).forEach((x) => x.setAttribute('aria-pressed', String(x === b))); }
    });
    const save = $('#f-save', root);
    save.addEventListener('click', async () => {
      const nominal = getNom(); let msg = '';
      if (!(nominal > 0)) { const bx = $('#amt-box', root); bx.classList.remove('err'); void bx.offsetWidth; bx.classList.add('err'); $('#e-nom', root).textContent = 'Nominal wajib diisi dan harus lebih dari 0.'; $('#e-nom', root).hidden = false; msg = 'Nominal wajib diisi.'; }
      else if (!f.ke) { $('#e-to', root).textContent = 'Pilih akun tujuan.'; $('#e-to', root).hidden = false; msg = 'Pilih akun tujuan.'; }
      else if (f.ke === f.dari) { $('#e-to', root).textContent = 'Akun asal dan tujuan tidak boleh sama.'; $('#e-to', root).hidden = false; msg = 'Akun asal dan tujuan sama.'; }
      if (msg) return toast(msg, 'err');
      const data = { dari: f.dari, ke: f.ke, date: f.date, nominal, mutasi: $('#f-mut', root).value, ket: $('#f-ket', root).value.trim() };
      const label = save.textContent; setBusy(save, true);
      try {
        if (edit) await api('updateTf', { row: edit.row, sig: { date: edit.date, nominal: edit.nominal, dari: edit.dari, ke: edit.ke }, data }); else await api('addTf', { rid: uid(), data });
        ls.set('zf_tfFrom', f.dari); toast(`Transfer tersimpan · ${rp(nominal)}`); haptic(15); closeSheet(); await sync({ silent: true });
      } catch (e) { setBusy(save, false, label); toast(e instanceof NetError ? 'Perlu koneksi internet untuk transfer.' : e.message, 'err', 4500); }
    });
    setTimeout(() => { if (!edit) $('#f-nom', root).focus(); }, 320);
  });
}

/* ───────────── Detail + hapus ───────────── */
function openDetail(kind, t) {
  const isTx = kind === 'tx', inc = isTx && t.jenis === 'Pemasukan';
  const kv = isTx ? [['Jenis', t.jenis], ['Kategori', t.kategori], ['Rincian', t.rincian], ['Akun', t.akun], ['Tanggal', fmtD(t.date)], ['Catatan', t.detail], ['Sumber / Tujuan', t.sumber], ['Keterangan', t.ket], ['Baris di sheet', t.row]]
    : [['Dari', t.dari], ['Ke', t.ke], ['Tanggal', fmtD(t.date)], ['Jenis mutasi', t.mutasi], ['Catatan', t.ket], ['Baris di sheet', t.row]];
  openSheet(`<div class="sheet-title"><h3>${isTx ? 'Detail transaksi' : 'Detail transfer'}</h3><button class="close" data-act="close-sheet" aria-label="Tutup">✕</button></div>
    <div style="font-size:34px;line-height:1" aria-hidden="true">${isTx ? ICON[t.kategori] || '💸' : '⇄'}</div>
    <div class="detail-amount" style="color:${inc ? 'var(--green)' : 'var(--ink)'}">${inc ? '+' : ''}${rp(t.nominal)}</div>
    ${t.dateText ? '<span class="tag-warn">Tanggal di sheet berupa teks. Simpan ulang untuk memperbaikinya.</span>' : ''}
    <div class="kv">${kv.filter((x) => x[1] !== '' && x[1] !== null && x[1] !== undefined).map(([k, v]) => `<div><span>${k}</span><b>${esc(v)}</b></div>`).join('')}</div>
    <div class="btn-row"><button class="btn ghost" id="d-edit">✎ Ubah</button><button class="btn danger" id="d-del">🗑 Hapus</button></div>`, (root) => {
    $('#d-edit', root).onclick = () => (isTx ? openTxForm(t) : openTfForm(t));
    $('#d-del', root).onclick = async () => {
      const ok = await confirmDialog({ title: isTx ? 'Hapus transaksi ini?' : 'Hapus transfer ini?', text: `${isTx ? (t.detail || t.kategori) : t.dari + ' → ' + t.ke} · ${rp(t.nominal)}. Isi baris ${t.row} di spreadsheet akan dikosongkan. Tindakan ini tidak bisa dibatalkan dari aplikasi.`, ok: 'Ya, hapus' });
      if (!ok) return; const b = $('#d-del', root); setBusy(b, true, '🗑 Hapus');
      try {
        await api(isTx ? 'deleteTx' : 'deleteTf', { row: t.row, sig: isTx ? { date: t.date, nominal: t.nominal, jenis: t.jenis } : { date: t.date, nominal: t.nominal, dari: t.dari, ke: t.ke } });
        const arr = isTx ? S.data.tx : S.data.tf; const i = arr.findIndex((x) => x.row === t.row); if (i > -1) arr.splice(i, 1);
        toast('Terhapus dari spreadsheet'); haptic(15); closeSheet(); render(); sync({ silent: true });
      } catch (e) { setBusy(b, false, '🗑 Hapus'); toast(e instanceof NetError ? 'Perlu koneksi internet untuk menghapus.' : e.message, 'err', 4500); }
    };
  });
}

/* ───────────── Event utama ───────────── */
document.addEventListener('click', async (e) => {
  const nav = e.target.closest('[data-nav]'); if (nav) { S.view = nav.dataset.nav; render(); window.scrollTo({ top: 0 }); return; }
  const bar = e.target.closest('[data-bar]');
  if (bar) { const c = S.chart[bar.dataset.bar]; if (c) { const i = +bar.dataset.i; const ro = $('#ro-' + bar.dataset.bar); if (ro) ro.innerHTML = `<b>${esc(c.full[i])}</b> — ` + c.names.map((n, s) => `${n}: ${rp(c.series[s][i])}`).join(' · '); } return; }
  const el = e.target.closest('[data-act]'); if (!el) return; const act = el.dataset.act;
  switch (act) {
    case 'add': if (!S.data) return toast('Tunggu sebentar, data sedang dimuat.', 'warn'); openTxForm(); break;
    case 'add-tf': openTfForm(); break;
    case 'refresh': sync(); break;
    case 'flush': flushQueue(); break;
    case 'close-sheet': closeSheet(); break;
    case 'period': if (el.dataset.p === 'custom') { customDialog(); break; } S.period = { type: el.dataset.p, offset: 0, from: S.period.from, to: S.period.to }; render(); break;
    case 'shift': S.period.offset = Math.min(0, S.period.offset + Number(el.dataset.d)); render(); break;
    case 'custom': customDialog(); break;
    case 'trend': S.trend = el.dataset.v; render(); break;
    case 'open-tx': { const t = el.dataset.rid ? allTx().find((x) => x.rid === el.dataset.rid) : S.data.tx.find((x) => x.row === Number(el.dataset.row)); if (t && !t.pending) openDetail('tx', t); else if (t) toast('Transaksi ini masih menunggu dikirim.', 'warn'); break; }
    case 'open-tf': { const t = S.data.tf.find((x) => x.row === Number(el.dataset.row)); if (t) openDetail('tf', t); break; }
    case 'hjenis': S.hist.jenis = el.dataset.v; S.hist.limit = 60; render(); break;
    case 'hfilter': S.hist.open = !S.hist.open; render(); break;
    case 'hreset': S.hist = { q: S.hist.q, jenis: '', kategori: '', from: '', to: '', open: false, limit: 60 }; render(); break;
    case 'more': S.hist.limit += 60; fillHistList(); break;
    case 'bio': toggleBio(el); break;
    case 'logout': { const ok = await confirmDialog({ title: 'Keluar dari HP ini?', text: 'PIN dan salinan data di HP ini dihapus. Data di spreadsheet tetap aman. Transaksi yang belum terkirim juga akan hilang.', ok: 'Keluar' }); if (ok) { ['zf_pin', 'zf_cache', 'zf_cache_at', 'zf_bio', 'zf_queue', 'zf_lastAkun', 'zf_tfFrom'].forEach(ls.del); location.reload(); } break; }
  }
});
document.addEventListener('input', (e) => {
  if (e.target.id === 'h-q') { S.hist.q = e.target.value; S.hist.limit = 60; fillHistList(); }
});
document.addEventListener('change', (e) => {
  const id = e.target.id; if (!['h-kat', 'h-from', 'h-to'].includes(id)) return;
  S.hist[{ 'h-kat': 'kategori', 'h-from': 'from', 'h-to': 'to' }[id]] = e.target.value; S.hist.limit = 60; fillHistList();
});
function customDialog() {
  const r = periodRange({ type: 'month', offset: 0 }); const from = S.period.from || r.from, to = S.period.to || r.to;
  openSheet(`<div class="sheet-title"><h3>Rentang tanggal</h3><button class="close" data-act="close-sheet" aria-label="Tutup">✕</button></div>
  <label class="l" for="c-from" style="margin-top:0">Dari</label><input class="field" type="date" id="c-from" value="${from}"><label class="l" for="c-to">Sampai</label><input class="field" type="date" id="c-to" value="${to}">
  <div class="err-msg" id="c-err" hidden>Tanggal akhir tidak boleh lebih awal dari tanggal awal.</div><button class="btn primary" id="c-ok" style="margin-top:20px">Terapkan</button>`, (root) => {
    $('#c-ok', root).onclick = () => { const a = $('#c-from', root).value, b = $('#c-to', root).value; if (!a || !b || b < a) return ($('#c-err', root).hidden = false); S.period = { type: 'custom', offset: 0, from: a, to: b }; closeSheet(); render(); };
  });
}
async function toggleBio(el) {
  if (bioOn()) { ls.del('zf_bio'); el.setAttribute('aria-checked', 'false'); return toast('Kunci biometrik dimatikan'); }
  if (!(await bioSupported())) return toast('HP ini belum mengaktifkan kunci layar / biometrik.', 'err', 4500);
  try { await bioEnable(); el.setAttribute('aria-checked', 'true'); toast('Kunci biometrik aktif'); } catch { toast('Pengaktifan dibatalkan.', 'warn'); }
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
