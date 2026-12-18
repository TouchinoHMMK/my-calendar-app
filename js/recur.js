// 繰り返し予定の展開
// ev.repeat = null | { freq: 'daily'|'weekly'|'monthly'|'dates', interval, weekdays:[0-6], until:'YYYY-MM-DD', count, dates:[] }
import { ymd, parseYmd, addDays, daysBetween } from './util.js';

// from, to: 'YYYY-MM-DD'（両端含む）。発生日の配列を返す
export function expand(ev, from, to) {
  const r = ev.repeat;
  const ex = new Set(ev.exdates || []);
  if (!r) return ev.date >= from && ev.date <= to ? [ev.date] : [];
  if (r.freq === 'dates') return (r.dates || []).filter((d) => d >= from && d <= to && !ex.has(d)).sort();

  const out = [];
  const start = parseYmd(ev.date);
  const interval = Math.max(1, Number(r.interval) || 1);
  const count = Number(r.count) || 0;
  let end = to;
  if (r.until && r.until < end) end = r.until;
  const endD = parseYmd(end);
  const weekdays = r.freq === 'weekly' && r.weekdays && r.weekdays.length ? r.weekdays.map(Number) : [start.getDay()];
  const weekStart = addDays(start, -start.getDay());

  let n = 0;
  // 安全のため最大 20 年分まで
  for (let d = new Date(start), i = 0; d <= endD && i < 7400; d = addDays(d, 1), i++) {
    let hit = false;
    if (r.freq === 'daily') hit = daysBetween(start, d) % interval === 0;
    else if (r.freq === 'weekly') hit = weekdays.includes(d.getDay()) && Math.floor(daysBetween(weekStart, d) / 7) % interval === 0;
    else if (r.freq === 'monthly') {
      const md = (d.getFullYear() - start.getFullYear()) * 12 + d.getMonth() - start.getMonth();
      hit = d.getDate() === start.getDate() && md % interval === 0;
    }
    if (!hit) continue;
    n++;
    if (count && n > count) break;
    const s = ymd(d);
    if (s >= from && !ex.has(s)) out.push(s);
  }
  return out;
}

export const occursOn = (ev, ds) => expand(ev, ds, ds).length > 0;

export function describeRepeat(r) {
  if (!r) return '';
  const WD = ['日', '月', '火', '水', '木', '金', '土'];
  const iv = Number(r.interval) > 1 ? Number(r.interval) : 1;
  let s = '';
  if (r.freq === 'daily') s = iv > 1 ? `${iv}日ごと` : '毎日';
  if (r.freq === 'weekly') s = `${iv > 1 ? iv + '週ごと' : '毎週'} ${(r.weekdays || []).map((w) => WD[w]).join('・')}`;
  if (r.freq === 'monthly') s = iv > 1 ? `${iv}か月ごと` : '毎月';
  if (r.freq === 'dates') return `${(r.dates || []).length}日分`;
  if (r.until) s += `（${r.until.slice(5).replace('-', '/')}まで）`;
  else if (r.count) s += `（${r.count}回）`;
  return s;
}
