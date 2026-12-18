import {
  esc, ymd, parseYmd, addDays, today, WD, COLORS, DEFAULT_COLOR, TACT_COLOR, TACT_BASE,
  toMin, fmtDate, fmtDue, remain, parseDue, safeUrl, pad,
} from './util.js';
import * as st from './store.js';
import { expand, describeRepeat } from './recur.js';
import { registerSW, enablePush, disablePush, generateVapid, localNotify, deviceId, deviceName, pushSupported } from './push.js';
import { parseTactPaste, importTact, importSites, shortCourse, TACT_MY_JSON, TACT_SITE_JSON } from './tact.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

const ui = {
  view: localStorage.getItem('mycal.view') || 'day',
  date: today(),
  month: today().slice(0, 7),
  todoFilter: 'open',
  term: localStorage.getItem('mycal.term'),
  ttColor: localStorage.getItem('mycal.ttColor') || 'class',
};

const VIEWS = [
  { id: 'day', label: '今日', icon: '📋' },
  { id: 'month', label: '月', icon: '🗓️' },
  { id: 'todo', label: 'TODO', icon: '✅' },
  { id: 'timetable', label: '時間割', icon: '🏫' },
];

// ================= データ取得ヘルパ =================
const colorLabel = (c) => st.store.data.settings.colorLabels?.[c] || '';

function eventsInRange(from, to) {
  const map = {};
  for (const ev of st.list('events')) {
    for (const d of expand(ev, from, to)) (map[d] ||= []).push(ev);
  }
  for (const k in map) map[k].sort((a, b) => (a.allDay === b.allDay ? (a.start || '').localeCompare(b.start || '') : a.allDay ? -1 : 1));
  return map;
}

function todosInRange(from, to) {
  const map = {};
  for (const t of st.list('todos')) {
    if (!t.due) continue;
    const d = t.due.slice(0, 10);
    if (d >= from && d <= to) (map[d] ||= []).push(t);
  }
  for (const k in map) map[k].sort((a, b) => a.due.localeCompare(b.due));
  return map;
}

function sortTodos(arr) {
  return arr.sort((a, b) => {
    if (!!a.done !== !!b.done) return a.done ? 1 : -1;
    if (a.done) return (b.updatedAt || 0) - (a.updatedAt || 0);
    if (!a.due !== !b.due) return a.due ? -1 : 1;
    return (a.due || '').localeCompare(b.due || '') || (a.title || '').localeCompare(b.title || '');
  });
}

// ================= 描画 =================
function render() {
  document.body.dataset.view = ui.view;
  $('#nav').innerHTML = VIEWS.map(
    (v) => `<button class="tab ${ui.view === v.id ? 'active' : ''}" data-act="nav" data-v="${v.id}"><span class="ti">${v.icon}</span><span>${v.label}</span></button>`
  ).join('') + `<button class="tab ${ui.view === 'settings' ? 'active' : ''}" data-act="nav" data-v="settings"><span class="ti">⚙️</span><span>設定</span></button>`;
  const s = st.store.status;
  $('#sync').className = `sync ${s.state}`;
  $('#sync').title = s.msg;
  $('#sync').innerHTML = { ok: '☁️✓', busy: '☁️…', error: '☁️⚠', off: '☁️−' }[s.state] || '☁️';
  const main = $('#main');
  const scroll = main.scrollTop;
  main.innerHTML = { day: viewDay, month: viewMonth, todo: viewTodo, timetable: viewTimetable, settings: viewSettings }[ui.view]();
  main.scrollTop = scroll;
  const tl = $('.tlwrap');
  if (tl) {
    if (!ui._scrolled) {
      ui._scrolled = true;
      ui.tlScroll = Math.max(0, (ui.scrollMin ?? 8 * 60) * (HOUR / 60) - 10);
    }
    tl.scrollTop = ui.tlScroll;
    tl.onscroll = () => (ui.tlScroll = tl.scrollTop);
  }
  $('#fab').hidden = !['day', 'month', 'todo'].includes(ui.view);
}

function chip(text, color, cls = '', attrs = '') {
  return `<span class="chip ${cls}" style="--c:${esc(color || DEFAULT_COLOR)}" ${attrs}>${esc(text)}</span>`;
}

function doneBtn(t) {
  return `<button class="donebtn ${t.done ? 'on' : ''}" data-act="todo-toggle" data-id="${esc(t.id)}" aria-label="完了">${t.done ? '✓ 完了' : '完了'}</button>`;
}

function todoRow(t, { showDate = true } = {}) {
  const r = t.done ? { text: '', level: '' } : remain(t.due);
  const link = safeUrl(t.link);
  return `<div class="todo ${t.done ? 'done' : ''} lv-${r.level}" data-act="todo-edit" data-id="${esc(t.id)}">
    ${doneBtn(t)}
    <div class="tbody">
      <div class="ttitle"><span class="dot" style="background:${esc(t.color || (t.source === 'tact' ? TACT_COLOR : DEFAULT_COLOR))}"></span>${t.source === 'tact' ? `<span class="badge">${t.kind === 'quiz' ? 'テスト' : '課題'}</span>` : ''}${esc(t.title)}</div>
      <div class="tmeta">${[t.course && esc(t.course), t.due && (showDate ? esc(fmtDue(t.due)) : esc(t.due.slice(11)) + ' 締切'), r.text && `<b class="rem">${r.text}</b>`, t.eventId && st.get('events', t.eventId) ? '📅登録済' : ''].filter(Boolean).join(' · ')}</div>
    </div>
    <div class="tacts">
      ${link ? `<a class="linkbtn" href="${esc(link)}" target="_blank" rel="noopener">TACT↗</a>` : ''}
      <button class="iconbtn" data-act="todo-to-cal" data-id="${esc(t.id)}" title="カレンダーに追加">📅＋</button>
    </div>
  </div>`;
}

// ---------- 1日の画面 ----------
const HOUR = innerWidth <= 400 ? 40 : 52;
function viewDay() {
  const ds = ui.date;
  const d = parseYmd(ds);
  const evs = eventsInRange(ds, ds)[ds] || [];
  const dues = todosInRange(ds, ds)[ds] || [];
  const classes = classesOn(ds);
  const allDay = evs.filter((e) => e.allDay);
  const timed = [
    ...evs.filter((e) => !e.allDay).map((e) => ({ s: toMin(e.start), e: Math.max(toMin(e.end || e.start), toMin(e.start) + 30), title: e.title, sub: `${e.start}–${e.end || ''}`, color: e.color, act: 'ev-edit', id: e.id })),
    ...classes.map((c) => ({ s: toMin(c.s), e: toMin(c.e), title: c.name, sub: `${c.period}限 ${c.room || ''}`, color: c.color, act: 'slot-edit', id: c.id, cls: 'class' })),
  ];
  layout(timed);
  const first = timed.reduce((m, x) => Math.min(m, x.s), 8 * 60);
  ui.scrollMin = ds === today() ? Math.min(first, Math.max(0, new Date().getHours() * 60 - 60)) : Math.min(first, 8 * 60);
  const isToday = ds === today();
  const now = new Date();
  const nowMin = now.getHours() * 60 + now.getMinutes();
  // 期限が近い課題（今日の画面だけ）
  const upcoming = isToday
    ? sortTodos(st.list('todos').filter((t) => !t.done && t.due && t.due.slice(0, 10) > ds && parseDue(t.due) - now < 3 * 864e5))
    : [];

  return `
  <div class="head">
    <button class="nb" data-act="day-move" data-n="-1">‹</button>
    <label class="htitle">${d.getMonth() + 1}月${d.getDate()}日 <small>(${WD[d.getDay()]})</small>
      <input type="date" class="hidden-date" data-act-change="day-jump" value="${ds}"></label>
    <button class="nb" data-act="day-move" data-n="1">›</button>
    ${isToday ? '' : '<button class="pill" data-act="day-today">今日</button>'}
  </div>
  ${allDay.length ? `<div class="allday">${allDay.map((e) => chip(e.title, e.color, 'big', `data-act="ev-edit" data-id="${esc(e.id)}" data-date="${ds}"`)).join('')}</div>` : ''}
  ${dayClock(timed, dues, isToday ? nowMin : null, ds)}
  <section class="card">
    <h3>締切・TODO <small>${dues.length ? dues.length + '件' : ''}</small></h3>
    ${dues.length ? dues.map((t) => todoRow(t, { showDate: false })).join('') : '<p class="empty">この日が期限のものはありません</p>'}
  </section>
  ${upcoming.length ? `<section class="card warn"><h3>⏰ 3日以内に期限</h3>${upcoming.map((t) => todoRow(t)).join('')}</section>` : ''}`;
}

// ---------- 1日の予定を24時間の円グラフで表示 ----------
function dayClock(timed, dues, nowMin, ds) {
  const C = 150, R0 = 110, W = 26, GAP = 3;
  const ang = (m) => (m / 1440) * 2 * Math.PI;
  const pt = (m, r) => [C + r * Math.sin(ang(m)), C - r * Math.cos(ang(m))];
  const f = (n) => n.toFixed(1);
  const arc = (s, e, r) => {
    e = Math.min(e, 1440 - 0.01);
    const [x1, y1] = pt(s, r), [x2, y2] = pt(e, r);
    return `M${f(x1)} ${f(y1)}A${r} ${r} 0 ${e - s > 720 ? 1 : 0} 1 ${f(x2)} ${f(y2)}`;
  };
  const lanes = Math.min(3, timed.reduce((m, x) => Math.max(m, x.ncol || 1), 1));
  const w = lanes > 1 ? (W * 1.6) / lanes : W;
  const laneR = (i) => R0 - i * (w + GAP);
  let svg = `<circle cx="${C}" cy="${C}" r="${R0 - ((lanes - 1) * (w + GAP)) / 2}" class="ctrack" stroke-width="${lanes * w + (lanes - 1) * GAP}"/>`;
  // 時刻の目盛り
  for (let h = 0; h < 24; h++) {
    const [a, b] = pt(h * 60, R0 + W / 2 + 2), [c, d] = pt(h * 60, R0 + W / 2 + (h % 3 ? 5 : 9));
    svg += `<line x1="${f(a)}" y1="${f(b)}" x2="${f(c)}" y2="${f(d)}" class="ctick"/>`;
  }
  const innerR = laneR(lanes - 1) - w / 2;
  for (const h of [0, 3, 6, 9, 12, 15, 18, 21]) {
    const [x, y] = pt(h * 60, innerR - 9);
    svg += `<text x="${f(x)}" y="${f(y)}" class="chour">${h}</text>`;
  }
  // 予定の弧
  for (const x of timed) {
    const r = laneR(Math.min(x.col || 0, lanes - 1));
    const e = Math.max(x.e, x.s + 15);
    svg += `<path d="${arc(x.s, e, r)}" stroke="${esc(x.color || DEFAULT_COLOR)}" stroke-width="${w}" class="carc ${x.cls || ''}" data-act="${x.act}" data-id="${esc(x.id)}" data-date="${ds}"><title>${esc(x.title)} ${esc(x.sub)}</title></path>`;
    if (e - x.s >= 75 && lanes === 1) {
      const [tx, ty] = pt((x.s + e) / 2, r);
      svg += `<text x="${f(tx)}" y="${f(ty)}" class="clabel">${esc(x.title.length > 5 ? x.title.slice(0, 5) + '…' : x.title)}</text>`;
    }
  }
  // 締切の印
  for (const t of dues) {
    const m = toMin(t.due.slice(11));
    const [x, y] = pt(m, R0 + W / 2 + 13);
    svg += `<text x="${f(x)}" y="${f(y)}" class="cdue ${t.done ? 'done' : ''}" data-act="todo-edit" data-id="${esc(t.id)}">⏰</text>`;
  }
  // 現在時刻の針
  let center;
  if (nowMin != null) {
    const [x, y] = pt(nowMin, R0 + W / 2);
    const [hx, hy] = pt(nowMin, innerR - 2);
    svg += `<line x1="${f(hx)}" y1="${f(hy)}" x2="${f(x)}" y2="${f(y)}" class="chand"/><circle cx="${f(x)}" cy="${f(y)}" r="4" class="chub"/>`;
    const cur = timed.find((x) => x.s <= nowMin && nowMin < x.e);
    const next = timed.filter((x) => x.s > nowMin).sort((a, b) => a.s - b.s)[0];
    const hm = (m) => `${Math.floor(m / 60)}:${pad(m % 60)}`;
    center = `<div class="cnow">${hm(nowMin)}</div>` +
      (cur ? `<div class="cinfo"><span style="color:${esc(cur.color)}">●</span>${esc(cur.title)}<small>〜${hm(cur.e)}</small></div>` : '') +
      (next ? `<div class="cinfo sub">次 ${hm(next.s)}<br>${esc(next.title)}</div>` : (!cur ? '<div class="cinfo sub">予定なし</div>' : ''));
  } else {
    const total = timed.reduce((a, x) => a + (x.e - x.s), 0);
    center = `<div class="cnow">${timed.length}件</div><div class="cinfo sub">${timed.length ? `合計 ${Math.floor(total / 60)}時間${total % 60 ? (total % 60) + '分' : ''}` : '予定なし'}</div>`;
  }
  const items = [...timed].sort((a, b) => a.s - b.s);
  const hm2 = (m) => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
  return `<section class="card clockcard">
    <div class="clock"><svg viewBox="0 0 300 300">${svg}</svg><div class="ccenter">${center}</div></div>
    <div class="clist">${items.length ? items.map((x) => `<div class="citem ${nowMin != null && x.s <= nowMin && nowMin < x.e ? 'now' : ''} ${nowMin != null && x.e <= nowMin ? 'past' : ''}" data-act="${x.act}" data-id="${esc(x.id)}" data-date="${ds}"><i style="background:${esc(x.color || DEFAULT_COLOR)}"></i><span class="ct">${hm2(x.s)}<br>${hm2(x.e)}</span><b>${esc(x.title)}</b><small>${x.cls === 'class' ? esc(x.sub) : ''}</small></div>`).join('') : '<p class="empty">時間の決まった予定はありません</p>'}</div>
  </section>`;
}

function layout(items) {
  items.sort((a, b) => a.s - b.s || b.e - a.e);
  let cluster = [], end = -1;
  const done = (c) => {
    const cols = [];
    for (const it of c) {
      let i = cols.findIndex((e) => e <= it.s);
      if (i < 0) { i = cols.length; cols.push(0); }
      cols[i] = it.e;
      it.col = i;
    }
    c.forEach((it) => (it.ncol = cols.length));
  };
  for (const it of items) {
    if (cluster.length && it.s >= end) { done(cluster); cluster = []; }
    cluster.push(it);
    end = Math.max(end, it.e);
  }
  if (cluster.length) done(cluster);
}

// ---------- 月の画面 ----------
function viewMonth() {
  const [y, m] = ui.month.split('-').map(Number);
  const first = new Date(y, m - 1, 1);
  const start = addDays(first, -first.getDay());
  const weeks = Math.ceil((first.getDay() + new Date(y, m, 0).getDate()) / 7);
  const end = addDays(start, weeks * 7 - 1);
  const from = ymd(start), to = ymd(end);
  const evs = eventsInRange(from, to);
  const dues = todosInRange(from, to);
  const td = today();
  // 選んでいる日（その月の中にないときは今日か1日）
  let sel = ui.date;
  if (sel.slice(0, 7) !== ui.month) sel = td.slice(0, 7) === ui.month ? td : ui.month + '-01';
  const small = innerWidth <= 480;
  const max = small ? 3 : 4;
  let cells = '';
  for (let i = 0; i < weeks * 7; i++) {
    const d = addDays(start, i);
    const ds = ymd(d);
    const items = [
      ...(evs[ds] || []).map((e) => `<span class="mi ${e.allDay ? 'ad' : ''}" style="--c:${esc(e.color || DEFAULT_COLOR)}">${e.allDay ? '' : `<span class="tm">${esc(e.start)} </span>`}${esc(e.title)}</span>`),
      ...(dues[ds] || []).map((t) => `<span class="mi due ${t.done ? 'strike' : ''}" style="--c:${esc(t.color || TACT_COLOR)}"><span class="ico">⏰</span>${esc(t.title)}</span>`),
    ];
    cells += `<div class="cell ${d.getMonth() !== m - 1 ? 'other' : ''} ${ds === td ? 'today' : ''} ${ds === sel ? 'sel' : ''} wd${d.getDay()}" data-act="month-day" data-date="${ds}">
      <div class="dn">${d.getDate()}</div>
      <div class="items">${items.slice(0, max).join('')}${items.length > max ? `<span class="more">+${items.length - max}</span>` : ''}</div>
    </div>`;
  }
  // 選んだ日の予定一覧（名前が全部読める）
  const sd = parseYmd(sel);
  const dayEvs = evs[sel] || [];
  const dayDues = dues[sel] || [];
  const dayClasses = classesOn(sel);
  const rows = [
    ...dayEvs.map((e) => `<div class="citem" data-act="ev-edit" data-id="${esc(e.id)}" data-date="${sel}"><i style="background:${esc(e.color || DEFAULT_COLOR)}"></i><span class="ct">${e.allDay ? '終日' : `${esc(e.start)}<br>${esc(e.end || '')}`}</span><b>${esc(e.title)}</b></div>`),
    ...dayClasses.sort((a, b) => a.period - b.period).map((c) => `<div class="citem past0" data-act="slot-edit" data-id="${esc(c.id)}"><i style="background:${esc(c.color || DEFAULT_COLOR)};opacity:.5"></i><span class="ct">${c.s}<br>${c.e}</span><b>${esc(c.name)}</b><small>${c.period}限</small></div>`),
  ].join('');
  return `
  <div class="head">
    <button class="nb" data-act="month-move" data-n="-1">‹</button>
    <label class="htitle">${y}年${m}月<input type="month" class="hidden-date" data-act-change="month-jump" value="${ui.month}"></label>
    <button class="nb" data-act="month-move" data-n="1">›</button>
    ${ui.month === td.slice(0, 7) ? '' : '<button class="pill" data-act="month-today">今月</button>'}
  </div>
  <div class="mgrid" id="mgrid">${WD.map((w, i) => `<div class="wdh wd${i}">${w}</div>`).join('')}${cells}</div>
  <section class="card mday">
    <div class="mdayhead"><b>${sd.getMonth() + 1}月${sd.getDate()}日(${WD[sd.getDay()]})</b><button class="pill" data-act="month-open" data-date="${sel}">この日を開く ›</button></div>
    ${rows || dayDues.length ? rows + dayDues.map((t) => todoRow(t, { showDate: false })).join('') : '<p class="empty">予定はありません</p>'}
  </section>
  ${legend()}`;
}

function legend() {
  const labels = Object.entries(st.store.data.settings.colorLabels || {}).filter(([, v]) => v);
  if (!labels.length) return '';
  return `<div class="legend">${labels.map(([c, l]) => `<span><i style="background:${esc(c)}"></i>${esc(l)}</span>`).join('')}</div>`;
}

// ---------- TODO の画面 ----------
function viewTodo() {
  const all = st.list('todos');
  const f = ui.todoFilter;
  const arr = sortTodos(all.filter((t) =>
    f === 'open' ? !t.done : f === 'tact' ? t.source === 'tact' && !t.done : f === 'done' ? t.done : true));
  const cnt = (fn) => all.filter(fn).length;
  const tabs = [
    ['open', `未完了 ${cnt((t) => !t.done)}`],
    ['tact', `課題 ${cnt((t) => t.source === 'tact' && !t.done)}`],
    ['done', '完了済み'],
    ['all', 'すべて'],
  ];
  return `
  <div class="head"><span class="htitle">TODOリスト</span><button class="pill" data-act="tact-import">TACT取込</button></div>
  <form class="quickadd ${ui.qaDue ? 'withdue' : ''}" data-form="quick-todo">
    <input name="title" placeholder="TODOを追加…" autocomplete="off" required>
    <button type="button" class="duebtn" data-act="qa-due" title="期限を付ける（任意）">${ui.qaDue ? '期限なし' : '📅期限'}</button>
    <button class="primary">追加</button>
    ${ui.qaDue ? `<div class="qadue"><label>期限日<input name="date" type="date" value="${today()}"></label><label>時刻（任意）<input name="time" type="time"></label></div>` : ''}
  </form>
  <div class="seg">${tabs.map(([k, l]) => `<button class="${f === k ? 'on' : ''}" data-act="todo-filter" data-f="${k}">${l}</button>`).join('')}</div>
  <section class="card">${arr.length ? arr.map((t) => todoRow(t)).join('') : '<p class="empty">ありません 🎉</p>'}</section>`;
}

// ---------- 設定 ----------
function viewSettings() {
  const c = st.store.cfg;
  const s = st.store.data.settings;
  const subs = st.list('subs');
  const me = deviceId();
  const opts = [[10080, '1週間前'], [4320, '3日前'], [1440, '1日前'], [720, '12時間前'], [180, '3時間前'], [60, '1時間前']];
  const status = st.store.status;
  return `
  <div class="head"><span class="htitle">設定</span></div>
  <section class="card">
    <h3>☁️ GitHub同期（端末間で共有）</h3>
    <form data-form="gh" class="grid2">
      <label>ユーザー名<input name="owner" value="${esc(c.owner)}" placeholder="your-name" autocapitalize="off"></label>
      <label>データ用リポジトリ<input name="repo" value="${esc(c.repo)}" placeholder="calendar-data" autocapitalize="off"></label>
      <label>ファイル<input name="path" value="${esc(c.path || 'data.json')}"></label>
      <label>ブランチ（空欄=既定）<input name="branch" value="${esc(c.branch)}" autocapitalize="off"></label>
      <label class="full">アクセストークン（Fine-grained token）<input name="token" type="password" value="${esc(c.token)}" placeholder="github_pat_..." autocomplete="off"></label>
      <div class="full row"><button class="primary">保存して同期</button><button type="button" data-act="sync-now">今すぐ同期</button></div>
    </form>
    <p class="status ${status.state}">状態: ${esc(status.msg)}${status.at ? `（${new Date(status.at).toLocaleTimeString('ja-JP')}）` : ''}</p>
    <p class="hint">トークンはこの端末の中だけに保存されます。各端末で一度ずつ入力してください。</p>
  </section>

  <section class="card">
    <h3>🔔 締切の通知</h3>
    <div class="checks">${opts.map(([m, l]) => `<label><input type="checkbox" data-act-change="notify-th" value="${m}" ${s.notifyBefore?.includes(m) ? 'checked' : ''}>${l}</label>`).join('')}</div>
    <div class="row">
      <button class="primary" data-act="push-on">この端末で通知を受け取る</button>
      <button data-act="push-test">表示テスト</button>
    </div>
    ${subs.length ? `<ul class="devs">${subs.map((x) => `<li>${esc(x.name)}${x.id === me ? '（この端末）' : ''} <button class="link" data-act="push-del" data-id="${esc(x.id)}">解除</button></li>`).join('')}</ul>` : '<p class="hint">通知を受け取る端末はまだありません。</p>'}
    <details ${s.vapidPublicKey ? '' : 'open'}>
      <summary>通知用の鍵 ${s.vapidPublicKey ? '（作成済み）' : '（未作成）'}</summary>
      <p class="hint">最初に1回だけ作成します。表示された「秘密鍵」をデータ用リポジトリの Secrets に <code>VAPID_PRIVATE_KEY</code> として登録してください（README参照）。</p>
      ${s.vapidPublicKey ? `<p class="mono">公開鍵: ${esc(s.vapidPublicKey)}</p>` : ''}
      ${ui.vapidSecret ? `<div class="secret"><b>秘密鍵（この画面を離れると二度と表示されません）</b><code id="pk">${esc(ui.vapidSecret)}</code><button data-act="copy-pk">コピー</button><p class="hint">データ用リポジトリ → Settings → Secrets and variables → Actions → New repository secret で、名前 <code>VAPID_PRIVATE_KEY</code>、値にこの秘密鍵を登録してください。その後「この端末で通知を受け取る」を押します。</p></div>` : ''}
      <button data-act="vapid-gen">${s.vapidPublicKey ? '鍵を作り直す（全端末で通知の再登録が必要）' : '鍵を作成'}</button>
    </details>
  </section>

  <section class="card">
    <h3>🎓 TACT連携</h3>
    <p class="hint"><b>自動取込：</b>TACTの「スケジュール」→「購読」で表示されるiCal(ics)のURLを、データ用リポジトリの Secrets に <code>TACT_ICS_URL</code> として登録すると、1時間ごとに課題の期限が自動で追加されます。</p>
    <p class="hint"><b>手動取込（確実）：</b>TACTにログインした状態で課題一覧JSONを開き、貼り付けて取り込みます。授業ページへのリンクも付きます。</p>
    <button data-act="tact-import">課題一覧を貼り付けて取り込む</button>
  </section>

  <section class="card">
    <h3>🎨 色の名前</h3>
    <p class="hint">色に名前を付けると、予定を作るときに選びやすくなり、月の画面に凡例が出ます。</p>
    <div class="colorlabels">${COLORS.map((col) => `<label><i style="background:${col}"></i><input data-act-change="color-label" data-c="${col}" value="${esc(s.colorLabels?.[col] || '')}" placeholder="例: バイト"></label>`).join('')}</div>
  </section>

  <section class="card">
    <h3>💾 バックアップ</h3>
    <div class="row"><button data-act="export">JSONを書き出す</button><label class="btn">JSONを読み込む<input type="file" accept="application/json,.json" data-act-change="import-file" hidden></label></div>
  </section>
  <p class="hint center">Myカレンダー v1.0</p>`;
}

// ================= モーダル =================
function openModal(html, setup) {
  const m = $('#modal');
  m.innerHTML = `<div class="sheet" role="dialog">${html}</div>`;
  m.hidden = false;
  document.body.classList.add('modal-open');
  setup?.($('.sheet', m));
  const f = $('input[autofocus]', m);
  if (f && matchMedia('(pointer:fine)').matches) f.focus();
}
function closeModal() {
  const m = $('#modal');
  m.hidden = true;
  m.innerHTML = '';
  document.body.classList.remove('modal-open');
}

function colorPicker(selected) {
  selected = selected || DEFAULT_COLOR;
  const custom = !COLORS.includes(selected);
  return `<div class="colors">${COLORS.map((c) => `<label title="${esc(colorLabel(c))}"><input type="radio" name="color" value="${c}" ${c === selected ? 'checked' : ''}><i style="background:${c}"></i>${colorLabel(c) ? `<small>${esc(colorLabel(c))}</small>` : ''}</label>`).join('')}
    <label class="customc" title="自由な色"><input type="radio" name="color" value="custom" ${custom ? 'checked' : ''}><input type="color" name="customColor" value="${custom ? esc(selected) : '#888888'}"></label></div>`;
}
function readColor(form) {
  const v = form.color?.value;
  return v === 'custom' ? form.customColor.value : v || DEFAULT_COLOR;
}

// ---------- 予定の編集 ----------
function openEventModal({ id, date, occ, prefill } = {}) {
  const ev = id ? st.get('events', id) : null;
  const e = ev || {
    title: '', date: date || ui.date, allDay: false, start: '10:00', end: '11:00', color: DEFAULT_COLOR, note: '', repeat: null, ...prefill,
  };
  const r = e.repeat || {};
  const freq = r.freq || 'none';
  const sd = parseYmd(e.date).getDay(); void sd;
  const weekdays = r.weekdays?.length ? r.weekdays : [];
  let pickDates = new Set(r.dates || []);
  let pickMonth = (e.date || today()).slice(0, 7);

  openModal(`
    <form data-form="event">
      <div class="mhead"><button type="button" class="link" data-act="close">キャンセル</button><b>${ev ? '予定を編集' : '予定を追加'}</b><button class="link strong">保存</button></div>
      <input name="title" class="titlein" placeholder="タイトル" value="${esc(e.title)}" required autofocus>
      <div class="frow"><label class="sw"><input type="checkbox" name="allDay" ${e.allDay ? 'checked' : ''}><span>終日</span></label></div>
      <div class="frow"><label>日付<input type="date" name="date" value="${e.date}" required></label></div>
      <div class="frow times"><label>開始<input type="time" name="start" value="${e.start || '10:00'}"></label><label>終了<input type="time" name="end" value="${e.end || '11:00'}"></label></div>
      <div class="flabel">色</div>${colorPicker(e.color)}
      <div class="flabel">繰り返し（定期的な予定をまとめて入れる）</div>
      <div class="seg small" id="freqseg">${[['none', 'なし'], ['daily', '毎日'], ['weekly', '毎週'], ['monthly', '毎月'], ['dates', '日付を選ぶ']].map(([k, l]) => `<label><input type="radio" name="freq" value="${k}" ${freq === k ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div>
      <div class="rep rep-weekly">
        <div class="wds">${WD.map((w, i) => `<label><input type="checkbox" name="wd" value="${i}" ${weekdays.includes(i) ? 'checked' : ''}><span>${w}</span></label>`).join('')}</div>
      </div>
      <div class="rep rep-daily rep-weekly rep-monthly">
        <div class="frow"><label>間隔<select name="interval">${[1, 2, 3, 4].map((n) => `<option value="${n}" ${Number(r.interval || 1) === n ? 'selected' : ''}>${n === 1 ? '毎回' : n + 'ごと'}</option>`).join('')}</select></label>
        <label>終わり<select name="endType"><option value="until" ${r.count ? '' : 'selected'}>日付まで</option><option value="count" ${r.count ? 'selected' : ''}>回数</option><option value="never" ${!r.until && !r.count && freq !== 'none' ? 'selected' : ''}>ずっと</option></select></label></div>
        <div class="frow"><label class="end-until">最終日<input type="date" name="until" value="${r.until || ''}"></label><label class="end-count">回数<input type="number" name="count" min="1" max="500" value="${r.count || 15}"></label></div>
        <p class="hint" id="rep-preview"></p>
      </div>
      <div class="rep rep-dates"><div id="dpick"></div><p class="hint">タップした日すべてに同じ予定が入ります。</p></div>
      <div class="flabel">メモ</div><textarea name="note" rows="2">${esc(e.note || '')}</textarea>
      ${ev ? `<div class="danger">${ev.repeat && occ ? `<button type="button" data-act="ev-del-one">この日（${fmtDate(occ)}）だけ削除</button>` : ''}<button type="button" data-act="ev-del">${ev.repeat ? 'すべての回を削除' : '削除'}</button></div>` : ''}
    </form>`,
  (sheet) => {
    const form = $('form', sheet);
    const sync = () => {
      const f = form.freq.value;
      $$('.rep', form).forEach((el) => (el.hidden = !el.classList.contains('rep-' + f)));
      form.classList.toggle('allday', form.allDay.checked);
      const et = form.endType.value;
      $('.end-until', form).hidden = et !== 'until';
      $('.end-count', form).hidden = et !== 'count';
      if (f === 'dates') drawPicker();
      const prev = $('#rep-preview', form);
      if (['daily', 'weekly', 'monthly'].includes(f)) {
        const rep = readRepeat(form, pickDates);
        if (rep) {
          const n = expand({ date: form.date.value, repeat: rep }, form.date.value, rep.until || ymd(addDays(parseYmd(form.date.value), 365 * 2))).length;
          prev.textContent = `${describeRepeat(rep)} → ${rep.until || rep.count ? n + '回' : '期限なし'}`;
        }
      }
    };
    const drawPicker = () => {
      const [y, m] = pickMonth.split('-').map(Number);
      const first = new Date(y, m - 1, 1);
      const st0 = addDays(first, -first.getDay());
      let h = `<div class="dphead"><button type="button" data-dp="-1">‹</button><b>${y}年${m}月</b><button type="button" data-dp="1">›</button><small>${pickDates.size}日選択</small></div><div class="dpgrid">${WD.map((w) => `<i>${w}</i>`).join('')}`;
      for (let i = 0; i < 42; i++) {
        const d = addDays(st0, i), ds = ymd(d);
        h += `<button type="button" data-pd="${ds}" class="${d.getMonth() !== m - 1 ? 'o' : ''} ${pickDates.has(ds) ? 'sel' : ''}">${d.getDate()}</button>`;
      }
      $('#dpick', form).innerHTML = h + '</div>';
    };
    $('#dpick', form).addEventListener('click', (ev2) => {
      const b = ev2.target.closest('button');
      if (!b) return;
      ev2.stopPropagation();
      if (b.dataset.dp) {
        const [y, m] = pickMonth.split('-').map(Number);
        const d = new Date(y, m - 1 + Number(b.dataset.dp), 1);
        pickMonth = `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
      } else if (b.dataset.pd) {
        pickDates.has(b.dataset.pd) ? pickDates.delete(b.dataset.pd) : pickDates.add(b.dataset.pd);
      }
      drawPicker();
    });
    if (freq === 'none' || !r.until) form.until.value = form.until.value || ymd(addDays(parseYmd(e.date), 7 * 15));
    form.addEventListener('change', sync);
    form.addEventListener('input', (x) => x.target.name === 'date' && sync());
    sync();
    form.addEventListener('submit', (x) => {
      x.preventDefault();
      const rep = readRepeat(form, pickDates);
      if (rep && rep.freq === 'dates' && !rep.dates.length) return alert('日付を1つ以上選んでください');
      const allDay = form.allDay.checked;
      if (!allDay && form.end.value && form.end.value < form.start.value) return alert('終了時刻が開始より前です');
      const item = {
        ...(ev || {}),
        ...(prefill?.fromTodo ? { fromTodo: prefill.fromTodo } : {}),
        title: form.title.value.trim(),
        date: rep?.freq === 'dates' ? rep.dates[0] : form.date.value,
        allDay,
        start: allDay ? '' : form.start.value,
        end: allDay ? '' : form.end.value,
        color: readColor(form),
        note: form.note.value,
        repeat: rep,
      };
      const saved = st.upsert('events', item);
      if (prefill?.fromTodo) {
        const t = st.get('todos', prefill.fromTodo);
        if (t) st.upsert('todos', { ...t, eventId: saved.id });
      }
      closeModal();
      toast(ev ? '予定を更新しました' : rep ? `繰り返し予定を追加しました（${describeRepeat(rep)}）` : '予定を追加しました');
    });
    sheet.addEventListener('click', (x) => {
      const a = x.target.closest('[data-act]')?.dataset.act;
      if (a === 'ev-del' && confirm('この予定を削除しますか？')) { st.remove('events', ev.id); closeModal(); toast('削除しました'); }
      if (a === 'ev-del-one') { st.upsert('events', { ...ev, exdates: [...(ev.exdates || []), occ] }); closeModal(); toast('この日の予定を削除しました'); }
    });
  });
}

function readRepeat(form, pickDates) {
  const f = form.freq.value;
  if (f === 'none') return null;
  if (f === 'dates') return { freq: 'dates', dates: [...pickDates].sort() };
  const rep = { freq: f, interval: Number(form.interval.value) || 1 };
  if (f === 'weekly') {
    rep.weekdays = $$('input[name=wd]:checked', form).map((x) => Number(x.value));
    if (!rep.weekdays.length && form.date.value) rep.weekdays = [parseYmd(form.date.value).getDay()]; // 未選択なら開始日の曜日
  }
  const et = form.endType.value;
  if (et === 'until' && form.until.value) rep.until = form.until.value;
  if (et === 'count') rep.count = Math.max(1, Number(form.count.value) || 1);
  return rep;
}

// ---------- TODO の編集 ----------
function openTodoModal(id) {
  const t = id ? st.get('todos', id) : { title: '', due: '', color: DEFAULT_COLOR, note: '', link: '', course: '' };
  const [dd, dt] = (t.due || '').split('T');
  const courses = [...new Set(st.list('slots').map((s) => s.name).filter(Boolean))];
  openModal(`
    <form data-form="todo">
      <div class="mhead"><button type="button" class="link" data-act="close">キャンセル</button><b>${id ? (t.source === 'tact' ? '課題' : 'TODO') + 'を編集' : 'TODOを追加'}</b><button class="link strong">保存</button></div>
      <input name="title" class="titlein" placeholder="やること" value="${esc(t.title)}" required autofocus>
      <div class="frow times"><label>期限日<input type="date" name="date" value="${dd || ''}"></label><label>時刻<input type="time" name="time" value="${dt || ''}"></label></div>
      <div class="frow"><label>授業<input name="course" list="courses" value="${esc(t.course || '')}" placeholder="（任意）"><datalist id="courses">${courses.map((c) => `<option value="${esc(c)}">`).join('')}</datalist></label></div>
      <div class="frow"><label>リンク（TACTの授業ページなど）<input name="link" type="url" value="${esc(t.link || '')}" placeholder="https://tact.ac.thers.ac.jp/portal/site/..."></label></div>
      <div class="flabel">色</div>${colorPicker(t.color || (t.source === 'tact' ? TACT_COLOR : DEFAULT_COLOR))}
      <div class="flabel">メモ</div><textarea name="note" rows="2">${esc(t.note || '')}</textarea>
      ${id ? `<div class="row"><button type="button" data-act="m-to-cal">📅 カレンダーに予定として追加</button><button type="button" data-act="m-toggle">${t.done ? '未完了に戻す' : '✓ 完了にする'}</button></div>
      <div class="danger"><button type="button" data-act="m-del">削除</button></div>` : ''}
    </form>`,
  (sheet) => {
    const form = $('form', sheet);
    form.course.addEventListener('change', () => {
      const s = st.list('slots').find((x) => x.name === form.course.value);
      if (s?.link && (!form.link.value || form.link.value.replace(/\/$/, '') === TACT_BASE)) form.link.value = s.link;
      if (s?.color) { const r = form.querySelector(`input[name=color][value="${s.color}"]`); if (r) r.checked = true; }
    });
    form.addEventListener('submit', (x) => {
      x.preventDefault();
      const due = form.date.value ? `${form.date.value}T${form.time.value || '23:59'}` : '';
      const item = { ...t, title: form.title.value.trim(), due, course: form.course.value.trim(), link: safeUrl(form.link.value) ? form.link.value.trim() : '', color: readColor(form), note: form.note.value };
      if (t.source === 'tact' && (item.title !== t.title || item.due !== t.due)) item.edited = true;
      if (!id) { item.source = 'manual'; item.done = false; }
      st.upsert('todos', item);
      closeModal();
    });
    sheet.addEventListener('click', (x) => {
      const a = x.target.closest('[data-act]')?.dataset.act;
      if (a === 'm-del' && confirm('削除しますか？')) { st.remove('todos', id); closeModal(); }
      if (a === 'm-toggle') { toggleTodo(id); closeModal(); }
      if (a === 'm-to-cal') { closeModal(); todoToCal(id); }
    });
  });
}

function toggleTodo(id) {
  const t = st.get('todos', id);
  if (!t) return;
  st.upsert('todos', { ...t, done: !t.done, doneAt: !t.done ? Date.now() : null });
  if (!t.done) toast(`「${t.title}」を完了にしました`, () => st.upsert('todos', { ...st.get('todos', id), done: false }));
}

function todoToCal(id) {
  const t = st.get('todos', id);
  if (!t) return;
  const date = t.due ? t.due.slice(0, 10) : ui.date;
  // 期限の前日に作業時間を入れることが多いので、期限が先なら前日をデフォルトに
  let d = date;
  if (t.due && date > today()) d = ymd(addDays(parseYmd(date), -1));
  openEventModal({
    prefill: { title: t.title, date: d, start: '19:00', end: '20:00', color: t.color || (t.source === 'tact' ? TACT_COLOR : DEFAULT_COLOR), note: [t.course, t.due && '締切 ' + fmtDue(t.due), t.link].filter(Boolean).join('\n'), fromTodo: id },
  });
}

// ---------- 時間割（学期・クォーターごと） ----------
const MAIN_TERM = 'main';
const slotTerm = (s) => s.term || MAIN_TERM;
function terms() {
  const tt = st.store.data.timetable;
  return tt.terms?.length ? tt.terms : [{ id: MAIN_TERM, name: '時間割', start: tt.termStart || '', end: tt.termEnd || '' }];
}
function curTerm() {
  const ts = terms();
  return ts.find((t) => t.id === ui.term) || ts.find((t) => t.id === st.store.data.timetable.current) || ts[0];
}
const slotId = (term, d, p) => (term === MAIN_TERM ? `slot-${d}-${p}` : `slot-${term}-${d}-${p}`);
const termSlots = (termId) => st.list('slots').filter((s) => slotTerm(s) === termId);

// 色分けのモード
const COLOR_MODES = {
  class: { label: '授業ごと' },
  exam: { label: '期末テスト', key: 'exam', map: { yes: ['#e53935', '期末テストあり'], no: ['#33b679', '期末テストなし'], '': ['#9e9e9e', '未設定'] } },
  attend: { label: '出席', key: 'attend', map: { yes: ['#039be5', '出席をとる'], no: ['#f4511e', '出席をとらない'], '': ['#9e9e9e', '未設定'] } },
};
function slotColor(s, mode = ui.ttColor || 'class') {
  const m = COLOR_MODES[mode];
  if (!m || !m.key) return s.color || DEFAULT_COLOR;
  return (m.map[s[m.key] || ''] || m.map[''])[0];
}
const GRADE_KEYS = [['exam', '期末', '#e53935'], ['attend', '出席', '#039be5'], ['report', '課題', '#33b679'], ['other', 'その他', '#9e9e9e']];
function gradeBar(g) {
  if (!g) return '';
  const tot = GRADE_KEYS.reduce((a, [k]) => a + (Number(g[k]) || 0), 0);
  if (!tot) return '';
  return `<div class="gbar">${GRADE_KEYS.filter(([k]) => Number(g[k]) > 0).map(([k, , c]) => `<i style="flex:${Number(g[k])};background:${c}"></i>`).join('')}</div>`;
}
const gradeText = (g) => (g ? GRADE_KEYS.filter(([k]) => Number(g[k]) > 0).map(([k, l]) => `${l}${Number(g[k])}%`).join(' ') : '');

function classesOn(ds) {
  const tt = st.store.data.timetable;
  if (!tt.showInDay) return [];
  const sel = curTerm().id;
  const active = new Set(terms().filter((t) => (t.start || t.end ? (!t.start || ds >= t.start) && (!t.end || ds <= t.end) : t.id === sel)).map((t) => t.id));
  const wd = parseYmd(ds).getDay();
  return st
    .list('slots')
    .filter((s) => active.has(slotTerm(s)) && s.day === wd && s.name && tt.periods[s.period - 1])
    .map((s) => ({ ...s, s: tt.periods[s.period - 1].s, e: tt.periods[s.period - 1].e }));
}

function viewTimetable() {
  const tt = st.store.data.timetable;
  const term = curTerm();
  const ts = terms();
  const days = tt.saturday ? [1, 2, 3, 4, 5, 6] : [1, 2, 3, 4, 5];
  const slots = termSlots(term.id);
  const mode = ui.ttColor || 'class';
  const now = new Date();
  const curWd = now.getDay();
  const nowMin = now.getHours() * 60 + now.getMinutes();
  let html = `<div class="tt" style="grid-template-columns: var(--ttcol, 54px) repeat(${days.length}, 1fr)"><div></div>${days.map((d) => `<div class="tth ${d === curWd ? 'cur' : ''}">${WD[d]}</div>`).join('')}`;
  tt.periods.forEach((p, i) => {
    const pn = i + 1;
    const live = nowMin >= toMin(p.s) && nowMin < toMin(p.e);
    html += `<div class="ttp ${live ? 'cur' : ''}"><b>${pn}</b><small>${p.s}<br>${p.e}</small></div>`;
    for (const d of days) {
      const s = slots.find((x) => x.day === d && x.period === pn);
      const link = s && safeUrl(s.link);
      const openTodos = s?.name ? st.list('todos').filter((t) => !t.done && t.course === s.name).length : 0;
      const tags = s ? [s.exam === 'yes' && '<em class="tag t-exam">試験</em>', s.attend === 'no' && '<em class="tag t-noatt">出席なし</em>'].filter(Boolean).join('') : '';
      html += s && s.name
        ? `<div class="tts filled ${live && d === curWd ? 'live' : ''}" style="--c:${esc(slotColor(s, mode))}" data-act="slot-edit" data-id="${esc(s.id)}">
            <b>${esc(s.name)}</b>${s.room ? `<span>${esc(s.room)}</span>` : ''}
            ${tags ? `<div class="tags">${tags}</div>` : ''}
            ${openTodos ? `<em class="cnt">課題${openTodos}</em>` : ''}
            ${link ? `<a href="${esc(link)}" target="_blank" rel="noopener" class="ttlink">TACT↗</a>` : ''}
            ${gradeBar(s.grade)}
          </div>`
        : `<div class="tts" data-act="slot-new" data-day="${d}" data-period="${pn}"><span class="plus">＋</span></div>`;
    }
  });
  html += '</div>';
  const m = COLOR_MODES[mode];
  const legendHtml = m.map
    ? `<div class="legend">${Object.values(m.map).map(([c, l]) => `<span><i style="background:${c}"></i>${l}</span>`).join('')}</div>`
    : `<div class="legend"><span><i style="background:#e53935"></i>期末</span><span><i style="background:#039be5"></i>出席</span><span><i style="background:#33b679"></i>課題</span><span><i style="background:#9e9e9e"></i>その他</span><span>…コマ下の帯＝評価の割合</span></div>`;
  const dateNote = term.start || term.end ? `${term.start ? fmtDate(term.start, false) : ''}〜${term.end ? fmtDate(term.end, false) : ''}` : '期間未設定';
  return `
  <div class="head"><span class="htitle">時間割</span><button class="pill" data-act="tt-settings">設定</button></div>
  <div class="termbar">
    <div class="seg terms">${ts.map((t) => `<button class="${t.id === term.id ? 'on' : ''}" data-act="term-sel" data-id="${esc(t.id)}">${esc(t.name)}</button>`).join('')}</div>
    <button class="iconbtn" data-act="term-add" title="時間割を追加">＋追加</button>
  </div>
  <div class="ttsub"><span>${esc(dateNote)}</span><button class="link" data-act="tt-from-tact">TACTの授業一覧から作成</button></div>
  <div class="seg small ttcolor">${Object.entries(COLOR_MODES).map(([k, v]) => `<button class="${mode === k ? 'on' : ''}" data-act="tt-color" data-m="${k}">${v.label}</button>`).join('')}</div>
  ${html}
  ${legendHtml}
  <p class="hint">コマをタップして授業を登録・編集。期末テストや出席の有無、評価の割合もコマごとにメモできます。</p>`;
}

function openSlotModal(id, day, period) {
  const term = curTerm();
  const s = id ? st.get('slots', id) : { term: term.id, day, period, name: '', room: '', teacher: '', color: COLORS[(day * 3 + period) % COLORS.length], link: '', note: '', exam: '', attend: '', grade: {} };
  const tt = st.store.data.timetable;
  const p = tt.periods[s.period - 1] || {};
  const g = s.grade || {};
  const tri = (name, val, opts) => `<div class="seg small tri">${opts.map(([v, l]) => `<label><input type="radio" name="${name}" value="${v}" ${(val || '') === v ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div>`;
  openModal(`
    <form data-form="slot">
      <div class="mhead"><button type="button" class="link" data-act="close">キャンセル</button><b>${WD[s.day]}曜 ${s.period}限 <small>${p.s || ''}–${p.e || ''}</small></b><button class="link strong">保存</button></div>
      <input name="name" class="titlein" placeholder="授業名" value="${esc(s.name)}" required autofocus>
      <div class="frow times"><label>教室<input name="room" value="${esc(s.room || '')}"></label><label>先生<input name="teacher" value="${esc(s.teacher || '')}"></label></div>
      <div class="frow"><label>TACTの授業ページURL<input name="link" type="url" value="${esc(s.link || '')}" placeholder="https://tact.ac.thers.ac.jp/portal/site/..."></label></div>
      <div class="flabel">期末テスト</div>${tri('exam', s.exam, [['yes', 'あり'], ['no', 'なし'], ['', '未定']])}
      <div class="flabel">出席</div>${tri('attend', s.attend, [['yes', 'とる'], ['no', 'とらない'], ['', '未定']])}
      <div class="flabel">評価の割合（%） <span id="gsum"></span></div>
      <div class="grades">${GRADE_KEYS.map(([k, l, c]) => `<label><span><i style="background:${c}"></i>${l}</span><input type="number" inputmode="numeric" min="0" max="100" name="g_${k}" value="${g[k] ?? ''}"></label>`).join('')}</div>
      <div class="flabel">メモ（評価基準の詳細・持ち込み可など）</div><textarea name="note" rows="3">${esc(s.note || '')}</textarea>
      <div class="flabel">色（「授業ごと」の色分けで使います）</div>${colorPicker(s.color)}
      ${safeUrl(s.link) ? `<div class="row"><a class="btn" href="${esc(safeUrl(s.link))}" target="_blank" rel="noopener">TACTの授業ページを開く ↗</a></div>` : ''}
      ${id ? '<div class="danger"><button type="button" data-act="slot-del">このコマを空にする</button></div>' : ''}
    </form>`,
  (sheet) => {
    const form = $('form', sheet);
    const upd = () => {
      const vals = GRADE_KEYS.map(([k]) => form['g_' + k].value).filter((v) => v !== '');
      const tot = vals.reduce((a, v) => a + Number(v), 0);
      $('#gsum', sheet).textContent = vals.length ? `合計 ${tot}%${tot !== 100 ? '（100%になっていません）' : ' ✓'}` : '';
      $('#gsum', sheet).className = vals.length && tot !== 100 ? 'warnt' : 'okt';
      // 割合を入れたら「あり/なし」を自動で選ぶ（未定のときだけ）
      for (const k of ['exam', 'attend']) {
        const v = form['g_' + k].value;
        const cur = form.querySelector(`input[name=${k}]:checked`)?.value ?? '';
        if (v !== '' && cur === '') form.querySelector(`input[name=${k}][value="${Number(v) > 0 ? 'yes' : 'no'}"]`).checked = true;
      }
    };
    form.addEventListener('input', upd);
    upd();
    form.addEventListener('submit', (x) => {
      x.preventDefault();
      const link = form.link.value.trim();
      const prevName = s.name;
      const name = form.name.value.trim();
      const tid = slotTerm(s);
      const twin = st.list('slots').find((o) => o.name === name && o.id !== s.id);
      const grade = {};
      for (const [k] of GRADE_KEYS) if (form['g_' + k].value !== '') grade[k] = Math.max(0, Math.min(100, Number(form['g_' + k].value)));
      const shared = {
        link: safeUrl(link) ? link : twin?.link || '',
        color: readColor(form),
        exam: form.querySelector('input[name=exam]:checked')?.value || '',
        attend: form.querySelector('input[name=attend]:checked')?.value || '',
        grade,
        note: form.note.value,
      };
      const item = { ...s, id: s.id || slotId(tid, s.day, s.period), term: tid, name, room: form.room.value.trim(), teacher: form.teacher.value.trim(), ...shared };
      st.batch(() => {
        st.upsert('slots', item, { silent: true });
        // 同じ授業名のコマ（週2回の授業など）にも同じ情報をそろえる
        for (const o of st.list('slots')) {
          if (o.id !== item.id && (o.name === item.name || (prevName && o.name === prevName))) {
            st.upsert('slots', { ...o, name: item.name, ...shared, link: shared.link || o.link }, { silent: true });
          }
        }
        if (item.link) for (const t of st.list('todos')) {
          if (t.source === 'tact' && t.course === item.name && (!t.link || t.link === TACT_BASE)) st.upsert('todos', { ...t, link: item.link }, { silent: true });
        }
      });
      closeModal();
    });
    sheet.addEventListener('click', (x) => {
      if (x.target.closest('[data-act]')?.dataset.act === 'slot-del' && confirm('このコマを空にしますか？')) { st.remove('slots', id); closeModal(); }
    });
  });
}

function saveTerms(list) {
  st.setObj('timetable', { terms: list, termStart: '', termEnd: '' });
}

function openTermModal(termId) {
  const ts = terms();
  const t = ts.find((x) => x.id === termId) || { id: '', name: '', start: '', end: '' };
  const isNew = !t.id;
  openModal(`
    <form data-form="term">
      <div class="mhead"><button type="button" class="link" data-act="close">キャンセル</button><b>${isNew ? '時間割を追加' : '時間割の名前・期間'}</b><button class="link strong">保存</button></div>
      <input name="name" class="titlein" placeholder="例: 秋1期" value="${esc(t.name)}" required autofocus>
      <div class="frow times"><label>開始日<input type="date" name="start" value="${t.start || ''}"></label><label>終了日<input type="date" name="end" value="${t.end || ''}"></label></div>
      <p class="hint">期間を入れると、その期間の「今日」の画面にこの時間割の授業が出ます。期間が空の時間割は、時間割画面で選んでいるときだけ出ます。</p>
      ${isNew && ts.length ? `<div class="frow"><label class="sw"><input type="checkbox" name="copy"><span>「${esc(curTerm().name)}」の授業をコピーして作る</span></label></div>` : ''}
      ${!isNew && ts.length > 1 ? '<div class="danger"><button type="button" data-act="term-del">この時間割を削除</button></div>' : ''}
    </form>`,
  (sheet) => {
    const form = $('form', sheet);
    form.addEventListener('submit', (x) => {
      x.preventDefault();
      const v = { name: form.name.value.trim(), start: form.start.value, end: form.end.value };
      if (isNew) {
        const id = 't' + Date.now().toString(36);
        const src = curTerm().id;
        saveTerms([...ts, { id, ...v }]);
        if (form.copy?.checked) st.batch(() => termSlots(src).forEach((o) => st.upsert('slots', { ...o, id: slotId(id, o.day, o.period), term: id }, { silent: true })));
        ui.term = id;
        localStorage.setItem('mycal.term', id);
      } else saveTerms(ts.map((x) => (x.id === t.id ? { ...x, ...v } : x)));
      closeModal();
      render();
    });
    sheet.addEventListener('click', (x) => {
      if (x.target.closest('[data-act]')?.dataset.act !== 'term-del') return;
      if (!confirm(`「${t.name}」とその授業をすべて削除しますか？`)) return;
      st.batch(() => termSlots(t.id).forEach((o) => st.upsert('slots', { id: o.id, deleted: true }, { silent: true })));
      saveTerms(ts.filter((x) => x.id !== t.id));
      ui.term = null;
      closeModal();
      render();
    });
  });
}

// TACTの授業名「○○(2026年度秋１期/水１限,水２限)」から時間割を作る
const toHalf = (s) => String(s).replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));
function parseCourseTitle(title) {
  const m = String(title).match(/[（(]\s*(\d{4}|[０-９]{4})年度\s*([^/／()（）]*)[/／]([^()（）]*)[)）]\s*$/);
  if (!m) return null;
  const year = toHalf(m[1]);
  const termName = toHalf(m[2]).trim();
  const slots = [];
  for (const part of m[3].split(/[,、，]/)) {
    const x = toHalf(part).match(/([月火水木金土])\s*(\d+)\s*限/);
    if (x) slots.push({ day: '日月火水木金土'.indexOf(x[1]), period: Number(x[2]) });
  }
  if (!termName || termName.includes('未確定') || !slots.length) return null;
  return { year, termName, slots, name: shortCourse(title) };
}

function buildFromTact() {
  const sites = st.store.data.settings.tactSites || {};
  const parsed = Object.entries(sites).map(([id, title]) => ({ id, ...parseCourseTitle(title) })).filter((x) => x.name && x.slots);
  if (!parsed.length) return null;
  const year = parsed.reduce((m, x) => (x.year > m ? x.year : m), '0');
  const list = parsed.filter((x) => x.year === year);
  let ts = terms();
  // まだ何も入っていない最初の時間割は使い回す
  const blank = ts.length === 1 && !termSlots(ts[0].id).length && ts[0].name === '時間割';
  const termIdOf = {};
  // 「春」「秋」のような学期通しの授業は、その学期の1期・2期の両方に入れる
  const quarters = new Set(list.map((x) => x.termName).filter((n) => /[12]期$/.test(n)));
  const expandTerm = (n) => (/[12]期$/.test(n) ? [n] : [`${n}1期`, `${n}2期`].some((q) => quarters.has(q)) ? [`${n}1期`, `${n}2期`] : [n]);
  for (const c of list) c.termNames = expandTerm(c.termName);
  const names = [...new Set(list.flatMap((x) => x.termNames))].sort();
  names.forEach((nm, i) => {
    let t = ts.find((x) => x.name === nm);
    if (!t) {
      if (blank && i === 0) { t = { ...ts[0], name: nm }; ts = [t]; }
      else { t = { id: 't' + Date.now().toString(36) + i, name: nm, start: '', end: '' }; ts = [...ts, t]; }
    }
    termIdOf[nm] = t.id;
  });
  saveTerms(ts);
  let added = 0, skipped = 0;
  const maxP = Math.max(...list.flatMap((x) => x.slots.map((s) => s.period)));
  const sat = list.some((x) => x.slots.some((s) => s.day === 6));
  st.batch(() => {
    list.forEach((c, ci) => c.termNames.forEach((tn) => {
      const tid = termIdOf[tn];
      for (const sl of c.slots) {
        const existing = termSlots(tid).find((o) => o.day === sl.day && o.period === sl.period && o.name);
        if (existing) { skipped++; continue; }
        st.upsert('slots', { id: slotId(tid, sl.day, sl.period), term: tid, day: sl.day, period: sl.period, name: c.name, room: '', teacher: '', link: `${TACT_BASE}/portal/site/${encodeURIComponent(c.id)}`, color: COLORS[(ci * 5) % COLORS.length], note: '', exam: '', attend: '', grade: {} }, { silent: true });
        added++;
      }
    }));
  });
  const tt = st.store.data.timetable;
  if (maxP > tt.periods.length || (sat && !tt.saturday)) {
    const periods = tt.periods.slice();
    while (periods.length < maxP) { const last = periods[periods.length - 1]; const s0 = toMin(last.e) + 15; const f = (m) => `${pad(Math.floor(m / 60) % 24)}:${pad(m % 60)}`; periods.push({ s: f(s0), e: f(s0 + 90) }); }
    st.setObj('timetable', { periods, saturday: tt.saturday || sat });
  }
  ui.term = termIdOf[names[0]];
  localStorage.setItem('mycal.term', ui.term);
  return { added, skipped, terms: names };
}

function openTtSettings() {
  const tt = st.store.data.timetable;
  let periods = tt.periods.map((p) => ({ ...p }));
  const draw = () => periods.map((p, i) => `<div class="frow times"><b class="pn">${i + 1}限</b><input type="time" data-pi="${i}" data-k="s" value="${p.s}"><span>〜</span><input type="time" data-pi="${i}" data-k="e" value="${p.e}"></div>`).join('');
  openModal(`
    <form data-form="tt">
      <div class="mhead"><button type="button" class="link" data-act="close">キャンセル</button><b>時間割の設定</b><button class="link strong">保存</button></div>
      <div class="flabel">「${esc(curTerm().name)}」</div>
      <div class="row"><button type="button" data-act="term-edit">名前・期間を変える／削除</button></div>
      <div class="flabel">時限（全部の時間割で共通）</div>
      <div id="plist">${draw()}</div>
      <div class="row"><button type="button" data-act="p-add">時限を追加</button><button type="button" data-act="p-rm">最後の時限を削除</button></div>
      <div class="frow"><label class="sw"><input type="checkbox" name="saturday" ${tt.saturday ? 'checked' : ''}><span>土曜日も表示</span></label></div>
      <div class="frow"><label class="sw"><input type="checkbox" name="showInDay" ${tt.showInDay ? 'checked' : ''}><span>授業を「今日」の画面に表示</span></label></div>
    </form>`,
  (sheet) => {
    const form = $('form', sheet);
    sheet.addEventListener('input', (x) => {
      const el = x.target;
      if (el.dataset.pi != null) periods[el.dataset.pi][el.dataset.k] = el.value;
    });
    sheet.addEventListener('click', (x) => {
      const a = x.target.closest('[data-act]')?.dataset.act;
      if (a === 'term-edit') { closeModal(); openTermModal(curTerm().id); return; }
      if (a === 'p-add') { const last = periods[periods.length - 1] || { e: '08:30' }; const s = toMin(last.e) + 15; const f = (m) => `${pad(Math.floor(m / 60) % 24)}:${pad(m % 60)}`; periods.push({ s: f(s), e: f(s + 90) }); }
      if (a === 'p-rm' && periods.length > 1) periods.pop();
      if (a === 'p-add' || a === 'p-rm') $('#plist', sheet).innerHTML = draw();
    });
    form.addEventListener('submit', (x) => {
      x.preventDefault();
      st.setObj('timetable', { periods, saturday: form.saturday.checked, showInDay: form.showInDay.checked });
      closeModal();
    });
  });
}

// ---------- TACT 取込 ----------
function openTactImport() {
  const hasSites = Object.keys(st.store.data.settings.tactSites || {}).length > 0;
  openModal(`
    <div class="mhead"><button type="button" class="link" data-act="close">閉じる</button><b>TACTから取り込む</b><span></span></div>
    <p class="hint">PCのブラウザでTACTにログインしてから行ってください。それぞれ「開く → 全部コピー → 下に貼り付け → 取り込む」です。</p>
    <ol class="steps">
      <li><b>授業の一覧</b>（授業名を付けるため・最初に1回）${hasSites ? ' <small>✓取込済み</small>' : ''}<br><a class="btn" href="${TACT_SITE_JSON}" target="_blank" rel="noopener">授業一覧を開く ↗</a></li>
      <li><b>課題の一覧</b>（授業ページへのリンクが付きます）<br><a class="btn" href="${TACT_MY_JSON}" target="_blank" rel="noopener">課題一覧を開く ↗</a></li>
    </ol>
    <textarea id="tactjson" rows="6" placeholder='開いたページの文字をここに貼り付け'></textarea>
    <div class="row"><button class="primary" id="tactgo">取り込む</button><button id="tactpaste">クリップボードから貼り付け</button></div>
    <p class="hint">どちらを貼り付けたかは自動で判断します。提出済みの課題は完了の状態で取り込まれます（初回のみ）。</p>`,
  (sheet) => {
    $('#tactpaste', sheet).onclick = async () => {
      try { $('#tactjson', sheet).value = await navigator.clipboard.readText(); } catch { alert('貼り付けできませんでした。手動で貼り付けてください。'); }
    };
    $('#tactgo', sheet).onclick = () => {
      try {
        const r = parseTactPaste($('#tactjson', sheet).value);
        if (r.type === 'sites') {
          const x = importSites(r.sites);
          toast(`授業一覧: ${x.count}件を読み込みました${x.updated ? `（課題${x.updated}件に授業名を付与）` : ''}。次は課題の一覧です`);
          $('#tactjson', sheet).value = '';
          $('.steps li small', sheet)?.remove();
          if (!$('#ttbuild', sheet)) {
            $('.steps', sheet).insertAdjacentHTML('afterend', '<div class="row"><button type="button" id="ttbuild">📅 この授業一覧から時間割を作る</button></div>');
            $('#ttbuild', sheet).onclick = () => {
              const b = buildFromTact();
              if (!b) return alert('授業名から曜日・時限を読み取れませんでした');
              toast(`時間割: ${b.terms.join('・')} に ${b.added}コマ追加`);
              $('#ttbuild', sheet).disabled = true;
              $('#ttbuild', sheet).textContent = '✓ 時間割を作りました';
            };
          }
          return;
        }
        const res = importTact(r.items);
        closeModal();
        toast(`TACT: ${res.added}件追加・${res.updated}件更新（全${r.items.length}件）`);
        ui.todoFilter = 'tact';
        go('todo');
      } catch (e) {
        alert(e.message);
      }
    };
  });
}

// ================= トースト =================
let toastTimer;
function toast(msg, undo) {
  const el = $('#toast');
  el.innerHTML = `<span>${esc(msg)}</span>${undo ? '<button>元に戻す</button>' : ''}`;
  el.hidden = false;
  if (undo) $('button', el).onclick = () => { undo(); el.hidden = true; };
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.hidden = true), 3500);
}

// ================= 操作 =================
function go(v) {
  if (v !== ui.view) ui.vapidSecret = null;
  ui.view = v;
  ui._scrolled = false;
  localStorage.setItem('mycal.view', v);
  $('#main').scrollTop = 0;
  render();
}

const actions = {
  nav: (el) => go(el.dataset.v),
  close: closeModal,
  'day-move': (el) => { ui.date = ymd(addDays(parseYmd(ui.date), Number(el.dataset.n))); ui._scrolled = false; render(); },
  'day-today': () => { ui.date = today(); ui._scrolled = false; render(); },
  'month-move': (el) => { const [y, m] = ui.month.split('-').map(Number); const d = new Date(y, m - 1 + Number(el.dataset.n), 1); ui.month = `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; render(); },
  'month-today': () => { ui.month = today().slice(0, 7); render(); },
  'month-day': (el) => {
    // 1回目のタップで選ぶ（下に一覧が出る）、選んでいる日をもう一度タップで1日の画面へ
    if (ui.date === el.dataset.date) { go('day'); return; }
    ui.date = el.dataset.date;
    if (ui.date.slice(0, 7) !== ui.month) ui.month = ui.date.slice(0, 7);
    render();
  },
  'month-open': (el) => { ui.date = el.dataset.date; go('day'); },
  'ev-edit': (el) => openEventModal({ id: el.dataset.id, occ: el.dataset.date }),
  'todo-edit': (el) => openTodoModal(el.dataset.id),
  'todo-toggle': (el) => toggleTodo(el.dataset.id),
  'todo-to-cal': (el) => todoToCal(el.dataset.id),
  'qa-due': () => {
    const t = $('form[data-form=quick-todo] input[name=title]')?.value || '';
    ui.qaDue = !ui.qaDue;
    render();
    const inp = $('form[data-form=quick-todo] input[name=title]');
    if (inp) { inp.value = t; inp.focus(); }
  },
  'todo-filter': (el) => { ui.todoFilter = el.dataset.f; render(); },
  'slot-edit': (el) => openSlotModal(el.dataset.id),
  'slot-new': (el) => openSlotModal(null, Number(el.dataset.day), Number(el.dataset.period)),
  'tt-settings': openTtSettings,
  'term-sel': (el) => { ui.term = el.dataset.id; localStorage.setItem('mycal.term', ui.term); render(); },
  'term-add': () => openTermModal(null),
  'tt-color': (el) => { ui.ttColor = el.dataset.m; localStorage.setItem('mycal.ttColor', ui.ttColor); render(); },
  'tt-from-tact': () => {
    if (!Object.keys(st.store.data.settings.tactSites || {}).length) {
      toast('先にTACTの「授業の一覧」を取り込んでください');
      openTactImport();
      return;
    }
    const r = buildFromTact();
    if (!r) return alert('授業名から曜日・時限を読み取れませんでした');
    render();
    toast(`${r.terms.join('・')} に ${r.added}コマ追加${r.skipped ? `（入力済み${r.skipped}コマはそのまま）` : ''}`);
  },
  'tact-import': openTactImport,
  'sync-now': () => st.sync(),
  'push-on': async () => {
    try {
      const sub = await enablePush(st.store.data.settings.vapidPublicKey);
      st.upsert('subs', { id: deviceId(), name: deviceName(), sub });
      toast('この端末で通知を受け取れるようになりました');
    } catch (e) { alert(e.message); }
  },
  'push-test': async () => {
    try { await localNotify('⏰ 通知テスト', '締切が近づくとこのように通知されます', location.href); } catch (e) { alert(e.message); }
  },
  'push-del': async (el) => {
    if (el.dataset.id === deviceId()) await disablePush().catch(() => {});
    st.remove('subs', el.dataset.id);
  },
  'vapid-gen': async () => {
    if (st.store.data.settings.vapidPublicKey && !confirm('鍵を作り直すと、全端末で通知の再登録と Secrets の更新が必要です。続けますか？')) return;
    const k = await generateVapid();
    st.setObj('settings', { vapidPublicKey: k.publicKey });
    // 古い購読は使えなくなるので削除
    st.batch(() => st.list('subs').forEach((s) => st.upsert('subs', { id: s.id, deleted: true }, { silent: true })));
    ui.vapidSecret = k.privateKey;
    render();
  },
  'copy-pk': async () => { try { await navigator.clipboard.writeText($('#pk').textContent); toast('コピーしました'); } catch { alert('コピーできませんでした。長押しで選択してください。'); } },
  export: () => {
    const blob = new Blob([JSON.stringify(st.store.data, null, 1)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `calendar-backup-${today()}.json`;
    a.click();
  },
};

const changeActions = {
  'day-jump': (el) => { if (el.value) { ui.date = el.value; ui._scrolled = false; render(); } },
  'month-jump': (el) => { if (el.value) { ui.month = el.value; render(); } },
  'notify-th': () => st.setObj('settings', { notifyBefore: $$('[data-act-change=notify-th]:checked').map((x) => Number(x.value)) }),
  'color-label': (el) => st.setObj('settings', { colorLabels: { ...st.store.data.settings.colorLabels, [el.dataset.c]: el.value.trim() } }),
  'import-file': async (el) => {
    const f = el.files[0];
    if (!f) return;
    try { st.replaceData(JSON.parse(await f.text())); toast('読み込みました（既存のデータとマージ）'); } catch (e) { alert('読み込めませんでした: ' + e.message); }
  },
};

document.addEventListener('click', (e) => {
  if (e.target.closest('a[href]')) return; // リンクはそのまま開く
  const m = $('#modal');
  if (e.target === m) return closeModal();
  const el = e.target.closest('[data-act]');
  if (!el) return;
  if (m.contains(el) && el.dataset.act !== 'close') return; // モーダル内は各モーダルで処理
  actions[el.dataset.act]?.(el, e);
});
document.addEventListener('change', (e) => {
  const el = e.target.closest('[data-act-change]');
  if (el) changeActions[el.dataset.actChange]?.(el, e);
});
document.addEventListener('submit', (e) => {
  const f = e.target;
  if (f.dataset.form === 'quick-todo') {
    e.preventDefault();
    const due = f.date?.value ? `${f.date.value}T${f.time?.value || '23:59'}` : '';
    st.upsert('todos', { title: f.title.value.trim(), due, source: 'manual', done: false, color: DEFAULT_COLOR });
    f.reset();
    if (ui.todoFilter === 'done' || ui.todoFilter === 'tact') ui.todoFilter = 'open';
    render();
    $('form[data-form=quick-todo] input[name=title]')?.focus();
  }
  if (f.dataset.form === 'gh') {
    e.preventDefault();
    st.setCfg({ owner: f.owner.value.trim(), repo: f.repo.value.trim(), path: f.path.value.trim() || 'data.json', branch: f.branch.value.trim(), token: f.token.value.trim() });
    st.sync();
  }
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !$('#modal').hidden) closeModal();
});

$('#fab').onclick = () => (ui.view === 'todo' ? openTodoModal() : openEventModal({ date: ui.view === 'month' && ui.month !== today().slice(0, 7) ? ui.month + '-01' : ui.date }));
$('#sync').onclick = () => (st.configured() ? st.sync() : go('settings'));

// 月の画面：左右スワイプで月を切り替え
let swipe = null;
document.addEventListener('touchstart', (e) => {
  if (ui.view !== 'month' || !e.target.closest('#mgrid')) return;
  swipe = { x: e.touches[0].clientX, y: e.touches[0].clientY };
}, { passive: true });
document.addEventListener('touchend', (e) => {
  if (!swipe) return;
  const dx = e.changedTouches[0].clientX - swipe.x, dy = e.changedTouches[0].clientY - swipe.y;
  swipe = null;
  if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) actions['month-move']({ dataset: { n: dx < 0 ? 1 : -1 } });
}, { passive: true });

// ================= 起動 =================
st.onChange(() => {
  // 設定画面で入力中は書きかけの内容を消さないよう、状態表示だけ更新
  if (ui.view === 'settings' && document.activeElement?.matches('#main input, #main textarea, #main select')) {
    const s = st.store.status;
    $('#sync').className = `sync ${s.state}`;
    const p = $('#main .status');
    if (p) { p.className = `status ${s.state}`; p.textContent = '状態: ' + s.msg; }
    return;
  }
  render();
});
render();
registerSW();

// 公開URLを記録（通知を押したときに開くため）
if (location.protocol === 'https:') {
  const appUrl = location.origin + location.pathname.replace(/index\.html$/, '');
  if (st.store.data.settings.appUrl !== appUrl && !/localhost|127\.0\.0\.1/.test(location.host)) st.setObj('settings', { appUrl });
}

st.sync();
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') { st.sync(); render(); }
});
window.addEventListener('online', () => st.sync());
setInterval(() => { if (document.visibilityState === 'visible') st.sync(); }, 5 * 60 * 1000);
setInterval(() => { if (document.visibilityState === 'visible' && $('#modal').hidden && ['day', 'timetable'].includes(ui.view)) render(); }, 60 * 1000);

// 起動直後の初回案内
if (!st.configured() && !localStorage.getItem('mycal.welcomed')) {
  localStorage.setItem('mycal.welcomed', '1');
  setTimeout(() => toast('⚙️設定からGitHub同期を設定すると、全端末で共有できます'), 800);
}
