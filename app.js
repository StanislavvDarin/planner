'use strict';
/* =====================================================================
   Учебный планер. Весь код работает в браузере, сервера нет.
   Данные: localStorage (кэш) + Google Drive (скрытая папка приложения).
   ===================================================================== */

/* ---------- Конфигурация ---------- */
const CLIENT_ID = '427778180640-n28krbjd59qgqp5nskod3m0b1urqk5d6.apps.googleusercontent.com';
const SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
const DATA_NAME = 'planner-data.json';
const MAX_FILE = 100 * 1024 * 1024;
const APP_VERSION = '1.12';

/* ---------- Мелкие помощники ---------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseYmd = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const mondayOf = d => { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; };
const isoDow = d => ((d.getDay() + 6) % 7) + 1;
const lsGet = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* хранилище недоступно */ } };

const DAYS = ['Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота', 'Воскресенье'];
const MONTHS_NOM = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
const DAYS_SHORT = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const TYPES = { lecture: 'Лекция', practice: 'Практика', lab: 'Лабораторная', seminar: 'Семинар', other: 'Другое' };
const COLORS = ['#4f6bed', '#e8590c', '#2f9e44', '#ae3ec9', '#d6336c', '#0c8599', '#f08c00', '#5c7cfa', '#868e96'];
const fmtDate = d => `${d.getDate()} ${MONTHS[d.getMonth()]}`;
const fmtDateFull = s => { const d = parseYmd(s), y = d.getFullYear() !== new Date().getFullYear() ? ' ' + d.getFullYear() : ''; return `${DAYS_SHORT[isoDow(d) - 1]}, ${fmtDate(d)}${y}`; };
const fmtSize = b => b < 1024 ? b + ' Б' : b < 1048576 ? (b / 1024).toFixed(0) + ' КБ' : (b / 1048576).toFixed(1) + ' МБ';
const fmtTime = ts => { const d = new Date(ts); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };

const ICONS = {
  today: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  week: '<rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M9 4v16M15 4v16"/>',
  calendar: '<rect x="3.5" y="5" width="17" height="15" rx="3"/><path d="M8 3v4M16 3v4M3.5 10h17"/>',
  schedule: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
  tasks: '<path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/>',
  library: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/>',
  session: '<path d="M2.5 9.5L12 5l9.5 4.5L12 14z"/><path d="M6.5 11.8V16c0 1.4 2.6 2.8 5.5 2.8s5.5-1.4 5.5-2.8v-4.2M21.5 9.5V15"/>',
  settings: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>'
};
const TABS = [['today', 'Сегодня'], ['week', 'Неделя'], ['calendar', 'Календарь'], ['schedule', 'Расписание'], ['tasks', 'Задачи'], ['library', 'Материалы'], ['session', 'Сессия'], ['settings', 'Настройки']];
/* Локальные файлы для ссылок в меню хранятся в самом браузере (IndexedDB) — только на этом устройстве */
const idb = (() => {
  let db;
  const open = () => db || (db = new Promise((res, rej) => {
    const r = indexedDB.open('planner-local', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('f');
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  }));
  const tx = (mode, fn) => open().then(d => new Promise((res, rej) => { const t = d.transaction('f', mode), q = fn(t.objectStore('f')); t.oncomplete = () => res(q && q.result); t.onerror = () => rej(t.error); }));
  return { put: (k, v) => tx('readwrite', s => s.put(v, k)), get: k => tx('readonly', s => s.get(k)), del: k => tx('readwrite', s => s.delete(k)) };
})();
const guessMime = f => f.type || ({ pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', txt: 'text/plain', html: 'text/html' })[(f.name.split('.').pop() || '').toLowerCase()] || 'application/octet-stream';

/* значки для своих ссылок в меню */
const LINK_ICONS = {
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3.2 3 14.8 0 18M12 3c-3 3.2-3 14.8 0 18"/>',
  book: '<path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z"/><path d="M4 19V5M8 7h7"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/>',
  video: '<rect x="3" y="6" width="12" height="12" rx="2"/><path d="M15 10l6-3v10l-6-3"/>',
  chat: '<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  star: '<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/>',
  cap: '<path d="M2 9l10-5 10 5-10 5z"/><path d="M6 11.5V16c0 1.5 3 3 6 3s6-1.5 6-3v-4.5M22 9v6"/>',
  code: '<path d="M8 8l-4 4 4 4M16 8l4 4-4 4M14 5l-4 14"/>',
  cart: '<circle cx="9" cy="20" r="1.5"/><circle cx="18" cy="20" r="1.5"/><path d="M2 3h3l2.6 12.4a2 2 0 0 0 2 1.6h7.7a2 2 0 0 0 2-1.5L21 8H6"/>',
  music: '<path d="M9 18V6l11-2v12"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/>',
  cloud: '<path d="M7 18a5 5 0 1 1 .9-9.9A6 6 0 0 1 19.5 10 4 4 0 0 1 18 18z"/>',
  heart: '<path d="M12 20s-8-4.9-8-11a4.5 4.5 0 0 1 8-2.8A4.5 4.5 0 0 1 20 9c0 6.1-8 11-8 11z"/>'
};
const FLAG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 21V4M6 4h11l-2.5 4.5L17 13H6"/></svg>';
const ALERT = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7.5v5.5M12 16.5v.01"/></svg>';
const CHECKS = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7l3 3 5-6M4 17l3 3 5-6M15 8h5M15 18h5"/></svg>';
const CHECK = '<svg viewBox="0 0 24 24"><path d="M5 12l5 5L20 7"/></svg>';

/* ---------- Данные ---------- */
const COLLS = ['subjects', 'classes', 'tasks', 'files', 'library', 'links', 'exams', 'questions'];
const emptyState = () => ({ v: 1, settings: { start: '', firstWeek: 1, u: 0 }, subjects: [], classes: [], tasks: [], files: [], library: [], links: [], exams: [], questions: [] });
const LS_STATE = 'planner.state.v1', LS_META = 'planner.meta.v1', SS_TOKEN = 'planner.token';

let S = (() => { try { const j = JSON.parse(lsGet(LS_STATE)); if (j && j.v) return Object.assign(emptyState(), j); } catch (e) { /* пусто */ } return emptyState(); })();
let meta = (() => { try { return JSON.parse(lsGet(LS_META)) || {}; } catch (e) { return {}; } })();
const persist = () => lsSet(LS_STATE, JSON.stringify(S));
const saveMeta = () => lsSet(LS_META, JSON.stringify(meta));

const live = c => S[c].filter(x => !x.d);
const byId = (c, id) => S[c].find(x => x.id === id && !x.d);
function upsert(c, obj) { obj.u = Date.now(); const i = S[c].findIndex(x => x.id === obj.id); if (i < 0) S[c].push(obj); else S[c][i] = obj; return obj; }
function tomb(c, id, extra = {}) { const i = S[c].findIndex(x => x.id === id); if (i >= 0) S[c][i] = { id, d: true, u: Date.now(), ...extra }; }

/* Слияние двух состояний: побеждает запись с более поздним временем изменения (u). */
function mergeState(L, R) {
  let pushNeeded = false, pullChanged = false;
  for (const c of COLLS) {
    const lm = new Map((L[c] || []).map(x => [x.id, x]));
    const rm = new Map((R[c] || []).map(x => [x.id, x]));
    for (const [id, rx] of rm) { const lx = lm.get(id); if (!lx || (rx.u || 0) > (lx.u || 0)) { lm.set(id, rx); pullChanged = true; } }
    for (const [id, lx] of lm) { const rx = rm.get(id); if (!rx || (lx.u || 0) > (rx.u || 0)) pushNeeded = true; }
    L[c] = [...lm.values()].filter(x => !(x.d && !x.driveId && Date.now() - (x.u || 0) > 90 * 864e5));
  }
  const ru = (R.settings && R.settings.u) || 0, lu = L.settings.u || 0;
  if (ru > lu) { L.settings = R.settings; pullChanged = true; } else if (lu > ru) pushNeeded = true;
  return { pushNeeded, pullChanged };
}

/* ---------- Недели ---------- */
function weekInfo(date) {
  if (!S.settings.start) return null;
  const diff = Math.round((mondayOf(date) - mondayOf(parseYmd(S.settings.start))) / 604800000);
  const n = Number(S.settings.firstWeek || 1) + diff;
  return { n, odd: ((n % 2) + 2) % 2 === 1, before: diff < 0 };
}
function weekLabel(wi) {
  if (!wi) return 'Укажите дату начала семестра в настройках';
  if (wi.before) return 'До начала семестра';
  return `Неделя ${wi.n} · ${wi.odd ? 'нечётная' : 'чётная'}`;
}
const weekBadge = wi => wi && !wi.before ? `<span class="badge ${wi.odd ? 'odd' : 'even'}">${esc(weekLabel(wi))}</span>` : `<span>${esc(weekLabel(wi))}</span>`;
function classesOn(date) {
  const wi = weekInfo(date), dow = isoDow(date);
  return live('classes')
    .filter(c => c.date ? c.date === ymd(date) : c.day === dow && (!wi || wi.before || c.parity === 'all' || (c.parity === 'odd') === wi.odd))
    .sort((a, b) => a.start.localeCompare(b.start));
}

/* ---------- Состояние интерфейса ---------- */
const ui = {
  tab: lsGet('planner.tab') || 'today', wo: 0, mo: 0, md: null, tf: 'open', lq: '', ls: '',
  /* в расписании сразу показываем недели той же чётности, что и текущая */
  ex: lsGet('planner.exam') || null, qk: 'q', qf: 'all', pday: null, ppast: false,
  sp: (() => { const w = weekInfo(new Date()); return w && !w.before && !w.odd ? 'even' : 'odd'; })()
};
if (!TABS.some(t => t[0] === ui.tab)) ui.tab = 'today';
/* Вкладку «Сессия» можно скрыть в настройках; данные при этом сохраняются */
const sessionOn = () => S.settings.session !== false;
const visTabs = () => TABS.filter(t => t[0] !== 'session' || sessionOn());
let draft = { files: [], pending: [], removed: [] };

/* =====================================================================
   Google: вход и Drive
   ===================================================================== */
let token = null, tokenExp = 0, tokenClient = null, tokenPromise = null, cbRes = null, cbRej = null;
let dataFileId = lsGet('planner.dataFileId') || null;
let syncState = 'idle', syncErr = '', syncing = false, syncAgain = false, syncTimer = null;

try { const t = JSON.parse(localStorage.getItem(SS_TOKEN) || sessionStorage.getItem(SS_TOKEN)); if (t && t.exp > Date.now() + 60000) { token = t.t; tokenExp = t.exp; } } catch (e) { /* нет токена */ }

/* ---------- Мост к приложению Android ----------
   В приложении window.PlanerApp даёт токен Google через саму систему (без окон, если доступ уже разрешён),
   сохраняет и открывает файлы. На сайте моста нет, и всё идёт обычным путём. */
const APP = window.PlanerApp || null;
const appWait = new Map(); let appSeq = 0;
window.planerApp = {
  done(id, ok, val) { const w = appWait.get(id); if (!w) return; appWait.delete(id); if (ok) w.res(val); else w.rej(new Error(val || 'auth')); },
  /* системная кнопка «Назад»: закрыть картинку, окно, вернуться на «Сегодня» */
  back() {
    if (closeLight()) return true;
    if ($('#modal-root').firstChild) { closeModal(); return true; }
    if (ui.tab !== 'today') { ui.tab = 'today'; lsSet('planner.tab', 'today'); window.scrollTo(0, 0); render(); return true; }
    return false;
  }
};
const appCall = fn => new Promise((res, rej) => { const id = ++appSeq; appWait.set(id, { res, rej }); fn(id); });
async function appFile(blob, name, how) {
  const key = String(++appSeq), size = 393216;        // кратно 3: куски base64 можно склеивать
  APP.fileBegin(key);
  for (let i = 0; i < blob.size; i += size) {
    const part = await new Promise((r, j) => { const f = new FileReader(); f.onload = () => r(f.result.slice(f.result.indexOf(',') + 1)); f.onerror = () => j(f.error); f.readAsDataURL(blob.slice(i, i + size)); });
    APP.fileChunk(key, part);
  }
  APP.fileEnd(key, name || 'Файл', (blob.type || 'application/octet-stream').split(';')[0], how);
}
/* Скачать готовый файл: в браузере — обычная загрузка, в приложении — системное окно «Сохранить» */
function saveBlob(blob, name) {
  if (APP) return appFile(blob, name, 'save');
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}

function loadGis() {
  return new Promise((res, rej) => {
    if (window.google && google.accounts && google.accounts.oauth2) return res();
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client'; s.async = true;
    s.onload = () => res(); s.onerror = () => rej(new Error('Не удалось загрузить вход Google. Проверьте интернет.'));
    document.head.appendChild(s);
  });
}
/* ask — можно показать окно выбора аккаунта (только в приложении; в браузере окно решает сам Google) */
function getToken(ask) {
  if (token && Date.now() < tokenExp - 60000) return Promise.resolve(token);
  if (tokenPromise) return ask && APP ? tokenPromise.catch(() => getToken(true)) : tokenPromise;
  if (APP) {
    tokenPromise = appCall(id => APP.token(id, !!ask)).then(t => {
      token = t; tokenExp = Date.now() + 10 * 60000;    // срок знает система: чаще спрашиваем, она отдаёт свежий
      if (!meta.signedIn) { meta.signedIn = true; saveMeta(); }
      return t;
    }).finally(() => { tokenPromise = null; });
    return tokenPromise;
  }
  tokenPromise = (async () => {
    try {
      await loadGis();
      if (!tokenClient) {
        tokenClient = google.accounts.oauth2.initTokenClient({
          client_id: CLIENT_ID, scope: SCOPE,
          callback: r => {
            if (r.error) return cbRej && cbRej(new Error(r.error));
            token = r.access_token; tokenExp = Date.now() + (+r.expires_in || 3600) * 1000;
            try { localStorage.setItem(SS_TOKEN, JSON.stringify({ t: token, exp: tokenExp })); } catch (e) { /* ок */ }
            meta.signedIn = true; saveMeta();
            cbRes && cbRes(token);
          },
          error_callback: e => cbRej && cbRej(new Error((e && e.type) || 'popup_failed_to_open'))
        });
      }
      return await new Promise((res, rej) => { cbRes = res; cbRej = rej; tokenClient.requestAccessToken({ prompt: '' }); });
    } finally { tokenPromise = null; }
  })();
  return tokenPromise;
}
async function gfetch(url, opts = {}) {
  if (!meta.signedIn) throw new Error('auth');
  let t = await getToken();
  const go = () => fetch(url, { ...opts, headers: { ...(opts.headers || {}), Authorization: 'Bearer ' + t } });
  let r = await go();
  if (r.status === 401 && APP) { await appCall(id => APP.dropToken(id, t)); token = null; tokenExp = 0; t = await getToken(); r = await go(); }
  if (r.status === 401) { token = null; tokenExp = 0; try { localStorage.removeItem(SS_TOKEN); } catch (e) { /* ок */ } throw new Error('auth'); }
  if (!r.ok) throw new Error('Drive ' + r.status);
  return r;
}
function errText(e) {
  const m = (e && e.message) || String(e);
  if (m === 'auth' || /popup|access_denied|user_logged_out|interaction/i.test(m)) return 'Нужно войти в Google: нажмите «Синхронизировать» в настройках';
  if (m === 'Drive 404') return 'Файл не найден на Google Drive';
  if (m === 'Drive 403') return 'Google Drive отказал в доступе (проверьте разрешения)';
  if (/Failed to fetch|NetworkError|Load failed|^net$/i.test(m)) return 'Нет соединения с интернетом';
  return m;
}
async function multipart(metaObj, blob, mime) {
  const b = 'pl' + Math.random().toString(36).slice(2);
  const body = new Blob([`--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metaObj)}\r\n--${b}\r\nContent-Type: ${mime}\r\n\r\n`, blob, `\r\n--${b}--`]);
  const r = await gfetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id', {
    method: 'POST', headers: { 'Content-Type': 'multipart/related; boundary=' + b }, body
  });
  return r.json();
}
async function findDataFile() {
  if (dataFileId) return dataFileId;
  const q = encodeURIComponent(`name='${DATA_NAME}' and 'appDataFolder' in parents and trashed=false`);
  const r = await gfetch(`https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&q=${q}&fields=files(id)`);
  const j = await r.json();
  if (j.files && j.files.length) { dataFileId = j.files[0].id; lsSet('planner.dataFileId', dataFileId); }
  return dataFileId;
}

async function syncNow() {
  if (!meta.signedIn) return;
  if (syncing) { syncAgain = true; return; }
  syncing = true; syncState = 'busy'; renderSync();
  try {
    let id = await findDataFile(), remote = null;
    if (id) {
      try { remote = await (await gfetch(`https://www.googleapis.com/drive/v3/files/${id}?alt=media`)).json(); }
      catch (e) { if (e.message === 'Drive 404') { dataFileId = null; id = null; lsSet('planner.dataFileId', ''); } else throw e; }
    }
    if (remote && !remote.v) remote = null;
    let pull = false, push = !remote || meta.dirty;
    if (remote && remote.v) { const r = mergeState(S, remote); pull = r.pullChanged; push = push || r.pushNeeded; }
    if (push) {
      const json = JSON.stringify(S);
      if (id) await gfetch(`https://www.googleapis.com/upload/drive/v3/files/${id}?uploadType=media`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: json });
      else { const c = await multipart({ name: DATA_NAME, parents: ['appDataFolder'] }, new Blob([json], { type: 'application/json' }), 'application/json'); dataFileId = c.id; lsSet('planner.dataFileId', dataFileId); }
    }
    meta.dirty = false; meta.lastSync = Date.now(); saveMeta();
    persist();
    syncState = 'ok'; syncErr = '';
    await purgeDeletedFiles();
    if (pull) render(); else if (ui.tab === 'session') hydrateImgs();
  } catch (e) {
    syncState = 'err'; syncErr = errText(e);
  } finally {
    syncing = false; renderSync();
    if (ui.tab === 'settings') render();
    if (syncAgain) { syncAgain = false; scheduleSync(); }
  }
}
async function purgeDeletedFiles() {
  let changed = false;
  for (const f of S.files) {
    if (f.d && f.driveId) {
      try { await gfetch(`https://www.googleapis.com/drive/v3/files/${f.driveId}`, { method: 'DELETE' }); delete f.driveId; changed = true; }
      catch (e) { if (e.message === 'Drive 404') { delete f.driveId; changed = true; } }
    }
  }
  if (changed) persist();
}
function scheduleSync() {
  if (!meta.signedIn) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(syncNow, 1200);
}
function commit() { meta.dirty = true; saveMeta(); persist(); render(); scheduleSync(); }

async function uploadAndRecord(file) {
  if (!meta.signedIn) throw new Error('Чтобы прикреплять файлы, войдите в Google (Настройки → Google Drive)');
  if (file.size > MAX_FILE) throw new Error(`Файл «${file.name}» больше ${fmtSize(MAX_FILE)}`);
  const c = await multipart({ name: file.name, parents: ['appDataFolder'] }, file, file.type || 'application/octet-stream');
  const rec = { id: uid(), name: file.name, mime: file.type || '', size: file.size, driveId: c.id };
  upsert('files', rec);
  return rec;
}
function removeFile(fid) { const f = S.files.find(x => x.id === fid); if (f) tomb('files', fid, { driveId: f.driveId }); }

async function openFile(fid) {
  const f = byId('files', fid);
  if (!f) return toast('Файл не найден');
  const preview = /^(image\/|application\/pdf|text\/)/.test(f.mime || '');
  const w = preview && !APP ? window.open('', '_blank') : null;
  try {
    toast('Загрузка файла…');
    if (!meta.signedIn) throw new Error('auth');
    const blob = await (await gfetch(`https://www.googleapis.com/drive/v3/files/${f.driveId}?alt=media`)).blob();
    let type = f.mime || blob.type || 'application/octet-stream';
    if (/^text\//.test(type) && !/charset/i.test(type)) type += '; charset=utf-8';
    if (APP && !/^image\//.test(type)) return await appFile(new Blob([blob], { type }), f.name, 'open');
    const url = URL.createObjectURL(new Blob([blob], { type }));
    if (APP) return lightbox(url);
    if (w) w.location.href = url;
    else { const a = document.createElement('a'); a.href = url; a.download = f.name; document.body.appendChild(a); a.click(); a.remove(); }
    setTimeout(() => URL.revokeObjectURL(url), 120000);
  } catch (e) { if (w) w.close(); toast(errText(e)); }
}

/* =====================================================================
   Отрисовка
   ===================================================================== */
let toastTimer = null;
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 3600);
}
function syncInfo() {
  if (!meta.signedIn) return { cls: '', text: 'Данные только на этом устройстве' };
  if (syncState === 'busy') return { cls: 'st-busy', text: 'Синхронизация…' };
  if (syncState === 'err') return { cls: 'st-err', text: syncErr || 'Ошибка синхронизации' };
  if (meta.lastSync) return { cls: 'st-ok', text: 'Синхронизировано в ' + fmtTime(meta.lastSync) };
  return { cls: '', text: 'Вход выполнен' };
}
function renderSync() {
  const i = syncInfo();
  $('#sync').innerHTML = `<div class="${i.cls}">${esc(i.text)}</div>` +
    (meta.signedIn ? `<button class="btn small" style="margin-top:8px" data-act="syncNow">Синхронизировать</button>`
      : `<button class="btn small primary" style="margin-top:8px" data-act="signIn">Войти через Google</button>`);
}
function renderTabs() {
  $('#tabs').innerHTML = visTabs().map(([k, l]) =>
    `<button class="tab ${ui.tab === k ? 'on' : ''}" data-act="tab" data-v="${k}" aria-label="${l}" title="${l}" ${ui.tab === k ? 'aria-current="page"' : ''}><svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[k]}</svg><span>${l}</span></button>`).join('');
}
function linkIcon(l) {
  return l.glyph ? `<span class="gl">${esc(l.glyph)}</span>` : `<svg viewBox="0 0 24 24" aria-hidden="true">${LINK_ICONS[l.icon] || LINK_ICONS.link}</svg>`;
}
function renderLinks() {
  const ls = live('links').filter(l => !l.hidden).sort((x, y) => (x.n || 0) - (y.n || 0));
  const box = $('#navlinks');
  box.innerHTML = ls.map(l => `<a class="navlink" ${l.kind === 'file' ? `href="#" data-act="openLocal" data-id="${l.id}"` : `href="${esc(l.url)}" target="_blank" rel="noopener noreferrer"`} style="--c:${esc(l.color || '#6a55f2')}" title="${esc(l.title)}"><i class="lk">${linkIcon(l)}</i><span>${esc(l.title)}</span></a>`).join('');
  document.documentElement.classList.toggle('has-links', ls.length > 0);
}
function render() {
  if (!visTabs().some(t => t[0] === ui.tab)) ui.tab = 'today';
  ui.rd = ymd(new Date());
  renderTabs(); renderLinks();
  const views = { today: vToday, week: vWeek, calendar: vMonth, schedule: vSchedule, tasks: vTasks, library: vLibrary, session: vSession, settings: vSettings };
  $('#view').innerHTML = views[ui.tab]();
  if (ui.tab === 'session') hydrateImgs();
  renderSync();
}

const subj = id => byId('subjects', id);
const taskColor = t => t.kind === 'extra' ? (t.color || null) : (subj(t.subjectId) || {}).color || null;
const byDue = (a, b) => (a.due || '9').localeCompare(b.due || '9') || (b.priority || 0) - (a.priority || 0);

const CAL = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15" rx="3"/><path d="M8 3v4M16 3v4M3.5 10h17"/></svg>';
const EYE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';
const EYE_OFF = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 3l18 18"/><path d="M10.6 6.1A10 10 0 0 1 12 6c6.5 0 10 6 10 6a17 17 0 0 1-3.2 3.9M6.5 7.5A17 17 0 0 0 2 12s3.5 6 10 6c1.5 0 2.8-.3 4-.8"/><path d="M9.9 10a3 3 0 0 0 4.1 4.1"/></svg>';
const PEN = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4z"/><path d="M14 6l4 4"/></svg>';
const CLIP = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 11.5l-8.6 8.6a5 5 0 0 1-7.1-7.1l8.6-8.6a3.4 3.4 0 0 1 4.8 4.8l-8.6 8.6a1.7 1.7 0 0 1-2.4-2.4l7.9-7.9"/></svg>';
const CLOCK = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>';
const PIN = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 22s7-6.2 7-12a7 7 0 1 0-14 0c0 5.8 7 12 7 12z"/><circle cx="12" cy="10" r="2.5"/></svg>';
const plural = (n, a, b, c) => { const m = n % 100, k = n % 10; return n + ' ' + (m > 10 && m < 20 ? c : k === 1 ? a : k >= 2 && k <= 4 ? b : c); };
const isNow = c => { const n = new Date(), t = pad(n.getHours()) + ':' + pad(n.getMinutes()); return (c.date ? c.date === ymd(n) : isoDow(n) === c.day) && c.start <= t && t < c.end; };

/* Карточка пары. o.now — подсветить «идёт сейчас», o.hideParity — не показывать чётность */
function classHtml(c, o = {}) {
  const s = subj(c.subjectId);
  const tags = [`<span class="pill ty">${esc(TYPES[c.type] || 'Занятие')}</span>`];
  if (c.room) tags.push(`<span class="pill rm">${PIN}${esc(c.room)}</span>`);
  const badge = o.now ? '<span class="badge now">идёт сейчас</span>'
    : c.date ? `<span class="badge once">${o.showDate ? esc(fmtDate(parseYmd(c.date))) : 'разово'}</span>`
    : !o.hideParity && c.parity === 'odd' ? '<span class="badge odd">нечёт.</span>'
    : !o.hideParity && c.parity === 'even' ? '<span class="badge even">чёт.</span>' : '';
  if (o.date && c.subjectId) {
    const n = live('tasks').filter(t => !t.done && t.subjectId === c.subjectId && t.due === o.date).length;
    if (n) tags.push(`<span class="pill tk">${CHECK}${n}</span>`);
  }
  return `<div class="item cls ty-${esc(c.type)} ${o.now ? 'now' : ''} ${o.past ? 'past' : ''}" style="--c:${s ? esc(s.color) : '#888'}" data-act="${o.date ? 'classMenu' : 'editClass'}" data-id="${c.id}" ${o.date ? `data-date="${esc(o.date)}"` : ''}>
    <div class="time"><b>${esc(c.start)}</b><span>${esc(c.end)}</span></div>
    <div class="body"><div class="t">${esc(s ? s.name : 'Без предмета')}</div>
      <div class="tags">${tags.join('')}${badge}</div>${c.teacher ? `<div class="m">${esc(c.teacher)}</div>` : ''}</div></div>`;
}
function taskHtml(t, showDue = true) {
  const s = subj(t.subjectId), td = ymd(new Date());
  const od = !t.done && t.due && t.due < td;
  const parts = [];
  const tc = taskColor(t);
  parts.push(t.kind === 'extra' ? `<span class="mi sj">${tc ? `<span class="dot" style="background:${esc(tc)}"></span>` : ''}<span>Доп. задача</span></span>`
    : s ? `<span class="mi sj"><span class="dot" style="background:${esc(s.color)}"></span><span>${esc(s.name)}</span></span>`
    : `<span class="mi">Учёба</span>`);
  const subs = t.subs || [], sd = subs.filter(x => x.done).length;
  if (showDue && !t.due && !t.done) parts.push('<span class="mi nodate">Без срока</span>');
  if (subs.length) parts.push(`<span class="mi ${sd === subs.length ? 'ok' : ''}">${CHECKS}${sd}/${subs.length}</span>`);
  if (showDue && t.due) parts.push(`<span class="mi due ${od ? 'od' : !t.done && t.due === td ? 'td' : ''}">${CAL}${t.due === td ? 'Сегодня' : esc(fmtDateFull(t.due))}</span>`);
  const nf = (t.files || []).filter(f => byId('files', f)).length;
  if (nf) parts.push(`<span class="mi">${CLIP}${nf}</span>`);
  if (t.priority && !t.done) parts.push('<span class="mi imp">Важно</span>');
  return `<div class="item task ${t.done ? 'done' : ''} ${t.plan && !t.done ? 'planned' : ''} ${t.priority && !t.done ? 'imp' : ''} ${tc ? 'tc' : ''}" ${tc ? `style="--c:${esc(tc)}"` : ''}>
    <button class="chk" data-act="toggleTask" data-id="${t.id}" aria-label="${t.done ? 'Вернуть в работу' : 'Отметить выполненной'}">${t.done ? CHECK : ''}</button>
    <div class="body" data-act="editTask" data-id="${t.id}"><div class="t">${esc(t.title)}</div><div class="meta">${parts.join('')}</div>
    ${subs.length && !t.done ? `<div class="subs">${subs.map(x => `<div class="sub ${x.done ? 'done' : ''}"><button type="button" class="chk sm" data-act="toggleSub" data-id="${t.id}" data-sid="${x.id}" aria-label="${x.done ? 'Вернуть в работу' : 'Отметить выполненной'}">${x.done ? CHECK : ''}</button><span>${esc(x.text)}</span></div>`).join('')}</div>` : ''}</div>
    ${t.done ? '' : `<button type="button" class="ib plan ${t.plan ? 'on' : ''}" data-act="togglePlan" data-id="${t.id}" aria-pressed="${!!t.plan}" aria-label="${t.plan ? 'Убрать из «К выполнению»' : 'Добавить в «К выполнению»'}" title="${t.plan ? 'Убрать из «К выполнению»' : 'К выполнению'}">${FLAG}</button>`}</div>`;
}
function onboarding() {
  if (S.settings.start && live('classes').length) return '';
  return `<div class="hint"><b>С чего начать</b>1. В настройках укажите дату начала семестра и номер первой недели.<br>2. Добавьте пары в расписание — укажите, на каких неделях они проходят.<br>3. Добавляйте задачи и учебные материалы.
    <div style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap"><button class="btn small" data-act="tab" data-v="settings">Настройки</button><button class="btn small" data-act="newClass">Добавить пару</button></div></div>`;
}

const toMin = s => { const [h, m] = s.split(':').map(Number); return h * 60 + m; };
const fmtDur = m => m < 60 ? `${m} мин` : `${Math.floor(m / 60)} ч${m % 60 ? ' ' + (m % 60) + ' мин' : ''}`;
function heroHtml(cl, now) {
  const nm = now.getHours() * 60 + now.getMinutes(), td = ymd(now);
  if (!S.settings.start) return '';
  if (!cl.length) return `<div class="hero calm"><div class="hero-k">Сегодня</div><div class="hero-t">Пар нет — свободный день</div></div>`;
  const cur = cl.find(c => toMin(c.start) <= nm && nm < toMin(c.end)), nxt = cl.find(c => toMin(c.start) > nm);
  if (!cur && !nxt) return `<div class="hero calm"><div class="hero-k">Сегодня</div><div class="hero-t">Пары закончились</div>
    <div class="hero-m"><span>${plural(cl.length, 'пара', 'пары', 'пар')} позади · ${esc(cl[0].start)}–${esc(cl[cl.length - 1].end)}</span></div></div>`;
  const c = cur || nxt, s = subj(c.subjectId), name = s ? s.name : 'Пара';
  const k = cur ? `<i class="pulse"></i>Идёт сейчас · ещё ${fmtDur(toMin(c.end) - nm)}` : `Следующая · через ${fmtDur(toMin(c.start) - nm)}`;
  const pr = cur ? Math.round((nm - toMin(c.start)) / (toMin(c.end) - toMin(c.start)) * 100) : 0;
  const after = cur && nxt ? (() => { const ns = subj(nxt.subjectId); return `<div class="hero-n">Дальше в ${esc(nxt.start)} — ${esc(ns ? ns.name : 'пара')}${nxt.room ? ', ' + esc(nxt.room) : ''}</div>`; })() : '';
  return `<div class="hero" style="--c:${s ? esc(s.color) : '#6a55f2'}" data-act="classMenu" data-id="${c.id}" data-date="${td}">
    <div class="hero-k">${k}</div><div class="hero-t">${esc(name)}</div>
    <div class="hero-m"><span>${CLOCK}${esc(c.start)}–${esc(c.end)}</span><span>${esc(TYPES[c.type] || 'Занятие')}</span>${c.room ? `<span>${PIN}${esc(c.room)}</span>` : ''}</div>
    ${cur ? `<div class="bar"><i style="width:${pr}%"></i></div>` : ''}${after}</div>`;
}
/* С какого времени «Сегодня» показывает пары завтра ('' — выключено, по умолчанию 20:00) */
const tomorrowAfter = () => S.settings.tomorrowAfter === undefined ? '20:00' : (S.settings.tomorrowAfter || '');
function heroTomorrow(cl, tm) {
  const d = ymd(tm), title = `${DAYS[isoDow(tm) - 1]}, ${fmtDate(tm)}`;
  if (!cl.length) return `<div class="hero calm"><div class="hero-k">Завтра · ${esc(title)}</div><div class="hero-t">Пар нет — свободный день</div></div>`;
  const c = cl[0], s = subj(c.subjectId);
  return `<div class="hero" style="--c:${s ? esc(s.color) : '#6a55f2'}" data-act="classMenu" data-id="${c.id}" data-date="${d}">
    <div class="hero-k">Завтра · первая пара в ${esc(c.start)}</div><div class="hero-t">${esc(s ? s.name : 'Пара')}</div>
    <div class="hero-m"><span>${CLOCK}${esc(c.start)}–${esc(c.end)}</span><span>${esc(TYPES[c.type] || 'Занятие')}</span>${c.room ? `<span>${PIN}${esc(c.room)}</span>` : ''}</div>
    <div class="hero-n">Всего завтра: ${plural(cl.length, 'пара', 'пары', 'пар')} · до ${esc(cl[cl.length - 1].end)}</div></div>`;
}
function vToday() {
  const now = new Date(), td = ymd(now), wi = weekInfo(now), cl = classesOn(now), nm = now.getHours() * 60 + now.getMinutes();
  const open = live('tasks').filter(t => !t.done);
  const plan = open.filter(t => t.plan).sort((a, b) => (b.priority || 0) - (a.priority || 0) || (a.due || '9').localeCompare(b.due || '9') || (a.planAt || 0) - (b.planAt || 0));
  const overdue = open.filter(t => t.due && t.due < td).sort(byDue);
  const tod = live('tasks').filter(t => t.due === td).sort((a, b) => (a.done - b.done) || byDue(a, b));
  const nodate = open.filter(t => !t.due).sort((a, b) => (b.priority || 0) - (a.priority || 0) || (a.created || 0) - (b.created || 0));
  const soonEnd = ymd(addDays(now, 7));
  const soon = open.filter(t => !t.plan && t.due > td && t.due <= soonEnd).sort(byDue);
  const overdueAll = open.filter(t => t.due && t.due < td).length;
  const left = cl.filter(c => toMin(c.end) > nm).length, todOpen = live('tasks').filter(t => t.due === td && !t.done).length;
  const ta = tomorrowAfter(), tm = addDays(now, 1), useTom = !!ta && nm >= toMin(ta) && !!S.settings.start, clT = useTom ? classesOn(tm) : [];
  const hr = now.getHours(), greet = hr < 5 ? 'Доброй ночи' : hr < 12 ? 'Доброе утро' : hr < 18 ? 'Добрый день' : 'Добрый вечер';
  const cnt = n => n ? `<span class="cnt">${n}</span>` : '';
  return `<div class="head"><div><div class="kicker">${greet}</div><h1>${DAYS[isoDow(now) - 1]}, ${fmtDate(now)}</h1><div class="sub">${weekBadge(wi)}</div></div>
    <div class="actions"><button class="btn primary" data-act="newTask">+ Задача</button></div></div>
    ${onboarding()}
    ${useTom ? heroTomorrow(clT, tm) : heroHtml(cl, now)}
    <div class="stats"><div class="stat s1"><i class="si">${CLOCK}</i><div><b>${useTom ? clT.length : cl.length ? left : 0}</b><span>${useTom ? plural(clT.length, 'пара', 'пары', 'пар').replace(/^\d+ /, '') + ' завтра' : cl.length ? 'пар осталось' : 'пар нет'}</span></div></div>
      <div class="stat s2"><i class="si">${CHECKS}</i><div><b>${todOpen}</b><span>задач на сегодня</span></div></div>
      <div class="stat s3 ${overdueAll ? 'bad' : ''}"><i class="si">${ALERT}</i><div><b>${overdueAll}</b><span>просрочено</span></div></div></div>
    <div class="today-grid"><div>
    ${useTom ? `<div class="card"><h2>Пары завтра · ${esc(DAYS[isoDow(tm) - 1])}, ${esc(fmtDate(tm))}${cnt(clT.length)}</h2>${clT.length ? clT.map(c => classHtml(c, { date: ymd(tm) })).join('') : '<div class="empty">Завтра пар нет.</div>'}</div>`
    : `<div class="card"><h2>Пары сегодня${cnt(cl.length)}</h2>${cl.length ? cl.map(c => classHtml(c, { now: isNow(c), past: toMin(c.end) <= nm, date: td })).join('') : '<div class="empty">Пар нет.</div>'}</div>`}</div><div>
    ${plan.length ? `<div class="card plan-card"><h2>К выполнению${cnt(plan.length)}</h2>${plan.map(t => taskHtml(t)).join('')}</div>` : ''}
    ${overdue.length ? `<div class="card"><h2>Просрочено${cnt(overdue.length)}</h2>${overdue.map(t => taskHtml(t)).join('')}</div>` : ''}
    <div class="card"><h2>Задачи на сегодня${cnt(tod.filter(t => !t.done).length)}</h2>${tod.length ? tod.map(t => taskHtml(t, false)).join('') : '<div class="empty">На сегодня задач нет.</div>'}</div>
    ${soon.length ? `<div class="card"><h2>Ближайшие 7 дней${cnt(soon.length)}</h2>${soon.map(t => taskHtml(t)).join('')}</div>` : ''}
    ${nodate.length ? `<div class="card"><h2>Без срока${cnt(nodate.length)}</h2>${nodate.slice(0, 6).map(t => taskHtml(t, false)).join('')}${nodate.length > 6 ? `<button type="button" class="btn small more" data-act="allNoDate">Все задачи без срока (${nodate.length})</button>` : ''}</div>` : ''}</div></div>`;
}

function vMonth() {
  const today = new Date(), td = ymd(today);
  const first = new Date(today.getFullYear(), today.getMonth() + ui.mo, 1), mi = first.getMonth();
  const gridStart = mondayOf(first), last = new Date(first.getFullYear(), mi + 1, 0);
  const weeks = Math.ceil(((last - gridStart) / 864e5 + 1) / 7);
  const sel = ui.md && parseYmd(ui.md).getMonth() === mi && parseYmd(ui.md).getFullYear() === first.getFullYear() ? ui.md
    : (td.slice(0, 7) === ymd(first).slice(0, 7) ? td : ymd(first));
  const tasks = live('tasks'), byDay = {};
  tasks.forEach(t => { if (t.due) (byDay[t.due] = byDay[t.due] || []).push(t); });
  const onceBy = {};
  live('classes').filter(c => c.date).sort((x, y) => x.start.localeCompare(y.start)).forEach(c => (onceBy[c.date] = onceBy[c.date] || []).push(c));
  const cells = [];
  for (let i = 0; i < weeks * 7; i++) {
    const d = addDays(gridStart, i), k = ymd(d), all = (byDay[k] || []).sort((x, y) => (x.done - y.done) || byDue(x, y));
    const oc = onceBy[k] || [], open = all.filter(t => !t.done), n = open.length + oc.length, over = open.length && k < td;
    const items = [...oc.map(c => { const s = subj(c.subjectId);
      return { cls: 'once', c: s ? s.color : '#868e96', html: `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>${esc(c.start)} ${esc(s ? s.name : 'Пара')}`, dot: true }; }),
      ...all.map(t => ({ cls: t.done ? 'done' : '', c: taskColor(t) || '#868e96', html: esc(t.title), dot: !t.done }))];
    const chips = items.slice(0, 3).map(x => `<span class="cal-t ${x.cls}" style="--c:${esc(x.c)}">${x.html}</span>`).join('');
    const more = items.length > 3 ? `<span class="cal-more">+${items.length - 3}</span>` : '';
    const dots = items.filter(x => x.dot).slice(0, 4).map(x => `<i class="${x.cls}" style="--c:${esc(x.c)}"></i>`).join('');
    cells.push(`<button type="button" class="cal-c ${d.getMonth() !== mi ? 'out' : ''} ${k === td ? 'today' : ''} ${k === sel ? 'sel' : ''} ${over ? 'over' : ''}" data-lv="${Math.min(n, 4)}" data-act="calDay" data-date="${k}" aria-label="${esc(fmtDate(d))}${n ? ', событий: ' + n : ''}">
      <span class="cal-n">${d.getDate()}</span>${n ? `<span class="cal-cnt">${n}</span>` : ''}
      <span class="cal-dots">${dots}</span><span class="cal-list">${chips}${more}</span></button>`);
  }
  const sd = parseYmd(sel), wi = weekInfo(sd), cl = classesOn(sd);
  const sts = (byDay[sel] || []).sort((x, y) => (x.done - y.done) || byDue(x, y));
  const openAll = tasks.filter(t => !t.done && t.due && t.due.slice(0, 7) === ymd(first).slice(0, 7)).length;
  return `<div class="head"><div><h1>Календарь</h1></div><div class="actions"><button class="btn primary" data-act="newTaskOn" data-date="${sel}">+ Задача</button></div></div>
    <div class="weeknav"><div class="lbl">${MONTHS_NOM[mi]} ${first.getFullYear()}<small>${openAll ? 'невыполненных задач: ' + openAll : 'задач на месяц нет'}</small></div>
      <div class="pager"><button class="btn" data-act="monthGo" data-v="-1" aria-label="Предыдущий месяц">‹</button>
      <label class="btn datebtn" data-act="pickDate" title="Перейти к дате" aria-label="Перейти к дате">${CAL}<input type="date" data-change="monthDate" value="${sel}"></label>
      <button class="btn" data-act="monthGo" data-v="1" aria-label="Следующий месяц">›</button></div>
      ${ui.mo ? '<button class="btn go-now" data-act="monthGo" data-v="0">Сегодня</button>' : ''}</div>
    <div class="cal"><div class="cal-h">${DAYS_SHORT.map(x => `<span>${x}</span>`).join('')}</div><div class="cal-g">${cells.join('')}</div></div>
    <div class="cal-legend"><span>Событий в день:</span><i data-lv="1"></i>1<i data-lv="2"></i>2<i data-lv="3"></i>3<i data-lv="4"></i>4+<i class="ov"></i>просрочено<span class="lg-once"><i class="ring"></i>разовое занятие</span></div>
    <div class="card cal-day"><div class="cal-dh"><div><h2 style="margin:0">${DAYS[isoDow(sd) - 1]}, ${esc(fmtDate(sd))}</h2><div class="m" style="color:var(--muted);font-size:13px">${esc(weekLabel(wi))}</div></div>
      <div class="btnrow" style="margin:0"><button class="btn small" data-act="newClassOn" data-date="${sel}">+ Пара</button><button class="btn small primary" data-act="newTaskOn" data-date="${sel}">+ Задача</button></div></div>
      ${cl.length ? cl.map(c => classHtml(c, { date: sel })).join('') : ''}
      ${sts.length ? sts.map(t => taskHtml(t, false)).join('') : ''}
      ${!cl.length && !sts.length ? '<div class="empty">В этот день пар и задач нет.</div>' : ''}</div>`;
}

function vWeek() {
  const today = new Date(), td = ymd(today), base = addDays(mondayOf(today), 7 * ui.wo), wi = weekInfo(base);
  const days = [...Array(7)].map((_, i) => addDays(base, i));
  const tasks = live('tasks');
  return `<div class="head"><div><h1>Неделя</h1></div><div class="actions"><button class="btn primary" data-act="newTask">+ Задача</button></div></div>
    <div class="weeknav"><div class="lbl">${esc(fmtDate(base))} – ${esc(fmtDate(days[6]))}<small>${weekBadge(wi)}</small></div>
      <div class="pager"><button class="btn" data-act="weekGo" data-v="-1" aria-label="Предыдущая неделя">‹</button>
      <label class="btn datebtn" data-act="pickDate" title="Перейти к дате" aria-label="Перейти к дате">${CAL}<input type="date" data-change="weekDate" value="${ymd(base)}"></label>
      <button class="btn" data-act="weekGo" data-v="1" aria-label="Следующая неделя">›</button></div>
      ${ui.wo ? '<button class="btn go-now" data-act="weekGo" data-v="0">Текущая</button>' : ''}</div>
    <div class="days">${days.map(d => {
      const k = ymd(d), cl = classesOn(d), ts = tasks.filter(t => t.due === k).sort((a, b) => (a.done - b.done) || byDue(a, b));
      return `<section class="day ${k === td ? 'today' : ''}"><h3>${DAYS[isoDow(d) - 1]}<small>${esc(fmtDate(d))}</small></h3>
        ${cl.map(c => classHtml(c, { date: k })).join('')}${ts.map(t => taskHtml(t, false)).join('')}
        ${!cl.length && !ts.length ? '<div class="empty">Свободно</div>' : ''}</section>`;
    }).join('')}</div>`;
}

function vSchedule() {
  const cur = weekInfo(new Date()), curP = cur && !cur.before ? (cur.odd ? 'odd' : 'even') : null;
  const f = ui.sp, shown = live('classes').filter(c => !c.date && (c.parity === 'all' || c.parity === f));
  const seg = [['odd', 'Нечётные недели'], ['even', 'Чётные недели']].map(([k, l]) =>
    `<button class="segb ${f === k ? 'on' : ''}" data-act="setSP" data-v="${k}">${l}${curP === k ? '<i class="now-dot" title="Сейчас эта неделя"></i>' : ''}</button>`).join('');
  const todayDow = isoDow(new Date());
  let body = '';
  for (let d = 1; d <= 7; d++) {
    const list = shown.filter(c => c.day === d).sort((a, b) => a.start.localeCompare(b.start));
    if (d === 7 && !list.length) continue;
    body += `<section class="dayc ${d === todayDow ? 'is-today' : ''} ${list.length ? '' : 'is-free'}">
      <h3><span>${DAYS[d - 1]}${d === todayDow ? '<em class="badge">сегодня</em>' : ''}</span><small>${list.length ? plural(list.length, 'пара', 'пары', 'пар') : ''}</small></h3>
      ${list.length ? list.map(c => classHtml(c, { hideParity: true })).join('') : '<div class="free">Занятий нет</div>'}</section>`;
  }
  const total = shown.length, td = ymd(new Date());
  const once = live('classes').filter(c => c.date).sort((x, y) => x.date.localeCompare(y.date) || x.start.localeCompare(y.start));
  const upc = once.filter(c => c.date >= td), old = once.filter(c => c.date < td).slice(-6);
  const grp = list => { const m = {}; list.forEach(c => (m[c.date] = m[c.date] || []).push(c)); return Object.entries(m).map(([d, cs]) => { const dd = parseYmd(d);
    return `<section class="dayc ${d === td ? 'is-today' : ''}"><h3><span>${DAYS[isoDow(dd) - 1]}, ${esc(fmtDate(dd))}${d === td ? '<em class="badge">сегодня</em>' : ''}</span></h3>${cs.map(c => classHtml(c, { hideParity: true, past: d < td })).join('')}</section>`; }).join(''); };
  const onceHtml = once.length ? `<h2 class="sec">Разовые занятия</h2>${upc.length ? `<div class="sched">${grp(upc)}</div>` : '<div class="empty" style="margin-bottom:12px">Ближайших разовых занятий нет.</div>'}
    ${old.length ? `<details class="old"><summary>Прошедшие (${old.length})</summary><div class="sched">${grp(old)}</div></details>` : ''}` : '';
  return `<div class="head"><div><h1>Расписание</h1><div class="sub">${weekBadge(cur)}${total ? '<span>' + plural(total, 'пара', 'пары', 'пар') + ' на ' + (f === 'odd' ? 'нечётной' : 'чётной') + ' неделе</span>' : ''}</div></div>
    <div class="actions"><button class="btn" data-act="subjects">Предметы</button><button class="btn primary" data-act="newClass">+ Пара</button></div></div>
    <div class="seg2" role="tablist">${seg}</div>
    ${total ? `<div class="sched">${body}</div>` : '<div class="card"><div class="empty">Регулярных пар на этой неделе нет. Нажмите «+ Пара», чтобы добавить.</div></div>'}
    ${onceHtml}`;
}

function vTasks() {
  const f = ui.tf, all = live('tasks');
  let list = all.filter(t => f === 'open' ? !t.done : f === 'done' ? t.done : f === 'nodate' ? (!t.done && !t.due) : f === 'plan' ? (!t.done && t.plan) : (!t.done && t.kind === f));
  list = f === 'done' ? list.sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0)) : list.sort(byDue);
  const chips = [['open', 'Все активные'], ['study', 'Учёба'], ['extra', 'Дополнительные'], ['plan', 'К выполнению'], ['nodate', 'Без срока'], ['done', 'Выполненные']]
    .map(([k, l]) => `<button class="chip ${f === k ? 'on' : ''}" data-act="setTF" data-v="${k}">${l}</button>`).join('');
  return `<div class="head"><div><h1>Задачи</h1></div><div class="actions"><button class="btn primary" data-act="newTask">+ Задача</button></div></div>
    <div class="chips">${chips}</div>
    <div class="card">${list.length ? list.map(t => taskHtml(t)).join('') : '<div class="empty">Здесь пока пусто.</div>'}</div>`;
}

function libList() {
  const q = ui.lq.trim().toLowerCase();
  const list = live('library').filter(x => (!ui.ls || x.subjectId === ui.ls) &&
    (!q || (x.title + ' ' + (x.note || '') + ' ' + (x.url || '')).toLowerCase().includes(q))).sort((a, b) => (b.u || 0) - (a.u || 0));
  if (!list.length) return '<div class="card"><div class="empty">Материалов нет. Добавьте файл или ссылку.</div></div>';
  return '<div class="card">' + list.map(x => {
    const s = subj(x.subjectId), f = x.kind === 'file' ? byId('files', x.fileId) : null;
    const ext = x.kind === 'link' ? 'URL' : ((f && f.name.split('.').pop()) || 'файл').slice(0, 4).toUpperCase();
    const m = [s && `<span class="dot" style="background:${s.color}"></span>${esc(s.name)}`, f && fmtSize(f.size), x.kind === 'link' && esc(x.url.replace(/^https?:\/\//, '').slice(0, 40)), x.note && esc(x.note.slice(0, 60))].filter(Boolean).join(' · ');
    return `<div class="item"><div class="ico">${esc(ext)}</div><div class="body" data-act="openLib" data-id="${x.id}"><div class="t">${esc(x.title)}</div><div class="m">${m}</div></div>
      <button class="ib" data-act="editLib" data-id="${x.id}" aria-label="Изменить" title="Изменить">${PEN}</button></div>`;
  }).join('') + '</div>';
}
function vLibrary() {
  return `<div class="head"><div><h1>Учебные материалы</h1><div class="sub">Файлы хранятся в вашем Google Drive</div></div>
    <div class="actions"><button class="btn primary" data-act="newLib">+ Добавить</button></div></div>
    <input class="search" id="lq" type="search" placeholder="Поиск по названию и заметкам" value="${esc(ui.lq)}">
    <div class="chips"><button class="chip ${!ui.ls ? 'on' : ''}" data-act="libSubj" data-v="">Все предметы</button>${live('subjects').map(s => `<button class="chip ${ui.ls === s.id ? 'on' : ''}" data-act="libSubj" data-v="${s.id}">${esc(s.name)}</button>`).join('')}</div>
    <div id="lib-list">${libList()}</div>`;
}

/* ---------- Формулы LaTeX (KaTeX лежит рядом, подгружается только когда встретилась формула) ---------- */
let katexLoad = null;
function loadKatex() {
  return katexLoad || (katexLoad = new Promise((res, rej) => {
    const c = document.createElement('link'); c.rel = 'stylesheet'; c.href = 'katex.css?v=1'; document.head.appendChild(c);
    const j = document.createElement('script'); j.src = 'katex.js?v=1'; j.onload = res; j.onerror = rej; document.head.appendChild(j);
  }).then(() => { texCache.clear(); render(); C.qPreview(); C.qLive(); }).catch(() => { katexLoad = null; }));
}
const texCache = new Map();
/* $$…$$, \[…\], \(…\), $…$, а также окружения \begin…\end без знаков доллара */
const TEX = /\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\\\(([\s\S]+?)\\\)|(\\begin\{([a-zA-Z]+\*?)\}[\s\S]+?\\end\{\5\})|(?<!\\)\$((?:\\.|[^$\\\n])+?)\$/g;
/* Формула без знаков доллара: кусок строки без русских букв, в котором есть команда вроде \frac.
   Внутри фигурных скобок русские буквы разрешены: F_{тр}. */
function bareTex(p) {
  const out = []; let i = 0;
  while (i < p.length) {
    let j = i, dep = 0, safe = i;
    for (; j < p.length && p[j] !== '\n'; j++) {
      const c = p[j];
      if (c === '{') dep++; else if (c === '}' && dep) dep--; else if (!dep && /[\u0400-\u04ff]/.test(c)) break;
      if (!dep) safe = j + 1;
    }
    if (dep) j = Math.max(safe, i);
    const run = p.slice(i, j);
    if (/\\[a-zA-Z]/.test(run)) {
      const l = run.match(/^(?:[\s,.;:?—–]|-\s)*/)[0], rest = run.slice(l.length), src = rest.trimEnd().replace(/(?<!\\right)[,.;:?—–]+$/, '').trimEnd();
      if (src) out.push([i + l.length, i + l.length + src.length]);
    }
    i = j > i ? j : i + 1;
  }
  return out;
}
const hasTex = t => /\\[a-zA-Z([]|\$[^$]+\$/.test(t || '');
function tex(text) {
  const t = String(text ?? '');
  if (!hasTex(t)) return esc(t);
  if (!window.katex) { loadKatex(); return esc(t); }
  const old = texCache.get(t); if (old) return old;
  const math = (src, block, raw) => { try { return katex.renderToString(src.trim(), { displayMode: block, throwOnError: true, strict: 'ignore', trust: false }); } catch (e) { return esc(raw); } };
  const plain = p => {
    let out = '', i = 0;
    for (const [f, e] of bareTex(p)) { out += esc(p.slice(i, f)) + math(p.slice(f, e), false, p.slice(f, e)); i = e; }
    return out + esc(p.slice(i));
  };
  let out = '', i = 0;
  for (const m of t.matchAll(TEX)) {
    const block = m[1] ?? m[2] ?? m[4];
    out += plain(t.slice(i, m.index)) + math(block ?? m[3] ?? m[6], block !== undefined, m[0]); i = m.index + m[0].length;
  }
  out += plain(t.slice(i)); texCache.set(t, out); return out;
}

/* ---------- Картинки: файл лежит на Google Drive, копия — в браузере, чтобы открывалась сразу и без сети ---------- */
const imgUrls = new Map(), imgBusy = new Set();
const tokenOk = () => meta.signedIn && (!!APP || (!!token && Date.now() < tokenExp - 60000));
async function imgLoad(fid, ask) {
  if (imgUrls.has(fid)) return imgUrls.get(fid);
  const f = byId('files', fid); if (!f) return null;
  const rec = await idb.get('img:' + fid).catch(() => null);
  let blob = rec && rec.blob;
  if (!blob) {
    if (!ask && !tokenOk()) return null;           // без касания окно входа Google не открыть
    blob = await (await gfetch(`https://www.googleapis.com/drive/v3/files/${f.driveId}?alt=media`)).blob();
    blob = new Blob([blob], { type: f.mime || 'image/jpeg' });
    idb.put('img:' + fid, { blob }).catch(() => {});
  }
  const url = URL.createObjectURL(blob); imgUrls.set(fid, url); return url;
}
/* Подставляет картинки в уже нарисованные рамки */
function hydrateImgs(root = document) {
  $$('.qimg[data-id]:not(.ok)', root).forEach(async b => {
    const fid = b.dataset.id; if (imgBusy.has(fid)) return;
    imgBusy.add(fid);
    let u = null; try { u = await imgLoad(fid); } catch (e) { /* покажем подсказку */ }
    imgBusy.delete(fid);
    $$(`.qimg[data-id="${fid}"]`).forEach(x => u ? setImg(x, u) : x.classList.add('wait'));
  });
}
function setImg(b, u) { b.classList.remove('wait'); b.classList.add('ok'); b.innerHTML = `<img src="${u}" alt="Картинка к заданию">`; }
const imgsHtml = q => {
  const fs = (q.files || []).map(id => byId('files', id)).filter(Boolean);
  return fs.length ? `<div class="qimgs">${fs.map(f => { const u = imgUrls.get(f.id);
    return `<button type="button" class="qimg ${u ? 'ok' : ''}" data-act="viewImg" data-id="${f.id}" style="${f.w ? `aspect-ratio:${+f.w}/${+f.h};--w:${+f.w}px` : ''}" aria-label="Открыть картинку">${u ? `<img src="${u}" alt="Картинка к заданию">` : ''}</button>`; }).join('')}</div>` : '';
};
/* Большие фотографии ужимаем: быстрее грузятся, текст остаётся читаемым */
async function prepImg(file) {
  let bm; try { bm = await createImageBitmap(file); } catch (e) { throw new Error(`«${file.name}» не открывается как картинка. Подойдут JPG, PNG, WebP`); }
  const k = Math.min(1, 2200 / Math.max(bm.width, bm.height)); let w = bm.width, h = bm.height, out = file;
  if (k < 1 || file.size > 1.5 * 1048576) {
    const c = document.createElement('canvas'); c.width = Math.round(w * k); c.height = Math.round(h * k);
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(bm, 0, 0, c.width, c.height);
    const b = await new Promise(r => c.toBlob(r, 'image/jpeg', .88));
    if (b && b.size < file.size) { out = new File([b], file.name.replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg' }); w = c.width; h = c.height; }
  }
  bm.close(); return { file: out, w, h };
}
/* Загружает картинки из окна; если одна не загрузилась — убирает и остальные */
async function uploadImgs(files) {
  const btn = $('#modal-root button.primary'), label = btn && btn.textContent, done = [];
  try {
    for (const f of files) {
      if (btn) btn.textContent = files.length > 1 ? `Загрузка ${done.length + 1} из ${files.length}…` : 'Загрузка…';
      const p = await prepImg(f), rec = await uploadAndRecord(p.file);
      done.push(rec.id); upsert('files', { ...rec, w: p.w, h: p.h });
      imgUrls.set(rec.id, URL.createObjectURL(p.file)); idb.put('img:' + rec.id, { blob: p.file }).catch(() => {});
    }
    return done;
  } catch (e) { done.forEach(removeImg); if (done.length) { persist(); meta.dirty = true; saveMeta(); scheduleSync(); } throw e; }
  finally { if (btn) btn.textContent = label; }
}
function removeImg(fid) { removeFile(fid); idb.del('img:' + fid).catch(() => {}); const u = imgUrls.get(fid); if (u) { URL.revokeObjectURL(u); imgUrls.delete(fid); } }
const dropQ = q => { (q.files || []).forEach(removeImg); tomb('questions', q.id); };
function lightbox(u) {
  closeLight();
  const d = document.createElement('div'); d.id = 'light'; d.setAttribute('role', 'dialog'); d.setAttribute('aria-label', 'Картинка');
  d.innerHTML = `<div class="lb"><img src="${u}" alt="Картинка к заданию"></div><button type="button" class="x" aria-label="Закрыть">×</button>`;
  d.addEventListener('click', e => { if (e.target.tagName === 'IMG') d.classList.toggle('zoom'); else closeLight(); });
  document.body.appendChild(d); $('.x', d).focus();
}
const closeLight = () => { const d = $('#light'); if (d) d.remove(); return !!d; };

/* =====================================================================
   Сессия: экзамены, вопросы, план подготовки
   ===================================================================== */
/* Пункты двух видов: q.kind 'q' — теория (вопросы), 'p' — задачи (у старых записей kind нет — это вопросы).
   Статус хранится строкой q.st — сюда добавятся статусы режима повторения.
   q.at — когда статус поставлен, q.day — день, на который пункт перенесён вручную, q.files — картинки. */
const KIND = {
  q: { one: 'Вопрос', many: 'Вопросы', pl: ['вопрос', 'вопроса', 'вопросов'], st: { new: 'Не записан', written: 'Записан' }, done: 'Записаны', none: 'Вопросов' },
  p: { one: 'Задача', many: 'Задачи', pl: ['задача', 'задачи', 'задач'], st: { new: 'Не решена', written: 'Решена' }, done: 'Решены', none: 'Задач' }
};
const kindOf = q => q.kind === 'p' ? 'p' : 'q';
const plK = (n, k) => plural(n, ...KIND[k].pl);
const ofK = (list, k) => list.filter(q => kindOf(q) === k);
/* «5 вопросов, 2 задачи» */
const cntTxt = list => ['q', 'p'].map(k => [ofK(list, k).length, k]).filter(x => x[0]).map(x => plK(...x)).join(', ');
const qDone = q => !!q.st && q.st !== 'new';
const qDoneDay = q => qDone(q) && q.at ? ymd(new Date(q.at)) : '';
const qsOf = id => live('questions').filter(q => q.examId === id).sort((a, b) => (a.n || 0) - (b.n || 0) || a.id.localeCompare(b.id));
const examName = x => (subj(x.subjectId) || {}).name || x.title || 'Экзамен';
const examColor = x => (subj(x.subjectId) || {}).color || '#6a55f2';
const daysTo = s => Math.round((parseYmd(s) - parseYmd(ymd(new Date()))) / 864e5);
const inDays = n => n === 0 ? 'сегодня' : n === 1 ? 'завтра' : n > 1 ? 'через ' + plural(n, 'день', 'дня', 'дней') : 'прошёл';
function examsSorted() {
  const td = ymd(new Date());
  return live('exams').sort((a, b) => (a.date < td) - (b.date < td) || (a.date < td ? b.date.localeCompare(a.date) : a.date.localeCompare(b.date)));
}

/* План не хранится, а считается заново: невыполненные вопросы и задачи (отдельно) делятся поровну на оставшиеся дни
   (без выходных и дня экзамена). Записанные сегодня входят в норму дня, поэтому отметка
   не подтягивает на сегодня новые вопросы, а несделанное само переходит на следующие дни. */
function examPlan(x) {
  const td = ymd(new Date()), qs = qsOf(x.id), off = new Set(x.off || []), days = [], map = {};
  for (let d = parseYmd(x.start); ymd(d) < x.date; d = addDays(d, 1)) {
    const k = ymd(d); days.push(map[k] = { d: k, off: off.has(k), past: k < td, done: [], pin: [], auto: [] });
  }
  const num = new Map(), when = new Map(), pool = { q: [], p: [] };
  ['q', 'p'].forEach(k => ofK(qs, k).forEach((q, i) => num.set(q.id, i + 1)));
  qs.forEach(q => {
    if (qDone(q)) { const m = map[qDoneDay(q)]; if (m) m.done.push(q); return; }
    const m = map[q.day]; if (m && !m.past) m.pin.push(q); else pool[kindOf(q)].push(q);
  });
  const act = days.filter(m => !m.past && !m.off);
  ['q', 'p'].forEach(k => {
    const fixed = m => ofK(m.pin, k).length + ofK(m.done, k).length;
    let rem = pool[k].length + act.reduce((n, m) => n + fixed(m), 0);
    act.forEach((m, i) => {
      const f = fixed(m), take = pool[k].splice(0, Math.max(0, Math.ceil(rem / (act.length - i)) - f));
      m.auto.push(...take); rem -= f + take.length;
    });
  });
  days.forEach(m => {
    m.qs = [...m.done, ...m.pin, ...m.auto].sort((a, b) => (kindOf(a) === 'p') - (kindOf(b) === 'p') || num.get(a.id) - num.get(b.id));
    [...m.pin, ...m.auto].forEach(q => when.set(q.id, m.d));
  });
  return { qs, days, num, when, rest: [...pool.q, ...pool.p], today: map[td], act, done: qs.filter(qDone).length };
}
/* 1,2,3,7 -> «1–3, 7» */
function ranges(ns) {
  const out = [];
  ns.forEach(n => { const l = out[out.length - 1]; if (l && n === l[1] + 1) l[1] = n; else out.push([n, n]); });
  return out.map(([a, b]) => a === b ? a : b === a + 1 ? `${a}, ${b}` : `${a}–${b}`).join(', ');
}
const numsTxt = (list, P) => ['q', 'p'].map(k => ofK(list, k).map(q => P.num.get(q.id))).map((ns, i) => !ns.length ? '' : (!i ? '№ ' : ns.length > 1 ? 'задачи ' : 'задача ') + ranges(ns)).filter(Boolean).join(' · ');
function qHtml(q, P, info) {
  const done = qDone(q), w = P.when.get(q.id), k = kindOf(q), st = KIND[k].st[q.st] || KIND[k].st.written;
  const m = !info ? '' : done ? st + (q.at ? ' ' + fmtDate(new Date(q.at)) : '') : w ? `План: ${fmtDateFull(w)}${q.day === w ? ' · перенос вручную' : ''}` : '';
  return `<div class="item task q ${done ? 'done' : ''}"><button type="button" class="chk" data-act="toggleQ" data-id="${q.id}" aria-label="${done ? 'Снять отметку' : 'Отметить: ' + KIND[k].st.written.toLowerCase()}">${done ? CHECK : ''}</button>
    <div class="body"><div data-act="editQ" data-id="${q.id}"><div class="t"><span class="qn">${!q.text || (!info && k === 'p') ? KIND[k].one + ' ' : ''}${P.num.get(q.id)}${q.text ? '.' : ''}</span> ${tex(q.text)}</div>${m ? `<div class="m">${esc(m)}</div>` : ''}</div>${imgsHtml(q)}</div></div>`;
}
/* Что написать вместо плана или перед ним; '' — план есть и его надо выполнять */
function todayMsg(x, P) {
  const todoQ = P.qs.filter(q => !qDone(q)), todo = cntTxt(todoQ), T = P.today, first = P.act[0];
  if (!P.qs.length) return 'Вопросы и задачи ещё не добавлены.';
  if (!todoQ.length) return 'Всё готово: ни вопросов, ни задач не осталось.';
  if (daysTo(x.date) < 0) return `Экзамен прошёл. Осталось: ${todo}.`;
  if (!first) return `Дней на подготовку не осталось. Не сделано: ${todo}.`;
  if (ymd(new Date()) < x.start) return `Подготовка начнётся ${fmtDate(parseYmd(first.d))}, в первый день: ${cntTxt(first.qs)}.`;
  if (T && T.off && !T.qs.length) return `Сегодня выходной. Дальше — ${fmtDate(parseYmd(first.d))}: ${cntTxt(first.qs)}.`;
  return T && T.qs.some(q => !qDone(q)) ? '' : 'На сегодня всё готово.';
}
/* «Все»: план на сегодня по всем предстоящим экзаменам */
function allTodayHtml(list) {
  const ps = list.map(x => ({ x, P: examPlan(x) })).map(o => ({ ...o, qs: o.P.today ? o.P.today.qs : [] }));
  const left = ps.reduce((n, o) => n + o.qs.filter(q => !qDone(q)).length, 0);
  return `<div class="card plan-card"><h2>План на сегодня${left ? `<span class="cnt">${left}</span>` : ''}</h2>
    ${ps.length ? ps.map(({ x, P, qs }) => { const m = todayMsg(x, P), n = cntTxt(qs.filter(q => !qDone(q)));
      return `<section class="xs" style="--c:${esc(examColor(x))}"><button type="button" class="xs-h" data-act="setExam" data-id="${x.id}"><b>${esc(examName(x))}</b><span>${n ? n + ' · ' : ''}экзамен ${inDays(daysTo(x.date))}</span></button>
        ${m ? `<div class="empty">${esc(m)}</div>` : ''}${qs.map(q => qHtml(q, P)).join('')}</section>`; }).join('') : '<div class="empty">Предстоящих экзаменов нет.</div>'}</div>`;
}
function vSession() {
  const list = examsSorted(), td = ymd(new Date()), next = list.find(x => x.date >= td);
  const head = `<div class="head ses"><div><h1>Сессия</h1><div class="sub">${list.length ? `<span>${plural(list.length, 'экзамен', 'экзамена', 'экзаменов')}${next ? ' · ближайший ' + inDays(daysTo(next.date)) : ''}</span>` : ''}</div></div>
    <div class="actions"><button class="btn" data-act="sesIO" aria-label="Импорт и экспорт" title="Импорт и экспорт">${SWAP}<span class="wide">Импорт и экспорт</span></button><button class="btn" data-act="newExam">+ Экзамен</button></div></div>`;
  if (!list.length) return head + `<div class="card"><h2>Подготовка к экзаменам</h2><div class="empty">Добавьте экзамен, укажите его дату и день начала подготовки, затем вставьте список вопросов и задач. Планер сам разложит их по дням.</div>
    <div class="btnrow"><button class="btn primary" data-act="newExam">Добавить экзамен</button><button class="btn" data-act="sesIO">Загрузить из файла</button></div></div>`;
  const isAll = ui.ex === 'all' && list.length > 1, x = list.find(e => e.id === ui.ex) || list[0], P = examPlan(x), n = P.qs.length, left = n - P.done, dt = daysTo(x.date), c = examColor(x);
  const sel = list.length < 2 ? '' : `<div class="exsel"><button type="button" class="exc exall ${isAll ? 'on' : ''}" data-act="setExam" data-id="all" aria-pressed="${isAll}" title="План на сегодня по всем предметам"><b>Все</b></button>${list.map(e => {
    const q = qsOf(e.id), dn = q.filter(qDone).length;
    return `<button type="button" class="exc ${!isAll && e.id === x.id ? 'on' : ''} ${e.date < td ? 'gone' : ''}" data-act="setExam" data-id="${e.id}" style="--c:${esc(examColor(e))}" aria-pressed="${!isAll && e.id === x.id}"><b>${esc(examName(e))}</b><span>${esc(fmtDate(parseYmd(e.date)))} · ${inDays(daysTo(e.date))}</span><i><u style="width:${q.length ? Math.round(dn / q.length * 100) : 0}%"></u></i></button>`;
  }).join('')}</div>`;
  if (isAll) return head + sel + allTodayHtml(list.filter(e => e.date >= td));
  const hero = `<div class="hero exam" style="--c:${esc(c)}"><button type="button" class="ib hero-e" data-act="editExam" data-id="${x.id}" aria-label="Изменить экзамен" title="Изменить экзамен">${PEN}</button>
    <div class="hero-k">Экзамен ${inDays(dt)}</div><div class="hero-t">${esc(examName(x))}</div>
    <div class="hero-m"><span>${CAL}${esc(fmtDateFull(x.date))}</span><span>Подготовка с ${esc(fmtDate(parseYmd(x.start)))}</span></div>
    ${n ? `<div class="bar"><i style="width:${Math.round(P.done / n * 100)}%"></i></div><div class="hero-n">${['q', 'p'].map(k => { const l = ofK(P.qs, k); return l.length ? `${k === 'q' ? 'Записано' : 'Решено'} ${l.filter(qDone).length} из ${l.length}` : ''; }).filter(Boolean).join(' · ')}</div>` : ''}</div>`;
  if (!n) return head + sel + hero + `<div class="card"><h2>Вопросы и задачи</h2><div class="empty">Пока пусто. Вставьте весь список вопросов сразу: каждая строка станет отдельным вопросом. Задачи можно добавить списком или картинками.</div>
    <div class="btnrow"><button class="btn primary" data-act="newQs" data-id="${x.id}" data-k="q">Вставить вопросы</button><button class="btn" data-act="newQs" data-id="${x.id}" data-k="p">Добавить задачи</button></div></div>`;

  const T = P.today, cnt = k => `<span class="cnt">${k}</span>`;
  const leftK = k => ofK(P.qs, k).filter(q => !qDone(q)).length;
  const stats = `<div class="stats"><div class="stat s1"><i class="si">${CLOCK}</i><div><b>${Math.max(0, dt)}</b><span>${plural(Math.max(0, dt), 'день', 'дня', 'дней').replace(/^\d+ /, '')} до экзамена</span></div></div>
    <div class="stat s2"><i class="si">${CHECKS}</i><div><b>${leftK('q')}</b><span>${plK(leftK('q'), 'q').replace(/^\d+ /, '')} осталось</span></div></div>
    ${ofK(P.qs, 'p').length ? `<div class="stat s3"><i class="si">${PEN}</i><div><b>${leftK('p')}</b><span>${plK(leftK('p'), 'p').replace(/^\d+ /, '')} осталось</span></div></div>`
      : `<div class="stat s3"><i class="si">${CAL}</i><div><b>${left && P.act.length ? Math.ceil(left / P.act.length) : 0}</b><span>в день в среднем</span></div></div>`}</div>`;
  const msg = todayMsg(x, P);
  const tl = T ? T.qs.filter(q => !qDone(q)).length : 0;
  const today = `<div class="card plan-card"><h2>План на сегодня${tl ? cnt(tl) : ''}</h2>${msg ? `<div class="empty">${esc(msg)}</div>` : ''}${T ? T.qs.map(q => qHtml(q, P)).join('') : ''}</div>`;

  const row = m => {
    const dn = m.qs.filter(qDone).length, open = ui.pday === m.d, d = parseYmd(m.d);
    return `<div class="pday ${m.off ? 'off' : ''} ${m.d === td ? 'is-today' : ''} ${open ? 'open' : ''}"><div class="pd-r">
      <button type="button" class="pd-b" data-act="openDay" data-d="${m.d}" aria-expanded="${open}"><span class="pd-d"><b>${d.getDate()}</b><small>${DAYS_SHORT[isoDow(d) - 1]}</small></span>
        <span class="pd-t"><b>${m.off && !m.qs.length ? 'Выходной' : m.past ? (dn ? 'Сделано: ' + cntTxt(m.qs) : 'Ничего не сделано') : m.qs.length ? cntTxt(m.qs) : 'Свободно'}</b><small>${m.qs.length ? numsTxt(m.qs, P) : esc(fmtDate(d))}</small></span>${m.d === td ? '<em class="badge">сегодня</em>' : ''}</button>
      ${m.past ? '' : `<button type="button" class="btn small" data-act="toggleOff" data-id="${x.id}" data-d="${m.d}">${m.off ? 'Вернуть' : 'Выходной'}</button>`}</div>
      ${open ? `<div class="pd-l">${m.qs.length ? m.qs.map(q => qHtml(q, P)).join('') : '<div class="empty">На этот день ничего нет.</div>'}</div>` : ''}</div>`;
  };
  const past = P.days.filter(m => m.past), fut = P.days.filter(m => !m.past);
  const plan = `<div class="card"><h2>План по дням</h2>
    ${past.length ? `<button type="button" class="btn small pd-more" data-act="togglePast" aria-expanded="${ui.ppast}">${ui.ppast ? 'Скрыть прошедшие дни' : `Прошедшие дни (${past.length})`}</button>${ui.ppast ? past.map(row).join('') : ''}` : ''}
    ${fut.length ? fut.map(row).join('') : '<div class="empty">Впереди дней подготовки нет.</div>'}
    ${P.act.length ? '<div class="note">Вопросы и задачи делятся поровну на оставшиеся дни. Если что-то не успели, план пересчитается сам. Чтобы перенести пункт на другой день, нажмите на его текст.</div>' : ''}</div>`;
  const kd = ui.qk === 'p' ? 'p' : 'q', K = KIND[kd], ks = ofK(P.qs, kd), kl = leftK(kd);
  const flt = ui.qf === 'todo' ? ks.filter(q => !qDone(q)) : ui.qf === 'done' ? ks.filter(qDone) : ks;
  const all = `<div class="card"><div class="qhead"><div class="seg2 qf" role="tablist">${['q', 'p'].map(k => `<button type="button" role="tab" aria-selected="${k === kd}" class="segb ${k === kd ? 'on' : ''}" data-act="setQK" data-v="${k}">${KIND[k].many} ${ofK(P.qs, k).length}</button>`).join('')}</div>
      <button type="button" class="btn small" data-act="newQs" data-id="${x.id}" data-k="${kd}">+ ${K.many}</button></div>
    ${ks.length ? `<div class="qflt">${[['all', 'Все', ks.length], ['todo', 'Осталось', kl], ['done', K.done, ks.length - kl]].map(([k, l, v]) => `<button type="button" class="chip ${ui.qf === k ? 'on' : ''}" data-act="setQF" data-v="${k}">${l} ${v}</button>`).join('')}</div>` : ''}
    ${flt.length ? flt.map(q => qHtml(q, P, true)).join('') : `<div class="empty">${ks.length ? 'Здесь пока пусто.' : kd === 'p' ? 'Задач пока нет. Их можно вставить списком или добавить картинками.' : 'Вопросов пока нет. Вставьте весь список сразу.'}</div>`}</div>`;
  return head + sel + hero + stats + `<div class="today-grid"><div>${today}${plan}</div><div>${all}</div></div>`;
}

function vSettings() {
  const now = new Date(), wi = weekInfo(now), nx = weekInfo(addDays(now, 7)), i = syncInfo();
  return `<div class="head"><div><h1>Настройки</h1></div></div>
  <div class="card"><h2>Семестр и нумерация недель</h2>
    <label class="f">Дата начала семестра (любой день первой недели)<input type="date" value="${esc(S.settings.start)}" data-change="setStart"></label>
    <label class="f">Номер этой недели<input type="number" inputmode="numeric" min="-20" max="60" value="${esc(S.settings.firstWeek)}" data-change="setFirstWeek"></label>
    <div class="note">Неделя, в которую попадает указанная дата, получит этот номер; дальше нумерация идёт по порядку. Нечётные и чётные недели определяются по номеру.</div>
    ${wi ? `<div class="kv" style="margin-top:8px"><span>Сегодня</span><span>${esc(weekLabel(wi))}</span></div>` : ''}
    ${nx ? `<div class="kv"><span>Через неделю</span><span>${esc(weekLabel(nx))}</span></div>` : ''}</div>
  <div class="card"><h2>Вкладка «Сегодня»</h2>
    <label class="f">Показывать пары завтра, начиная с<input type="time" value="${esc(tomorrowAfter())}" data-change="setTomorrow"></label>
    <div class="note">После этого времени вместо «Пары сегодня» появится «Пары завтра». Очистите поле, чтобы всегда показывать только сегодняшние пары. Сейчас: ${tomorrowAfter() ? 'с ' + esc(tomorrowAfter()) : 'выключено'}.</div></div>
  <div class="card"><h2>Вкладка «Сессия»</h2>
    <label class="chkrow"><input type="checkbox" data-change="setSession" ${sessionOn() ? 'checked' : ''}> Показывать «Сессию» в меню</label>
    <div class="note">Экзамены, вопросы и план подготовки. Если выключить, вкладка исчезнет из меню, но всё введённое сохранится.</div></div>
  <div class="card"><h2>Предметы</h2><div class="kv"><span>Всего предметов</span><span>${live('subjects').length}</span></div>
    <button class="btn" data-act="subjects">Управление предметами</button></div>
  <div class="card"><h2>Google Drive</h2>
    <div class="kv"><span>Состояние</span><span class="${i.cls}">${esc(i.text)}</span></div>
    ${meta.signedIn ? `<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:6px"><button class="btn primary" data-act="syncNow">Синхронизировать</button><button class="btn" data-act="signOut">Выйти</button></div>`
      : `<button class="btn primary" data-act="signIn">Войти через Google</button>`}
    <div class="note">Данные и файлы хранятся в скрытой папке приложения на вашем Google Drive. Другие файлы Drive планеру недоступны.</div></div>
  <div class="card"><h2>Резервная копия</h2><div style="display:flex;gap:8px;flex-wrap:wrap">
    <button class="btn" data-act="exportData">Скачать копию данных</button>
    <label class="btn" style="margin:0">Загрузить копию<input type="file" accept="application/json,.json" data-change="importData" hidden></label></div>
    <div class="note">В копию входят расписание, задачи и список материалов (сами файлы остаются на Drive).</div></div>
  <div class="card"><h2>Ссылки в меню</h2>
    ${live('links').length ? live('links').sort((x, y) => (x.n || 0) - (y.n || 0)).map(l => `<div class="item ${l.hidden ? 'dim' : ''}"><i class="lk" style="--c:${esc(l.color || '#6a55f2')}">${linkIcon(l)}</i>
      <div class="body" data-act="editLink" data-id="${l.id}"><div class="t">${esc(l.title)}${l.hidden ? ' <span class="badge">скрыта</span>' : ''}</div><div class="m">${l.kind === 'file' ? 'Файл: ' + esc(l.fileName || '') : esc(l.url.replace(/^https?:\/\//, '').slice(0, 48))}</div></div>
      <button class="ib" data-act="toggleLink" data-id="${l.id}" aria-label="${l.hidden ? 'Показать в меню' : 'Скрыть из меню'}" title="${l.hidden ? 'Показать в меню' : 'Скрыть из меню'}">${l.hidden ? EYE_OFF : EYE}</button>
      <button class="ib" data-act="editLink" data-id="${l.id}" aria-label="Изменить" title="Изменить">${PEN}</button></div>`).join('') : '<div class="empty">Своих значков пока нет.</div>'}
    <div class="btnrow"><button class="btn" data-act="newLink">+ Добавить ссылку</button></div>
    <div class="note">Значок появится в главном меню и будет открывать ссылку в новой вкладке. Можно добавить и файл с устройства (например, PDF с расписанием): он хранится только в этом браузере и на других устройствах не появится.</div></div>
  <div class="card"><h2>О приложении</h2><div class="kv"><span>Версия</span><span>${APP_VERSION}${APP ? ' · приложение ' + esc(APP.version()) : ''}</span></div>
    <div class="note"><a href="privacy.html" style="color:var(--brand)">Политика конфиденциальности</a></div></div>`;
}

/* =====================================================================
   Диалоги
   ===================================================================== */
function openModal(title, html, onSubmit) {
  const root = $('#modal-root');
  root.innerHTML = `<div class="overlay" data-act="overlay"><form class="sheet" novalidate><header><h2>${esc(title)}</h2><button type="button" class="x" data-act="closeModal" aria-label="Закрыть">×</button></header>${html}</form></div>`;
  const f = $('form', root);
  f.addEventListener('submit', async e => {
    e.preventDefault();
    if (!f.reportValidity()) return;
    const btn = $('button.primary', f);
    if (btn) btn.disabled = true;
    try { await onSubmit(new FormData(f), f); }
    catch (err) { toast(errText(err)); if (btn) btn.disabled = false; }
  });
  return f;
}
const closeModal = () => { $('#modal-root').innerHTML = ''; draft = { files: [], pending: [], removed: [] }; };

function subjectSelect(sel) {
  const subs = live('subjects'), none = !subs.length;
  return `<div id="subjWrap"><label class="f">Предмет<select name="subject" data-change="subjSel"><option value="">— не выбран —</option>
    ${subs.map(s => `<option value="${s.id}" ${s.id === sel ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}
    <option value="__new" ${none ? 'selected' : ''}>＋ Новый предмет…</option></select></label>
    <label class="f ${none ? '' : 'hidden'}" id="newSubjWrap">Название нового предмета<input name="newSubject" maxlength="80" autocomplete="off"></label></div>`;
}
function addSubject(name) {
  const s = { id: uid(), name, color: COLORS[live('subjects').length % COLORS.length] };
  upsert('subjects', s); return s;
}
function resolveSubject(fd) {
  const v = fd.get('subject');
  if (v === '__new') { const n = (fd.get('newSubject') || '').trim(); if (!n) throw new Error('Введите название предмета'); return addSubject(n).id; }
  return v || null;
}
const opts = (obj, sel) => Object.entries(obj).map(([k, l]) => `<option value="${k}" ${k === sel ? 'selected' : ''}>${l}</option>`).join('');

function classModal(id, preset = {}) {
  const c = id ? byId('classes', id) : { day: 1, start: '09:00', end: '10:30', type: 'lecture', parity: 'all', ...preset };
  if (!c) return;
  const once = !!c.date, dval = c.date || ymd(new Date());
  openModal(id ? 'Пара' : 'Новая пара', `${subjectSelect(c.subjectId)}
    <div class="seg"><input type="radio" name="repeat" id="r1" value="weekly" ${once ? '' : 'checked'} data-change="repeatSel"><label for="r1">Каждую неделю</label>
    <input type="radio" name="repeat" id="r2" value="once" ${once ? 'checked' : ''} data-change="repeatSel"><label for="r2">Один раз</label></div>
    <div id="onceArea" class="${once ? '' : 'hidden'}"><label class="f">Дата занятия<input type="date" name="date" value="${esc(dval)}" ${once ? 'required' : ''}></label></div>
    <div class="row"><label class="f ${once ? 'hidden' : ''}" id="dayWrap">День<select name="day">${DAYS.map((d, i) => `<option value="${i + 1}" ${c.day === i + 1 ? 'selected' : ''}>${d}</option>`).join('')}</select></label>
    <label class="f">Тип занятия<select name="type">${opts(TYPES, c.type)}</select></label></div>
    <div class="row"><label class="f">Начало<input type="time" name="start" value="${esc(c.start)}" required></label>
    <label class="f">Конец<input type="time" name="end" value="${esc(c.end)}" required></label></div>
    <label class="f ${once ? 'hidden' : ''}" id="parityWrap">Недели<select name="parity">${opts({ all: 'Каждую неделю', odd: 'Только нечётные', even: 'Только чётные' }, c.parity)}</select></label>
    <div class="row"><label class="f">Аудитория<input name="room" value="${esc(c.room)}" maxlength="40"></label>
    <label class="f">Преподаватель<input name="teacher" value="${esc(c.teacher)}" maxlength="80"></label></div>
    <div class="buttons"><button class="btn primary grow">Сохранить</button>${id ? `<button type="button" class="btn danger" data-act="delClass" data-id="${id}">Удалить</button>` : ''}</div>`,
    fd => {
      if (fd.get('end') <= fd.get('start')) throw new Error('Конец пары должен быть позже начала');
      const subjectId = resolveSubject(fd);
      if (!subjectId) throw new Error('Выберите предмет');
      const isOnce = fd.get('repeat') === 'once', date = isOnce ? fd.get('date') : '';
      if (isOnce && !date) throw new Error('Выберите дату занятия');
      upsert('classes', { id: id || uid(), subjectId, date, day: isOnce ? isoDow(parseYmd(date)) : +fd.get('day'), type: fd.get('type'), start: fd.get('start'), end: fd.get('end'),
        parity: isOnce ? 'all' : fd.get('parity'), room: (fd.get('room') || '').trim(), teacher: (fd.get('teacher') || '').trim() });
      closeModal(); commit();
    });
}

function classMenu(id, date) {
  const c = byId('classes', id); if (!c) return;
  const s = subj(c.subjectId), d = parseYmd(date);
  const tasks = c.subjectId ? live('tasks').filter(t => t.subjectId === c.subjectId && !t.done).sort(byDue).slice(0, 8) : [];
  const meta2 = [`${c.start}–${c.end}`, TYPES[c.type] || 'Занятие', c.room, c.teacher].filter(Boolean).map(esc).join(' · ');
  openModal(s ? s.name : 'Пара', `
    <div class="cm-info"><b>${esc(DAYS[isoDow(d) - 1])}, ${esc(fmtDate(d))}</b><div class="m">${meta2}</div></div>
    <div class="buttons"><button type="button" class="btn primary grow" data-act="subjTask" data-sid="${esc(c.subjectId || '')}" data-date="${esc(date)}">+ Задача по предмету</button></div>
    ${tasks.length ? `<div class="card cm-tasks"><h2>Открытые задачи по предмету</h2>${tasks.map(t => `<div class="item task"><button type="button" class="chk" data-act="toggleTask" data-id="${t.id}" aria-label="Отметить выполненной"></button>
      <div class="body" data-act="editTask" data-id="${t.id}"><div class="t">${esc(t.title)}</div><div class="m">${t.due ? `<span class="${t.due < ymd(new Date()) ? 'od' : ''}">${esc(fmtDateFull(t.due))}</span>` : 'без срока'}</div></div></div>`).join('')}</div>` : ''}
    <div class="buttons"><button type="button" class="btn grow" data-act="editClass" data-id="${c.id}">Изменить пару</button></div>`, () => closeModal());
}

const SWAP = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 20V5M4 9l4-4 4 4M16 4v15M12 15l4 4 4-4"/></svg>';
const UPL = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 16V4M7 9l5-5 5 5"/><path d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3"/></svg>';
const dropHtml = kind => `<label class="drop"><input type="file" multiple data-change="${kind}" hidden>${UPL}
  <b>Перетащите файлы сюда</b><span>или нажмите, чтобы выбрать · Ctrl+V — вставить из буфера</span></label>`;
let linkFilePick = null;
function linkModal(id) {
  const l = id ? byId('links', id) : { icon: 'link', color: COLORS[0] };
  if (!l) return;
  linkFilePick = null;
  openModal(id ? 'Ссылка в меню' : 'Новая ссылка', `
    <label class="f">Название (подпись в меню)<input name="title" value="${esc(l.title)}" required maxlength="24" autocomplete="off" placeholder="Например, ЛКС"></label>
    <div class="seg"><input type="radio" name="kind" id="lk1" value="url" ${l.kind === 'file' ? '' : 'checked'} data-change="linkKind"><label for="lk1">Адрес в интернете</label>
    <input type="radio" name="kind" id="lk2" value="file" ${l.kind === 'file' ? 'checked' : ''} data-change="linkKind"><label for="lk2">Файл с устройства</label></div>
    <div id="lkUrl" class="${l.kind === 'file' ? 'hidden' : ''}"><label class="f">Адрес<input name="url" type="text" inputmode="url" autocapitalize="off" spellcheck="false" value="${esc(l.url)}" ${l.kind === 'file' ? '' : 'required'} placeholder="https://" autocomplete="off"></label></div>
    <div id="lkFile" class="${l.kind === 'file' ? '' : 'hidden'}"><label class="drop" id="lkDrop"><input type="file" name="lfile" data-change="linkFile" hidden>${UPL}
      <b id="lkName">${l.fileName ? esc(l.fileName) : 'Выберите файл (например, PDF)'}</b><span>${l.fileName ? 'нажмите, чтобы заменить' : 'или перетащите сюда'} · файл останется только в этом браузере</span></label></div>
    <div class="f" style="margin-bottom:14px">Значок<div class="sw icg">${Object.entries(LINK_ICONS).map(([k, p]) =>
      `<span><input type="radio" name="icon" id="ic-${k}" value="${k}" ${(l.icon || 'link') === k ? 'checked' : ''}><label for="ic-${k}" class="ic" aria-label="${k}"><svg viewBox="0 0 24 24">${p}</svg></label></span>`).join('')}</div></div>
    <label class="f">Или свой символ (буква или эмодзи, заменит значок)<input name="glyph" value="${esc(l.glyph)}" maxlength="4" autocomplete="off" placeholder="Например, 📚 или Л"></label>
    <div class="f" style="margin-bottom:14px">Цвет<div class="sw">${COLORS.map((c, i) =>
      `<span><input type="radio" name="color" id="lc${i}" value="${c}" ${(l.color || COLORS[0]) === c ? 'checked' : ''}><label for="lc${i}" style="--c:${c}" aria-label="${c}"></label></span>`).join('')}</div></div>
    <label class="chkrow"><input type="checkbox" name="show" ${l.hidden ? '' : 'checked'}><span>Показывать в меню</span></label>
    <div class="buttons"><button class="btn primary grow">Сохранить</button>${id ? `<button type="button" class="btn danger" data-act="delLink" data-id="${id}">Удалить</button>` : ''}</div>`,
    async fd => {
      const title = (fd.get('title') || '').trim(); if (!title) throw new Error('Введите название');
      const base = id ? byId('links', id) : { id: uid(), n: Date.now() };
      if (!id && live('links').length >= 10) throw new Error('Можно добавить не больше 10 ссылок');
      let extra;
      if (fd.get('kind') === 'file') {
        const f = linkFilePick, key = base.fileKey || uid();
        if (!f && !(base.kind === 'file' && base.fileName)) throw new Error('Выберите файл');
        if (f) { if (f.size > 200 * 1024 * 1024) throw new Error('Файл больше 200 МБ'); await idb.put(key, { blob: f, type: guessMime(f), name: f.name }); }
        extra = { kind: 'file', url: '', fileKey: key, fileName: f ? f.name : base.fileName };
      } else {
        let url = (fd.get('url') || '').trim(); if (!/^[a-z][a-z0-9+.-]*:/i.test(url)) url = 'https://' + url;
        let u; try { u = new URL(url); } catch (e) { throw new Error('Некорректный адрес'); }
        if (!/^https?:$/.test(u.protocol) || !u.hostname.includes('.')) throw new Error('Адрес должен начинаться с http:// или https://');
        extra = { kind: 'url', url: u.href, fileName: '' };
      }
      upsert('links', { ...base, ...extra, title, hidden: !fd.get('show'), icon: fd.get('icon') || 'link', glyph: (fd.get('glyph') || '').trim(), color: fd.get('color') || COLORS[0] });
      closeModal(); commit();
    });
}

const pendUrl = f => f._u || (f._u = URL.createObjectURL(f));
function attHtml() {
  if (draft.img) return `<div class="thumbs">${draft.files.map(id => `<div class="th">${imgsHtml({ files: [id] })}<button type="button" class="x" data-act="rmAtt" data-v="${id}" aria-label="Убрать картинку">×</button></div>`).join('')}${draft.pending.map((f, i) => `<div class="th"><div class="qimgs"><span class="qimg ok"><img src="${pendUrl(f)}" alt="Новая картинка"></span></div><button type="button" class="x" data-act="rmPend" data-v="${i}" aria-label="Убрать картинку">×</button></div>`).join('')}</div>`;
  const rows = [];
  draft.files.forEach(fid => { const f = byId('files', fid); if (f) rows.push(`<div class="item"><div class="body"><div class="t" data-act="openFile" data-id="${fid}" style="cursor:pointer">${esc(f.name)}</div><div class="m">${fmtSize(f.size)}</div></div><button type="button" class="btn small danger" data-act="rmAtt" data-v="${fid}">Убрать</button></div>`); });
  draft.pending.forEach((f, i) => rows.push(`<div class="item"><div class="body"><div class="t">${esc(f.name)}</div><div class="m">${fmtSize(f.size)} · будет загружен при сохранении</div></div><button type="button" class="btn small danger" data-act="rmPend" data-v="${i}">Убрать</button></div>`));
  return rows.join('');
}
const refreshAtt = () => {
  const a = $('#att'); if (!a) return;
  if (draft.img) { const bad = draft.pending.filter(f => !/^image\//.test(f.type)); if (bad.length) { draft.pending = draft.pending.filter(f => !bad.includes(f)); setTimeout(() => toast('Сюда можно добавить только картинки')); } }
  a.innerHTML = attHtml();
  if (draft.img) { hydrateImgs(a); const e = $('#qEach'); if (e) e.classList.toggle('hidden', draft.pending.length < 2); }
};

const subRow = x => `<div class="subrow ${x.done ? 'done' : ''}" data-sid="${x.id}"><button type="button" class="chk sm" data-act="subTick" aria-label="Отметить">${x.done ? CHECK : ''}</button><input class="subt" value="${esc(x.text)}" maxlength="200" placeholder="Что нужно сделать" autocomplete="off"><button type="button" class="ib" data-act="subRm" aria-label="Удалить подзадачу">×</button></div>`;
function taskModal(id, preset = {}) {
  const t = id ? byId('tasks', id) : { kind: 'study', priority: 0, files: [], ...preset };
  if (!t) return;
  draft = { files: (t.files || []).filter(f => byId('files', f)), pending: [], removed: [] };
  openModal(id ? 'Задача' : 'Новая задача', `
    <label class="f">Название<input name="title" value="${esc(t.title)}" required maxlength="200" autocomplete="off"></label>
    <div class="seg"><input type="radio" name="kind" id="k1" value="study" ${t.kind !== 'extra' ? 'checked' : ''} data-change="kindSel"><label for="k1">Учёба</label>
    <input type="radio" name="kind" id="k2" value="extra" ${t.kind === 'extra' ? 'checked' : ''} data-change="kindSel"><label for="k2">Дополнительная</label></div>
    <div id="subjArea" class="${t.kind === 'extra' ? 'hidden' : ''}">${subjectSelect(t.subjectId)}</div>
    <div id="colorArea" class="${t.kind === 'extra' ? '' : 'hidden'}"><div class="f" style="margin-bottom:14px">Цвет задачи
      <div class="sw">${['', ...COLORS].map((c, i) => `<span><input type="radio" name="color" id="cl${i}" value="${c}" ${(t.color || '') === c ? 'checked' : ''}><label for="cl${i}" style="--c:${c || 'transparent'}" class="${c ? '' : 'none'}" aria-label="${c || 'Без цвета'}"></label></span>`).join('')}</div></div></div>
    <div class="f" style="margin-bottom:14px">Подзадачи<div id="subList">${(t.subs || []).map(subRow).join('')}</div>
      <button type="button" class="btn small" data-act="addSub" style="margin-top:6px;align-self:flex-start">+ Подзадача</button></div>
    <label class="f">Срок <span class="opt">(можно без даты)</span><span class="dwrap"><input type="date" name="due" value="${esc(t.due)}"><button type="button" class="btn small" data-act="clearDue" title="Убрать дату">Без даты</button></span></label>
    <label class="chkrow"><input type="checkbox" name="plan" ${t.plan ? 'checked' : ''}> К выполнению — показывать в разделе «Сегодня»</label>
    <label class="f">Важность<select name="priority"><option value="0">Обычная</option><option value="1" ${t.priority ? 'selected' : ''}>Важная</option></select></label>
    <label class="f">Заметка<textarea name="note" maxlength="2000">${esc(t.note)}</textarea></label>
    <div class="files"><label class="f" style="margin-bottom:4px">Вложения</label><div id="att">${attHtml()}</div>
    ${dropHtml('pickAtt')}</div>
    <div class="buttons"><button class="btn primary grow">Сохранить</button>${id ? `<button type="button" class="btn danger" data-act="delTask" data-id="${id}">Удалить</button>` : ''}</div>`,
    async fd => {
      const title = (fd.get('title') || '').trim(); if (!title) throw new Error('Введите название');
      const kind = fd.get('kind');
      const subjectId = kind === 'study' ? resolveSubject(fd) : null;
      const fileIds = [...draft.files];
      for (const f of draft.pending) fileIds.push((await uploadAndRecord(f)).id);
      draft.removed.forEach(removeFile);
      const base = id ? byId('tasks', id) : { id: uid(), done: false, created: Date.now() };
      upsert('tasks', { ...base, title, kind, subjectId, color: kind === 'extra' ? (fd.get('color') || '') : '', plan: !!fd.get('plan'), planAt: fd.get('plan') ? (base.plan && base.planAt ? base.planAt : Date.now()) : 0, due: fd.get('due') || '', subs: $$('#subList .subrow').map(r => ({ id: r.dataset.sid, text: $('.subt', r).value.trim(), done: r.classList.contains('done') })).filter(x => x.text), priority: +fd.get('priority') || 0, note: (fd.get('note') || '').trim(), files: fileIds });
      closeModal(); commit();
    });
}

/* ---------- Сессия: экзамен, список вопросов, вопрос ---------- */
function examModal(id) {
  const x = id ? byId('exams', id) : { start: ymd(new Date()), date: '' };
  if (!x) return;
  const n = id ? qsOf(id).length : 0;
  openModal(id ? 'Экзамен' : 'Новый экзамен', `${subjectSelect(x.subjectId)}
    <label class="f">Дата экзамена<input type="date" name="date" value="${esc(x.date)}" required></label>
    <label class="f">Начало подготовки<input type="date" name="start" value="${esc(x.start)}" required></label>
    <div class="note" style="margin:-6px 0 14px">В день экзамена вопросы не ставятся: последний день подготовки — накануне.</div>
    <div class="buttons"><button class="btn primary grow">Сохранить</button>${id ? `<button type="button" class="btn danger" data-act="delExam" data-id="${id}">Удалить</button>` : ''}</div>
    ${n ? `<div class="buttons"><button type="button" class="btn danger grow" data-act="clearQs" data-id="${id}">Удалить все вопросы и задачи (${n})</button></div>` : ''}`,
    fd => {
      const date = fd.get('date'), start = fd.get('start');
      if (start >= date) throw new Error('Подготовка должна начинаться раньше экзамена');
      if ((parseYmd(date) - parseYmd(start)) / 864e5 > 370) throw new Error('Между началом подготовки и экзаменом больше года — проверьте даты');
      const subjectId = resolveSubject(fd);
      if (!subjectId && !x.title) throw new Error('Выберите предмет');
      const rec = upsert('exams', { ...x, id: id || uid(), subjectId, date, start });
      A.setExam({ dataset: { id: rec.id } }, null, true);
      closeModal(); commit();
      if (!id) itemsModal(rec.id, 'q');
    });
}
/* Разбор вставленного списка: одна строка — один пункт; номера и маркеры в начале убираются */
const Q_NUM = /^(?:(?:вопрос|задача|№)\s*№?\s*)?\d{1,3}(?:\s*[.):](?!\d)\s*|\t\s*)(?=\S)/i, Q_BUL = /^[-–—•*·▪●]\s+(?=\S)/, Q_LONE = /^(?:вопрос|задача)?\s*№?\s*\d{1,3}\s*[.):]?$/i;
/* формула, занимающая несколько строк, не должна распасться на разные пункты */
const oneLineTex = t => t.replace(/\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\\begin\{([a-zA-Z]+\*?)\}[\s\S]+?\\end\{\1\}/g, m => m.length > 3000 || m.split('\n').slice(1).some(l => Q_NUM.test(l.trim())) ? m : m.replace(/\s*\r?\n\s*/g, ' '));
function parseQs(text, join) {
  const out = []; let loose = 0, nums = 0, lone = false;
  oneLineTex(text).split(/\r\n?|[\n\u000b\u2028\u2029]/).map(l => l.trim()).filter(Boolean).forEach(l => {
    if (Q_LONE.test(l)) { lone = true; return; }        // номер отдельной строкой (так копируется из таблиц)
    const num = lone || Q_NUM.test(l), t = l.replace(Q_NUM, '').replace(Q_BUL, '').replace(/\s+/g, ' ');
    lone = false; if (num) nums++; else if (nums) loose++;
    if (join && !num && nums) out[out.length - 1] += ' ' + t; else out.push(t);
  });
  return { list: out, mixed: nums > 1 && loose > 0 };
}
const TEX_HINT = 'Формулы LaTeX показываются как в учебнике: $E = mc^2$ в строке, $$…$$ на отдельной.';
const cleanText = t => (t || '').replace(/\r/g, '').replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
/* Добавление вопросов ('q') или задач ('p'): списком или по одной, с картинками */
function itemsModal(examId, k) {
  const x = byId('exams', examId); if (!x) return;
  const K = KIND[k], one = k === 'p';
  draft = { files: [], pending: [], removed: [], img: true };
  const f = openModal(`${K.many}: ${examName(x)}`, `
    <div class="seg"><input type="radio" name="how" id="h1" value="list" ${one ? '' : 'checked'} data-change="qHow"><label for="h1">Списком</label>
      <input type="radio" name="how" id="h2" value="one" ${one ? 'checked' : ''} data-change="qHow"><label for="h2">${one ? 'С картинкой' : 'По одному'}</label></div>
    <div id="qList" class="${one ? 'hidden' : ''}">
      <label class="f">Список<textarea id="qText" name="text" rows="10" placeholder="Вставьте всё сразу.&#10;Каждая строка — ${one ? 'отдельная задача' : 'отдельный вопрос'}."></textarea></label>
      <label class="chkrow hidden" id="qJoin"><input type="checkbox" name="join" ${one ? 'checked' : ''} data-change="qPreview"> Присоединять строки без номера к предыдущ${one ? 'ей задаче' : 'ему вопросу'}</label>
      <div id="qPrev" class="note" aria-live="polite" data-k="${k}" style="margin:-4px 0 14px"></div></div>
    <div id="qOne" class="${one ? '' : 'hidden'}">${oneHtml('', k)}
      <label class="chkrow hidden" id="qEach"><input type="checkbox" name="each"> Каждая картинка — ${one ? 'отдельная задача' : 'отдельный вопрос'}</label></div>
    <div class="buttons"><button class="btn primary grow">Добавить</button></div>`,
    async fd => {
      let n = ofK(qsOf(examId), k).reduce((m, q) => Math.max(m, q.n || 0), 0);
      const add = (text, files = []) => upsert('questions', { id: uid(), examId, kind: k, n: ++n, text, files, st: 'new', at: 0, day: '' });
      let cnt = 1;
      if (fd.get('how') === 'list') {
        const { list } = parseQs(fd.get('text') || '', !!fd.get('join'));
        if (!list.length) throw new Error('Вставьте хотя бы одну строку');
        list.forEach(t => add(t)); cnt = list.length;
      } else {
        const text = cleanText(fd.get('one')), pics = [...draft.pending];
        if (!text && !pics.length) throw new Error('Напишите текст или добавьте картинку');
        const ids = await uploadImgs(pics);
        if (fd.get('each') && ids.length > 1) { ids.forEach((id, i) => add(i ? '' : text, [id])); cnt = ids.length; } else add(text, ids);
      }
      ui.qk = k; closeModal(); commit(); toast('Добавлено: ' + plK(cnt, k));
    });
  C.qPreview(); if (!one) $('#qText', f).focus();
}
/* Поле текста с просмотром формул и картинки — общее для добавления и правки */
const oneHtml = (text, k) => `<label class="f">Текст${k === 'p' ? ' <span class="opt">(можно только картинку)</span>' : ''}<textarea id="qOneText" name="one">${esc(text)}</textarea></label>
    <div id="qLive" class="qlive hidden"></div>
    <div class="files"><div id="att">${attHtml()}</div>${dropHtml('pickImg').replace('type="file"', 'type="file" accept="image/*"').replace('Перетащите файлы сюда', 'Добавить картинку').replace('или нажмите, чтобы выбрать · Ctrl+V — вставить из буфера', 'Нажмите, перетащите или вставьте через Ctrl+V')}</div>`;
/* ---------- Сессия: импорт и экспорт ---------- */
const SES_APP = 'planner-session';
/* Файл: экзамены, предметы, вопросы и задачи; картинки вложены внутрь. prog — вместе с отметками */
async function sessionFile(ids, pics, prog) {
  const ex = live('exams').filter(x => ids.includes(x.id)), qs = ex.flatMap(x => qsOf(x.id)), sub = new Set(ex.map(x => x.subjectId));
  const out = { app: SES_APP, v: 1, saved: new Date().toISOString(), progress: prog,
    subjects: live('subjects').filter(s => sub.has(s.id)).map(({ id, name, color }) => ({ id, name, color })),
    exams: ex.map(x => ({ id: x.id, subjectId: x.subjectId, title: examName(x), date: x.date, start: x.start, u: x.u, ...(prog ? { off: x.off || [] } : {}) })),
    questions: qs.map(q => ({ id: q.id, examId: q.examId, kind: kindOf(q), n: q.n, text: q.text, files: q.files || [], u: q.u, ...(prog ? { st: q.st || 'new', at: q.at || 0, day: q.day || '' } : {}) })), images: {} };
  let miss = 0, ask = true;
  if (pics) for (const fid of new Set(qs.flatMap(q => q.files || []))) {
    const f = byId('files', fid); if (!f) continue;
    let u = null; try { u = await imgLoad(fid, ask); } catch (e) { ask = false; }
    if (!u) { miss++; continue; }
    const b = await (await fetch(u)).blob();
    out.images[fid] = { name: f.name, data: await new Promise((r, j) => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.onerror = j; fr.readAsDataURL(b); }) };
  }
  return { out, miss };
}
/* Файл мог прислать кто угодно, поэтому берём только известные поля и проверяем каждое */
function readSession(text) {
  let j; try { j = JSON.parse(text); } catch (e) { throw new Error('Не удалось прочитать файл: он повреждён или это не файл планера'); }
  if (!j || !Array.isArray(j.exams) || !Array.isArray(j.questions)) throw new Error('В этом файле нет данных «Сессии»');
  const okId = v => typeof v === 'string' && /^[\w-]{1,60}$/.test(v), str = (v, n) => typeof v === 'string' ? v.slice(0, n) : '', num = v => Number.isFinite(+v) ? +v : 0;
  const okD = v => typeof v === 'string' && /^\d{4}-\d\d-\d\d$/.test(v) && ymd(parseYmd(v)) === v, now = Date.now(), prog = j.progress !== false;
  const list = a => (Array.isArray(a) ? a : []).filter(x => x && !x.d && okId(x.id));
  const subjects = list(j.subjects).map(s => ({ id: s.id, name: str(s.name, 80).trim(), color: /^#[0-9a-f]{6}$/i.test(s.color) ? s.color : COLORS[0] })).filter(s => s.name);
  const exams = list(j.exams).filter(x => okD(x.date) && okD(x.start) && x.start < x.date && parseYmd(x.date) - parseYmd(x.start) <= 371 * 864e5)
    .map(x => ({ id: x.id, subjectId: okId(x.subjectId) ? x.subjectId : null, title: str(x.title, 80), date: x.date, start: x.start, u: Math.min(num(x.u), now), ...(prog ? { off: (Array.isArray(x.off) ? x.off : []).filter(okD) } : {}) }));
  const questions = list(j.questions).filter(q => okId(q.examId)).map(q => ({ id: q.id, examId: q.examId, kind: q.kind === 'p' ? 'p' : 'q', n: num(q.n), text: str(q.text, 20000), files: (Array.isArray(q.files) ? q.files : []).filter(okId), u: Math.min(num(q.u), now),
    ...(prog ? { st: /^[a-z]{1,20}$/.test(q.st) ? q.st : 'new', at: Math.min(num(q.at), now), day: okD(q.day) ? q.day : '' } : {}) }));
  const images = {};
  Object.entries(j.images && typeof j.images === 'object' ? j.images : {}).forEach(([k, v]) => { if (okId(k) && v && /^data:image\/(png|jpeg|webp|gif);base64,/.test(v.data)) images[k] = { name: str(v.name, 200) || 'Картинка', data: v.data }; });
  if (!exams.length) throw new Error('В файле нет экзаменов с правильными датами');
  return { subjects, exams, questions, images };
}
/* Что изменит импорт: чего нет — добавится (и удалённое вернётся), что есть — заменится, только если в файле новее */
function sessionDiff(D) {
  const pick = (c, x) => { const l = byId(c, x.id); return !l ? 'new' : (x.u || 0) > (l.u || 0) ? 'upd' : 'same'; };
  const ids = new Set(D.exams.map(x => x.id)), qs = D.questions.filter(q => ids.has(q.examId)).map(q => ({ q, how: pick('questions', q) }));
  const exams = D.exams.map(x => ({ x, how: pick('exams', x), qs: qs.filter(o => o.q.examId === x.id) }));
  const need = new Set(qs.filter(o => o.how !== 'same').flatMap(o => o.q.files).filter(f => !byId('files', f)));
  return { exams, qs, pics: [...need].filter(f => D.images[f]), lost: [...need].filter(f => !D.images[f]).length, any: exams.some(e => e.how !== 'same') || qs.some(o => o.how !== 'same') };
}
async function applySession(D, withPics) {
  const df = sessionDiff(D), map = new Map();
  if (withPics && df.pics.length) {
    const files = await Promise.all(df.pics.map(async f => { const b = await (await fetch(D.images[f].data)).blob(); return new File([b], D.images[f].name, { type: b.type }); }));
    (await uploadImgs(files)).forEach((id, i) => map.set(df.pics[i], id));
  }
  const subId = x => {
    if (subj(x.subjectId)) return x.subjectId;
    const s = D.subjects.find(v => v.id === x.subjectId), name = (s && s.name || x.title).trim(); if (!name) return null;
    const same = live('subjects').find(v => v.name.trim().toLowerCase() === name.toLowerCase());
    return same ? same.id : upsert('subjects', { id: uid(), name, color: s ? s.color : COLORS[live('subjects').length % COLORS.length] }).id;
  };
  df.exams.filter(e => e.how !== 'same').forEach(({ x }) => upsert('exams', { ...(byId('exams', x.id) || {}), ...x, subjectId: subId(x) }));
  df.qs.filter(o => o.how !== 'same').forEach(({ q }) => {
    const old = byId('questions', q.id), files = q.files.map(f => byId('files', f) ? f : map.get(f)).filter(Boolean);
    if (old) (old.files || []).filter(f => !files.includes(f)).forEach(removeImg);
    upsert('questions', { ...(old || { st: 'new', at: 0, day: '' }), ...q, files });
  });
  return df;
}
function sessionIO() {
  const list = examsSorted(), cur = list.find(x => x.id === ui.ex), imp = !list.length;
  let D = null, df = null;
  draft = { files: [], pending: [], removed: [], onFiles: fs => take(fs[0]) };
  const pics = live('questions').some(q => (q.files || []).length);
  const f = openModal('Импорт и экспорт', `
    <div class="seg"><input type="radio" name="io" id="io1" value="exp" ${imp ? 'disabled' : 'checked'}><label for="io1">Сохранить в файл</label>
      <input type="radio" name="io" id="io2" value="imp" ${imp ? 'checked' : ''}><label for="io2">Загрузить из файла</label></div>
    <div id="ioExp" class="${imp ? 'hidden' : ''}">
      <label class="f">Что сохранить<select name="what"><option value="all">Все экзамены (${list.length})</option>${list.map(x => `<option value="${x.id}" ${cur === x ? 'selected' : ''}>${esc(examName(x))}, ${esc(fmtDate(parseYmd(x.date)))}</option>`).join('')}</select></label>
      <label class="chkrow"><input type="checkbox" name="prog" checked> Вместе с отметками и выходными</label>
      ${pics ? '<label class="chkrow"><input type="checkbox" name="pics" checked> Вместе с картинками</label>' : ''}
      <div class="note" style="margin:-4px 0 14px">В файл попадут даты, вопросы и задачи. Если отдаёте его другому человеку, снимите галочку с отметок.</div></div>
    <div id="ioImp" class="${imp ? '' : 'hidden'}">
      <label class="drop"><input type="file" accept=".json,application/json" hidden>${UPL}<b id="ioName">Выбрать файл</b><span>Нажмите или перетащите сюда файл, сохранённый из «Сессии»</span></label>
      <div id="ioPrev" aria-live="polite"></div>
      <label class="chkrow hidden" id="ioPics"><input type="checkbox" name="ipics"> <span></span></label></div>
    <div class="buttons"><button class="btn primary grow">${imp ? 'Загрузить' : 'Сохранить файл'}</button></div>`,
    async fd => {
      if (fd.get('io') === 'imp') {
        if (!D) throw new Error('Сначала выберите файл');
        if (!df.any) { closeModal(); return toast('Всё из этого файла уже есть'); }
        await applySession(D, !!fd.get('ipics'));
        ui.ex = D.exams.length > 1 ? 'all' : D.exams[0].id; ui.pday = null; ui.qf = 'all'; lsSet('planner.exam', ui.ex);
        closeModal(); commit(); toast('Загружено из файла');
        return;
      }
      const w = fd.get('what'), btn = $('button.primary', f); btn.textContent = 'Готовлю файл…';
      try {
        const { out, miss } = await sessionFile(w === 'all' ? list.map(x => x.id) : [w], !!fd.get('pics'), !!fd.get('prog'));
        await saveBlob(new Blob([JSON.stringify(out)], { type: 'application/json' }), `Сессия ${w === 'all' ? '' : examName(byId('exams', w)).replace(/[\\/:*?"<>|]/g, '') + ' '}${ymd(new Date())}.json`);
        closeModal(); toast(miss ? `Файл сохранён, но без картинок: ${miss}. Войдите в Google и повторите` : APP ? 'Файл готов' : 'Файл сохранён');
      } finally { btn.textContent = 'Сохранить файл'; }
    });
  async function take(file) {
    if (!file) return;
    D = df = null; $('#ioName', f).textContent = file.name; $('#ioPics', f).classList.add('hidden');
    try { D = readSession(await file.text()); } catch (e) { $('#ioPrev', f).innerHTML = `<div class="note od" style="margin:0 0 14px">${esc(errText(e))}</div>`; return; }
    df = sessionDiff(D);
    $('#ioPrev', f).innerHTML = df.exams.map(e => {
      const k = h => e.qs.filter(o => o.how === h).map(o => o.q), a = cntTxt(k('new')), u = cntTxt(k('upd')), all = cntTxt(e.qs.map(o => o.q));
      const s = e.how === 'new' ? 'Добавится: ' + (all || 'экзамен без вопросов') : [a && 'Добавится: ' + a, u && 'Обновится: ' + u, e.how === 'upd' && 'Обновятся даты'].filter(Boolean).join('. ') || 'Без изменений, всё уже есть';
      const sb = D.subjects.find(v => v.id === e.x.subjectId);
      return `<div class="item"><div class="body" style="cursor:default"><div class="t">${esc(sb ? sb.name : examName(e.x))}</div><div class="m">Экзамен ${esc(fmtDateFull(e.x.date))}. ${esc(s)}</div></div></div>`;
    }).join('') + (df.lost ? `<div class="note" style="margin:0 0 12px">Картинок нет в файле: ${df.lost}. Эти пункты загрузятся без них.</div>` : '');
    const c = $('#ioPics', f); c.classList.toggle('hidden', !df.pics.length); $('input', c).checked = !!meta.signedIn && df.pics.length > 0;
    $('span', c).textContent = `Загрузить картинки (${df.pics.length})` + (meta.signedIn ? '' : ' — нужен вход в Google');
  }
  f.addEventListener('change', e => {
    if (e.target.type === 'file') { take(e.target.files[0]); e.target.value = ''; }
    if (e.target.name === 'io') { const i = e.target.value === 'imp'; $('#ioImp', f).classList.toggle('hidden', !i); $('#ioExp', f).classList.toggle('hidden', i); $('button.primary', f).textContent = i ? 'Загрузить' : 'Сохранить файл'; }
  });
}
function questionModal(id) {
  const q = byId('questions', id), x = q && byId('exams', q.examId); if (!x) return;
  const P = examPlan(x), days = P.days.filter(m => !m.past), done = qDone(q), k = kindOf(q);
  draft = { files: (q.files || []).filter(f => byId('files', f)), pending: [], removed: [], img: true };
  openModal(`${KIND[k].one} ${P.num.get(id)}`, `${oneHtml(q.text, k)}
    <div class="seg">${Object.entries(KIND[k].st).map(([v, l]) => `<input type="radio" name="st" id="st-${v}" value="${v}" ${(q.st || 'new') === v ? 'checked' : ''}><label for="st-${v}">${l}</label>`).join('')}</div>
    ${!done && days.length ? `<label class="f">День подготовки<select name="day"><option value="">Автоматически${P.when.get(id) && q.day !== P.when.get(id) ? ' — ' + esc(fmtDateFull(P.when.get(id))) : ''}</option>${days.map(m => `<option value="${m.d}" ${q.day === m.d ? 'selected' : ''}>${esc(fmtDateFull(m.d))}${m.off ? ' (выходной)' : ''}</option>`).join('')}</select></label>` : ''}
    <div class="buttons"><button class="btn primary grow">Сохранить</button><button type="button" class="btn danger" data-act="delQ" data-id="${id}">Удалить</button></div>`,
    async fd => {
      const text = cleanText(fd.get('one'));
      if (!text && !draft.files.length && !draft.pending.length) throw new Error('Напишите текст или добавьте картинку');
      const { files, removed, pending } = draft, ids = await uploadImgs([...pending]);
      removed.forEach(removeImg);
      const st = fd.get('st') || q.st || 'new', cur = byId('questions', id) || q;
      upsert('questions', { ...cur, text, files: [...files, ...ids], st, at: st === (cur.st || 'new') ? cur.at : st === 'new' ? 0 : Date.now(), day: fd.has('day') ? fd.get('day') : cur.day });
      closeModal(); commit();
    });
  hydrateImgs($('#modal-root')); C.qLive();
}

function libModal(id) {
  const x = id ? byId('library', id) : { kind: 'file' };
  if (!x) return;
  const f = x.kind === 'file' && x.fileId ? byId('files', x.fileId) : null;
  draft = { files: [], pending: [], removed: [] };
  openModal(id ? 'Материал' : 'Новый материал', `
    ${id ? '' : `<div class="seg"><input type="radio" name="kind" id="m1" value="file" checked data-change="libKind"><label for="m1">Файл</label><input type="radio" name="kind" id="m2" value="link" data-change="libKind"><label for="m2">Ссылка</label></div>`}
    <div id="libFile" class="${x.kind === 'link' ? 'hidden' : ''}">${id ? `<div class="item"><div class="body"><div class="t">${f ? esc(f.name) : 'Файл удалён'}</div><div class="m">${f ? fmtSize(f.size) : ''}</div></div>${f ? `<button type="button" class="btn small" data-act="openFile" data-id="${f.id}">Открыть</button>` : ''}</div>`
      : `<div class="files"><div id="att">${attHtml()}</div>${dropHtml('pickLib')}</div>`}</div>
    <div id="libLink" class="${x.kind === 'link' ? '' : 'hidden'}"><label class="f">Адрес ссылки<input name="url" type="url" value="${esc(x.url)}" placeholder="https://"></label></div>
    <label class="f">Название<input name="title" value="${esc(x.title)}" maxlength="200" autocomplete="off" placeholder="Если не указано — имя файла"></label>
    ${subjectSelect(x.subjectId)}
    <label class="f">Заметка<textarea name="note" maxlength="2000">${esc(x.note)}</textarea></label>
    <div class="buttons"><button class="btn primary grow">Сохранить</button>${id ? `<button type="button" class="btn danger" data-act="delLib" data-id="${id}">Удалить</button>` : ''}</div>`,
    async fd => {
      const kind = id ? x.kind : fd.get('kind'), subjectId = resolveSubject(fd);
      const title = (fd.get('title') || '').trim(), note = (fd.get('note') || '').trim();
      if (id) {
        if (!title) throw new Error('Введите название');
        if (kind === 'link') { const url = (fd.get('url') || '').trim(); if (!/^https?:\/\//i.test(url)) throw new Error('Адрес должен начинаться с http:// или https://'); x.url = url; }
        upsert('library', { ...x, title, subjectId, note });
      } else if (kind === 'link') {
        const url = (fd.get('url') || '').trim();
        if (!/^https?:\/\//i.test(url)) throw new Error('Адрес должен начинаться с http:// или https://');
        if (!title) throw new Error('Введите название');
        upsert('library', { id: uid(), kind: 'link', title, url, subjectId, note });
      } else {
        if (!draft.pending.length) throw new Error('Выберите файл');
        const many = draft.pending.length > 1;
        for (const file of draft.pending) {
          const rec = await uploadAndRecord(file);
          upsert('library', { id: uid(), kind: 'file', title: many || !title ? file.name : title, fileId: rec.id, subjectId, note });
        }
      }
      closeModal(); commit();
    });
}

function subjectsModal() {
  const rows = () => live('subjects').map(s => `<div class="subj-row"><input type="color" value="${esc(s.color)}" data-change="subjColor" data-id="${s.id}" aria-label="Цвет">
    <input type="text" value="${esc(s.name)}" maxlength="80" data-change="subjName" data-id="${s.id}" aria-label="Название">
    <button type="button" class="btn small danger" data-act="delSubject" data-id="${s.id}">Удалить</button></div>`).join('') || '<div class="empty">Предметов пока нет.</div>';
  const f = openModal('Предметы', `<div id="subjList">${rows()}</div>
    <div class="subj-row" style="margin-top:12px"><input type="text" id="newSubjName" placeholder="Новый предмет" maxlength="80"><button type="button" class="btn primary small" data-act="addSubj">Добавить</button></div>
    <div class="note">Цвет помогает отличать предметы в расписании и неделе.</div>`, () => closeModal());
  f.refresh = () => { $('#subjList').innerHTML = rows(); };
  subjectsModal.form = f;
}

/* =====================================================================
   Действия (клики) и изменения полей
   ===================================================================== */
const A = {
  tab(el) { ui.tab = el.dataset.v; lsSet('planner.tab', ui.tab); window.scrollTo(0, 0); render(); },
  monthGo(el) { const v = +el.dataset.v; ui.mo = v === 0 ? 0 : ui.mo + v; ui.md = null; render(); },
  calDay(el) { ui.md = el.dataset.date; render(); const c = $('.cal-day'); if (c && window.matchMedia('(max-width:859px)').matches) c.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); },
  newTaskOn(el) { taskModal(null, { due: el.dataset.date }); },
  weekGo(el) { const v = +el.dataset.v; ui.wo = v === 0 ? 0 : ui.wo + v; render(); },
  setSP(el) { ui.sp = el.dataset.v; render(); },
  allNoDate() { ui.tf = 'nodate'; ui.tab = 'tasks'; render(); },
  setTF(el) { ui.tf = el.dataset.v; render(); },
  libSubj(el) { ui.ls = el.dataset.v; render(); },
  newTask() { taskModal(null); },
  editTask(el) { taskModal(el.dataset.id); },
  togglePlan(el) {
    const t = byId('tasks', el.dataset.id); if (!t) return;
    upsert('tasks', { ...t, plan: !t.plan, planAt: t.plan ? 0 : Date.now() }); commit();
  },
  toggleSub(el) {
    const t = byId('tasks', el.dataset.id); if (!t) return;
    upsert('tasks', { ...t, subs: (t.subs || []).map(x => x.id === el.dataset.sid ? { ...x, done: !x.done } : x) }); commit();
  },
  addSub() {
    const l = $('#subList'); if (!l) return;
    l.insertAdjacentHTML('beforeend', subRow({ id: uid(), text: '', done: false }));
    l.lastElementChild.querySelector('.subt').focus();
  },
  subRm(el) { el.closest('.subrow').remove(); },
  subTick(el) { const r = el.closest('.subrow'); const on = r.classList.toggle('done'); el.innerHTML = on ? CHECK : ''; },
  clearDue() { const i = $('input[name=due]'); if (i) i.value = ''; },
  toggleTask(el) {
    const t = byId('tasks', el.dataset.id); if (!t) return;
    upsert('tasks', { ...t, done: !t.done, doneAt: t.done ? 0 : Date.now() }); commit();
  },
  delTask(el) {
    if (!confirm('Удалить задачу вместе с вложениями?')) return;
    const t = byId('tasks', el.dataset.id);
    if (t) { (t.files || []).forEach(removeFile); tomb('tasks', t.id); }
    closeModal(); commit();
  },
  newExam() { examModal(null); },
  sesIO() { sessionIO(); },
  editExam(el) { examModal(el.dataset.id); },
  setExam(el, e, quiet) { ui.ex = el.dataset.id; ui.pday = null; ui.ppast = false; ui.qf = 'all'; lsSet('planner.exam', ui.ex); if (quiet) return;
    const l = ($('.exsel') || {}).scrollLeft || 0; render(); const b = $('.exsel'); if (!b) return;
    b.scrollLeft = l; const on = $('.exc.on', b); if (on) on.scrollIntoView({ block: 'nearest', inline: 'nearest' }); },
  delExam(el) {
    const x = byId('exams', el.dataset.id); if (!x) return;
    const qs = qsOf(x.id);
    if (!confirm(`Удалить экзамен «${examName(x)}»${qs.length ? ' вместе с вопросами и задачами (' + qs.length + ')' : ''}?`)) return;
    qs.forEach(dropQ); tomb('exams', x.id); closeModal(); commit();
  },
  newQs(el) { itemsModal(el.dataset.id, el.dataset.k === 'p' ? 'p' : 'q'); },
  clearQs(el) {
    const qs = qsOf(el.dataset.id);
    if (!confirm(`Удалить все вопросы и задачи (${qs.length}) вместе с отметками и картинками?`)) return;
    qs.forEach(dropQ); closeModal(); commit();
  },
  editQ(el) { questionModal(el.dataset.id); },
  delQ(el) { const q = byId('questions', el.dataset.id); if (!q || !confirm(kindOf(q) === 'p' ? 'Удалить эту задачу?' : 'Удалить этот вопрос?')) return; dropQ(q); closeModal(); commit(); },
  toggleQ(el) {
    const q = byId('questions', el.dataset.id); if (!q) return;
    const on = !qDone(q); upsert('questions', { ...q, st: on ? 'written' : 'new', at: on ? Date.now() : 0 }); commit();
  },
  openDay(el) { ui.pday = ui.pday === el.dataset.d ? null : el.dataset.d; render(); },
  togglePast() { ui.ppast = !ui.ppast; render(); },
  setQK(el) { ui.qk = el.dataset.v; ui.qf = 'all'; render(); },
  async viewImg(el) {
    try {
      const u = await imgLoad(el.dataset.id, true); if (!u) return toast('Картинка не найдена');
      $$(`.qimg[data-id="${el.dataset.id}"]:not(.ok)`).forEach(b => setImg(b, u)); lightbox(u); hydrateImgs();
    } catch (e) { toast(errText(e)); }
  },
  setQF(el) { ui.qf = el.dataset.v; render(); },
  toggleOff(el) {
    const x = byId('exams', el.dataset.id); if (!x) return;
    const d = el.dataset.d, off = x.off || [];
    upsert('exams', { ...x, off: off.includes(d) ? off.filter(k => k !== d) : [...off, d] }); commit();
  },
  newLink() { linkModal(null); },
  async openLocal(el, e) {
    e.preventDefault();
    const l = byId('links', el.dataset.id); if (!l) return;
    const w = APP ? null : window.open('about:blank', '_blank');
    try {
      const rec = await idb.get(l.fileKey);
      if (!rec) { if (w) w.close(); toast('Этого файла нет на этом устройстве — выберите его заново'); linkModal(l.id); return; }
      if (APP) return await appFile(new Blob([rec.blob], { type: rec.type }), rec.name || l.fileName, 'open');
      const url = URL.createObjectURL(new Blob([rec.blob], { type: rec.type }));
      if (w) w.location.href = url; else window.location.href = url;
      setTimeout(() => URL.revokeObjectURL(url), 120000);
    } catch (err) { if (w) w.close(); toast('Не удалось открыть файл'); }
  },
  toggleLink(el) { const l = byId('links', el.dataset.id); if (l) { upsert('links', { ...l, hidden: !l.hidden }); commit(); } },
  editLink(el) { linkModal(el.dataset.id); },
  delLink(el) { if (!confirm('Удалить ссылку из меню?')) return; const l = byId('links', el.dataset.id); if (l && l.fileKey) idb.del(l.fileKey).catch(() => {}); tomb('links', el.dataset.id); closeModal(); commit(); },
  newClass() { classModal(null); },
  newClassOn(el) { classModal(null, { date: el.dataset.date }); },
  editClass(el) { classModal(el.dataset.id); },
  classMenu(el) { classMenu(el.dataset.id, el.dataset.date); },
  subjTask(el) { closeModal(); taskModal(null, { kind: 'study', subjectId: el.dataset.sid || undefined, due: el.dataset.date }); },
  pickDate(el, e) { const i = $('input', el); if (e.target !== i) { try { i.showPicker(); } catch (x) { i.focus(); } } },
  delClass(el) { if (!confirm('Удалить эту пару?')) return; tomb('classes', el.dataset.id); closeModal(); commit(); },
  newLib() { libModal(null); },
  editLib(el) { libModal(el.dataset.id); },
  openLib(el) {
    const x = byId('library', el.dataset.id); if (!x) return;
    if (x.kind === 'link') { if (APP) APP.openUrl(x.url); else window.open(x.url, '_blank', 'noopener'); } else openFile(x.fileId);
  },
  delLib(el) {
    if (!confirm('Удалить материал (и файл с Google Drive)?')) return;
    const x = byId('library', el.dataset.id);
    if (x) { if (x.fileId) removeFile(x.fileId); tomb('library', x.id); }
    closeModal(); commit();
  },
  openFile(el) { openFile(el.dataset.id); },
  rmAtt(el) { draft.files = draft.files.filter(f => f !== el.dataset.v); draft.removed.push(el.dataset.v); refreshAtt(); },
  rmPend(el) { draft.pending.splice(+el.dataset.v, 1); refreshAtt(); },
  subjects() { subjectsModal(); },
  addSubj() {
    const i = $('#newSubjName'), n = i.value.trim(); if (!n) return;
    addSubject(n); persist(); meta.dirty = true; saveMeta(); subjectsModal.form.refresh(); i.value = ''; scheduleSync();
  },
  delSubject(el) {
    const id = el.dataset.id, s = subj(id); if (!s) return;
    if (!confirm(`Удалить предмет «${s.name}» и все его пары из расписания?`)) return;
    live('classes').filter(c => c.subjectId === id).forEach(c => tomb('classes', c.id));
    live('tasks').filter(t => t.subjectId === id).forEach(t => upsert('tasks', { ...t, subjectId: null }));
    live('library').filter(x => x.subjectId === id).forEach(x => upsert('library', { ...x, subjectId: null }));
    live('exams').filter(x => x.subjectId === id).forEach(x => upsert('exams', { ...x, subjectId: null, title: s.name }));
    tomb('subjects', id); persist(); meta.dirty = true; saveMeta(); subjectsModal.form.refresh(); scheduleSync();
  },
  async signIn() {
    try { await getToken(true); syncNow(); render(); } catch (e) { toast(errText(e)); }
  },
  async syncNow() { if (APP) { try { await getToken(true); } catch (e) { syncState = 'err'; syncErr = errText(e); renderSync(); return; } } syncNow(); },
  signOut() {
    if (!confirm('Выйти из Google? Данные останутся на этом устройстве и на вашем Drive.')) return;
    if (APP) APP.signOut();
    try { if (token && window.google) google.accounts.oauth2.revoke(token, () => {}); } catch (e) { /* ок */ }
    token = null; tokenExp = 0; meta.signedIn = false; saveMeta();
    try { localStorage.removeItem(SS_TOKEN); sessionStorage.removeItem(SS_TOKEN); } catch (e) { /* ок */ }
    syncState = 'idle'; render();
  },
  exportData() {
    const blob = new Blob([JSON.stringify(S, null, 2)], { type: 'application/json' });
    saveBlob(blob, `planner-${ymd(new Date())}.json`);
  },
  overlay(el, e) { if (e.target === el) closeModal(); },
  closeModal
};
const C = {
  monthDate(el) {
    if (!el.value) return;
    const d = parseYmd(el.value), n = new Date();
    ui.mo = (d.getFullYear() - n.getFullYear()) * 12 + d.getMonth() - n.getMonth(); ui.md = el.value; render();
  },
  weekDate(el) {
    if (!el.value) return;
    ui.wo = Math.round((mondayOf(parseYmd(el.value)) - mondayOf(new Date())) / (7 * 864e5)); render();
  },
  setTomorrow(el) { S.settings = { ...S.settings, tomorrowAfter: el.value, u: Date.now() }; commit(); },
  qPreview() {
    const t = $('#qText'); if (!t) return;
    const { list, mixed } = parseQs(t.value, $('input[name=join]').checked), k = $('#qPrev').dataset.k;
    $('#qJoin').classList.toggle('hidden', !mixed);
    $('#qPrev').innerHTML = !list.length ? 'Номера в начале строк уберутся сами, порядок сохранится. ' + esc(TEX_HINT)
      : `<b>Получится: ${plK(list.length, k)}</b><div class="qcut">Первый пункт: ${tex(list[0])}</div>${list.length > 1 ? `<div class="qcut">Последний: ${tex(list[list.length - 1])}</div>` : ''}`;
  },
  qLive() {
    const t = $('#qOneText'), b = $('#qLive'); if (!t || !b) return;
    const on = hasTex(t.value); b.classList.toggle('hidden', !on); b.innerHTML = on ? tex(cleanText(t.value)) : '';
  },
  qHow(el) { const l = el.value === 'list'; $('#qList').classList.toggle('hidden', !l); $('#qOne').classList.toggle('hidden', l); },
  setSession(el) { S.settings = { ...S.settings, session: el.checked, u: Date.now() }; commit(); },
  setStart(el) { S.settings = { ...S.settings, start: el.value, u: Date.now() }; commit(); },
  setFirstWeek(el) { const n = parseInt(el.value, 10); S.settings = { ...S.settings, firstWeek: isNaN(n) ? 1 : n, u: Date.now() }; commit(); },
  subjSel(el) {
    const w = $('#newSubjWrap'); w.classList.toggle('hidden', el.value !== '__new');
    if (el.value === '__new') $('input', w).focus();
  },
  linkKind(el) { $('#lkUrl').classList.toggle('hidden', el.value !== 'url'); $('#lkFile').classList.toggle('hidden', el.value !== 'file'); $('input[name=url]').required = el.value === 'url'; },
  linkFile(el) { const f = el.files[0]; if (!f) return; linkFilePick = f; $('#lkName').textContent = f.name; const t = $('input[name=title]'); if (!t.value.trim()) t.value = f.name.replace(/\.[^.]+$/, '').slice(0, 24); },
  repeatSel(el) {
    const once = el.value === 'once';
    $('#onceArea').classList.toggle('hidden', !once); $('#dayWrap').classList.toggle('hidden', once); $('#parityWrap').classList.toggle('hidden', once);
    $('input[name=date]').required = once;
  },
  kindSel(el) { $('#subjArea').classList.toggle('hidden', el.value !== 'study'); $('#colorArea').classList.toggle('hidden', el.value !== 'extra'); },
  libKind(el) { $('#libFile').classList.toggle('hidden', el.value !== 'file'); $('#libLink').classList.toggle('hidden', el.value !== 'link'); },
  pickAtt(el) { draft.pending.push(...el.files); el.value = ''; refreshAtt(); },
  pickImg(el) { draft.pending.push(...el.files); el.value = ''; refreshAtt(); },
  pickLib(el) { draft.pending.push(...el.files); el.value = ''; refreshAtt(); },
  subjName(el) { const s = subj(el.dataset.id); const n = el.value.trim(); if (s && n) { upsert('subjects', { ...s, name: n }); persist(); meta.dirty = true; saveMeta(); scheduleSync(); } },
  subjColor(el) { const s = subj(el.dataset.id); if (s) { upsert('subjects', { ...s, color: el.value }); persist(); meta.dirty = true; saveMeta(); scheduleSync(); } },
  async importData(el) {
    const file = el.files[0]; el.value = ''; if (!file) return;
    try {
      const j = JSON.parse(await file.text());
      if (!j || !j.v || !j.settings) throw new Error('bad');
      mergeState(S, j); commit(); toast('Копия загружена и объединена с текущими данными');
    } catch (e) { toast('Не удалось прочитать файл копии'); }
  }
};

document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]');
  if (el && A[el.dataset.act]) { A[el.dataset.act](el, e); }
});
document.addEventListener('change', e => {
  const el = e.target.closest('[data-change]');
  if (el && C[el.dataset.change]) C[el.dataset.change](el, e);
});
document.addEventListener('input', e => {
  if (e.target.id === 'lq') { ui.lq = e.target.value; $('#lib-list').innerHTML = libList(); }
  if (e.target.id === 'qText') C.qPreview();
  if (e.target.id === 'qOneText') C.qLive();
});
/* Перетаскивание и вставка файлов в поля вложений */
const dropZone = () => { const z = $('#modal-root .drop'); return z && z.offsetParent !== null ? z : null; };
function addFiles(files) {
  const list = [...files].filter(f => f && f.size >= 0);
  if (!list.length) return;
  if (draft.onFiles) return draft.onFiles(list);
  const stamp = () => { const d = new Date(); return `${ymd(d)} ${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`; };
  list.forEach((f, i) => {
    const generic = /^image\.(png|jpe?g|gif|webp)$/i.test(f.name);
    draft.pending.push(generic ? new File([f], `Снимок ${stamp()}${list.length > 1 ? '-' + (i + 1) : ''}.${f.name.split('.').pop().toLowerCase()}`, { type: f.type }) : f);
  });
  refreshAtt(); toast(`Добавлено файлов: ${list.length}`);
}
const hasFiles = e => e.dataTransfer && [...(e.dataTransfer.types || [])].includes('Files');
['dragenter', 'dragover'].forEach(t => document.addEventListener(t, e => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  const z = dropZone(); if (z) { e.dataTransfer.dropEffect = 'copy'; z.classList.add('over'); }
}));
document.addEventListener('dragleave', e => {
  if (e.relatedTarget && e.relatedTarget.closest && e.relatedTarget.closest('#modal-root')) return;
  const z = $('#modal-root .drop'); if (z) z.classList.remove('over');
});
document.addEventListener('drop', e => {
  if (!hasFiles(e)) return;
  e.preventDefault();           // иначе браузер откроет файл вместо планера
  const z = $('#modal-root .drop'); if (z) z.classList.remove('over');
  if (dropZone()) addFiles(e.dataTransfer.files);
});
document.addEventListener('paste', e => {
  const fs = e.clipboardData && e.clipboardData.files;
  if (!fs || !fs.length || !dropZone()) return;
  /* Excel и Word кладут в буфер и текст, и его снимок: в текстовом поле нужен текст */
  if (/^(TEXTAREA|INPUT)$/.test(e.target.tagName) && e.clipboardData.getData('text/plain').trim()) return;
  e.preventDefault(); addFiles(fs);
});

let swipe = null;
document.addEventListener('touchstart', e => {
  swipe = (ui.tab === 'week' || ui.tab === 'calendar') && !$('#modal-root').firstChild && e.touches.length === 1 && !(e.target.closest && e.target.closest('input,select,textarea'))
    ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null;
}, { passive: true });
document.addEventListener('touchend', e => {
  if (!swipe) return;
  const t = e.changedTouches[0], dx = t.clientX - swipe.x, dy = t.clientY - swipe.y; swipe = null;
  if (Math.abs(dx) > 80 && Math.abs(dy) < 45) { if (ui.tab === 'calendar') { ui.mo += dx < 0 ? 1 : -1; ui.md = null; } else ui.wo += dx < 0 ? 1 : -1; render(); }
}, { passive: true });
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && !closeLight() && $('#modal-root').firstChild) closeModal();
  if (e.key === 'Enter' && e.target.id === 'newSubjName') { e.preventDefault(); A.addSubj(); }
  if (e.key === 'Enter' && e.target.classList && e.target.classList.contains('subt')) { e.preventDefault(); if (e.target.value.trim()) A.addSub(); }
});
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden' && meta.signedIn && meta.dirty && (APP || (token && Date.now() < tokenExp - 60000))) { clearTimeout(syncTimer); syncNow(); }   // ушли сразу после правки — отправляем, не дожидаясь паузы
  if (document.visibilityState === 'visible' && meta.signedIn && (token || APP) && Date.now() - (meta.lastSync || 0) > 30000) syncNow();
});
window.addEventListener('online', () => { if (meta.signedIn && (meta.dirty || tokenOk())) scheduleSync(); });
/* Токен Google живёт около часа. Если вход уже выполнялся, обновляем его при первом же касании
   после истечения: браузер разрешает всплывающее окно Google только после действия пользователя,
   а если сессия Google активна, окно закрывается само, без вопросов. */
let authTry = 0;
document.addEventListener('pointerup', () => {
  if (APP || !meta.signedIn || tokenPromise || (token && Date.now() < tokenExp - 60000) || Date.now() - authTry < 30000) return;
  authTry = Date.now();
  getToken().then(syncNow).catch(() => { syncState = 'err'; syncErr = 'Нужен вход: нажмите «Синхронизировать»'; renderSync(); });
});

/* «Сегодня» обновляется раз в минуту: таймер до конца пары, прошедшие пары */
setInterval(() => {
  if ((ui.tab === 'today' || (ui.tab === 'session' && ui.rd !== ymd(new Date()))) && document.visibilityState === 'visible' && !$('#modal-root').firstChild && !document.activeElement.closest?.('#view input')) render();
}, 60000);

/* ---------- Запуск ---------- */
render();
if (meta.signedIn && (token || APP)) syncNow();
if (!APP && 'serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
