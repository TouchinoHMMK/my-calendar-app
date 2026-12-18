// 汎用ユーティリティ
export const pad = (n) => String(n).padStart(2, '0');
export const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const parseYmd = (s) => {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
};
export const addDays = (d, n) => {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
};
export const daysBetween = (a, b) => Math.round((parseYmd(ymd(b)) - parseYmd(ymd(a))) / 864e5);
export const today = () => ymd(new Date());
export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
export const WD = ['日', '月', '火', '水', '木', '金', '土'];

export const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function safeUrl(u) {
  try {
    const x = new URL(u);
    return x.protocol === 'https:' || x.protocol === 'http:' ? x.href : '';
  } catch {
    return '';
  }
}

export const toMin = (hm) => {
  if (!hm) return 0;
  const [h, m] = hm.split(':').map(Number);
  return h * 60 + (m || 0);
};

// 'YYYY-MM-DDTHH:MM' (端末のローカル時刻) → Date
export function parseDue(s) {
  if (!s) return null;
  const [d, t = '23:59'] = s.split('T');
  const dt = parseYmd(d);
  const [h, m] = t.split(':').map(Number);
  dt.setHours(h || 0, m || 0, 0, 0);
  return dt;
}

export function fmtDate(ds, withWd = true) {
  const d = parseYmd(ds);
  return `${d.getMonth() + 1}/${d.getDate()}${withWd ? `(${WD[d.getDay()]})` : ''}`;
}

export function fmtDue(s) {
  if (!s) return '';
  const [d, t] = s.split('T');
  return `${fmtDate(d)} ${t || ''}`.trim();
}

// 残り時間の表示とレベル
export function remain(s) {
  const due = parseDue(s);
  if (!due) return { text: '', level: '' };
  const min = Math.round((due - new Date()) / 60000);
  if (min < 0) return { text: '期限切れ', level: 'over' };
  if (min < 60) return { text: `あと${min}分`, level: 'urgent' };
  if (min < 1440) return { text: `あと${Math.floor(min / 60)}時間`, level: 'urgent' };
  const d = Math.floor(min / 1440);
  return { text: `あと${d}日`, level: d <= 3 ? 'soon' : '' };
}

export const COLORS = [
  '#e53935', '#f4511e', '#f6bf26', '#33b679', '#0b8043', '#039be5',
  '#3f51b5', '#7986cb', '#8e24aa', '#d81b60', '#795548', '#616161',
];
export const DEFAULT_COLOR = '#039be5';
export const TACT_COLOR = '#d81b60';
export const TACT_BASE = 'https://tact.ac.thers.ac.jp';

export function b64urlToBytes(s) {
  const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
}
export function bytesToB64url(bytes) {
  let bin = '';
  bytes.forEach((b) => (bin += String.fromCharCode(b)));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
