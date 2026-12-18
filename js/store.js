// データの保持・マージ・GitHub 同期
import { uid } from './util.js';
import { ghGet, ghPut } from './github.js';

const LS_DATA = 'mycal.data.v1';
const LS_CFG = 'mycal.cfg.v1';
const ARRAYS = ['events', 'todos', 'slots', 'notified', 'subs'];
const OBJECTS = ['settings', 'timetable'];

// 名古屋大学の時限（設定で変更可）
export const DEFAULT_PERIODS = [
  { s: '08:45', e: '10:15' },
  { s: '10:30', e: '12:00' },
  { s: '13:00', e: '14:30' },
  { s: '14:45', e: '16:15' },
  { s: '16:30', e: '18:00' },
];

export function emptyData() {
  return {
    version: 1,
    events: [],
    todos: [],
    slots: [],
    notified: [],
    subs: [],
    settings: { notifyBefore: [1440, 180], vapidPublicKey: '', appUrl: '', colorLabels: {}, updatedAt: 0 },
    timetable: { periods: DEFAULT_PERIODS, saturday: false, termStart: '', termEnd: '', showInDay: true, updatedAt: 0 },
  };
}

export function normalize(d) {
  const e = emptyData();
  d = d && typeof d === 'object' ? d : {};
  for (const k of ARRAYS) e[k] = Array.isArray(d[k]) ? d[k] : [];
  for (const k of OBJECTS) e[k] = { ...e[k], ...(d[k] || {}) };
  return e;
}

// 2つのデータをマージ（各アイテムは updatedAt が新しい方を採用）
export function merge(a, b) {
  a = normalize(a);
  b = normalize(b);
  const out = emptyData();
  const cutoff = Date.now() - 90 * 864e5; // 90日より古い削除済み記録は捨てる
  for (const k of ARRAYS) {
    const m = new Map();
    for (const it of [...a[k], ...b[k]]) {
      if (!it || !it.id) continue;
      const cur = m.get(it.id);
      if (!cur || (it.updatedAt || 0) > (cur.updatedAt || 0)) m.set(it.id, it);
    }
    out[k] = [...m.values()]
      .filter((it) => !(it.deleted && (it.updatedAt || 0) < cutoff))
      .sort((x, y) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));
  }
  for (const k of OBJECTS) out[k] = (b[k].updatedAt || 0) > (a[k].updatedAt || 0) ? b[k] : a[k];
  return out;
}

function readJSON(k) {
  try {
    return JSON.parse(localStorage.getItem(k));
  } catch {
    return null;
  }
}

export const store = {
  data: normalize(readJSON(LS_DATA)),
  cfg: readJSON(LS_CFG) || { owner: '', repo: '', branch: '', path: 'data.json', token: '' },
  status: { state: 'off', msg: '未設定', at: 0 },
};

const listeners = new Set();
export const onChange = (f) => listeners.add(f);
const emit = () => listeners.forEach((f) => f());

function persist() {
  localStorage.setItem(LS_DATA, JSON.stringify(store.data));
}
function changed() {
  persist();
  emit();
  scheduleSync();
}

export const list = (k) => store.data[k].filter((x) => !x.deleted);
export const get = (k, id) => store.data[k].find((x) => x.id === id && !x.deleted);

function stamp(prev) {
  return Math.max(Date.now(), (prev?.updatedAt || 0) + 1);
}

export function upsert(k, item, { silent = false } = {}) {
  const arr = store.data[k];
  const id = item.id || uid();
  const i = arr.findIndex((x) => x.id === id);
  const it = { ...item, id, updatedAt: stamp(arr[i]) };
  if (i >= 0) arr[i] = it;
  else arr.push(it);
  if (!silent) changed();
  return it;
}

export function remove(k, id) {
  const prev = store.data[k].find((x) => x.id === id);
  if (!prev) return;
  upsert(k, { id, deleted: true, updatedAt: prev.updatedAt });
}

export function setObj(k, patch) {
  store.data[k] = { ...store.data[k], ...patch, updatedAt: stamp(store.data[k]) };
  changed();
}

export function batch(fn) {
  fn();
  changed();
}

export function replaceData(d) {
  store.data = merge(store.data, d);
  changed();
}

export function setCfg(patch) {
  store.cfg = { ...store.cfg, ...patch };
  localStorage.setItem(LS_CFG, JSON.stringify(store.cfg));
}

export const configured = () => !!(store.cfg.owner && store.cfg.repo && store.cfg.token);

// ---- 同期 ----
let syncing = false;
let again = false;
let timer = null;

function setStatus(state, msg) {
  store.status = { state, msg, at: Date.now() };
  emit();
}

export function scheduleSync(delay = 1500) {
  if (!configured()) return;
  clearTimeout(timer);
  timer = setTimeout(sync, delay);
}

export async function sync() {
  if (!configured()) {
    setStatus('off', '未設定');
    return;
  }
  if (!navigator.onLine) {
    setStatus('error', 'オフライン');
    return;
  }
  if (syncing) {
    again = true;
    return;
  }
  syncing = true;
  setStatus('busy', '同期中…');
  try {
    for (let attempt = 0; ; attempt++) {
      const remote = await ghGet(store.cfg);
      const merged = remote ? merge(store.data, remote.data) : store.data;
      const before = JSON.stringify(store.data);
      store.data = merged;
      persist();
      if (JSON.stringify(merged) !== before) emit();
      if (remote && JSON.stringify(normalize(remote.data)) === JSON.stringify(merged)) break;
      try {
        await ghPut(store.cfg, merged, remote?.sha);
        break;
      } catch (e) {
        // 他の端末と同時に書き込んだ場合はやり直す
        if ((e.status === 409 || e.status === 422) && attempt < 4) continue;
        throw e;
      }
    }
    setStatus('ok', '同期済み');
  } catch (e) {
    setStatus('error', e.message);
  } finally {
    syncing = false;
    if (again) {
      again = false;
      scheduleSync(300);
    }
  }
}
