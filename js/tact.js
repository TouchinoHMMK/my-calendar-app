// TACT（Sakai）の課題一覧 JSON を取り込む
import { pad, TACT_BASE, TACT_COLOR } from './util.js';
import { list, batch, upsert, store, setObj } from './store.js';

export const TACT_MY_JSON = `${TACT_BASE}/direct/assignment/my.json`;
export const TACT_SITE_JSON = `${TACT_BASE}/direct/site.json?_limit=500`;

// 「線形代数学の発展１(2026年度秋１期/木３限)」→「線形代数学の発展１」
export const shortCourse = (t) => {
  let s = String(t || '').trim(), prev;
  // 末尾の「(2026年度秋１期/木３限)」「（2022年度以後入学生）」などを取る
  do { prev = s; s = s.replace(/\s*[（(][^（()）]*(年度|入学)[^（()）]*[)）]\s*$/, '').trim(); } while (s !== prev);
  return s || String(t || '').trim();
};

// 貼り付けた文字が授業一覧か課題一覧かを判定して読む
export function parseTactPaste(text) {
  let j;
  try {
    j = JSON.parse(text.trim());
  } catch {
    throw new Error('JSONとして読み取れませんでした。ページの文字をすべてコピーして貼り付けてください。');
  }
  if (j && Array.isArray(j.site_collection)) {
    const sites = {};
    for (const x of j.site_collection) if (x && x.id) sites[x.id] = x.title || x.entityTitle || '';
    return { type: 'sites', sites };
  }
  return { type: 'assignments', items: parseTactJson(text) };
}

// 授業一覧（サイトID→授業名）を保存し、取り込み済みの課題にも授業名を付ける
export function importSites(sites) {
  setObj('settings', { tactSites: { ...(store.data.settings.tactSites || {}), ...sites } });
  let n = 0;
  batch(() => {
    for (const t of list('todos')) {
      if (t.source !== 'tact' || !t.tactSite || t.course) continue;
      const name = shortCourse(sites[t.tactSite]);
      if (name) { upsert('todos', { ...t, course: name }, { silent: true }); n++; }
    }
  });
  return { count: Object.keys(sites).length, updated: n };
}

function toMs(v) {
  if (v == null) return null;
  if (typeof v === 'number') return v > 1e12 ? v : v * 1000;
  if (typeof v === 'string') {
    const t = Date.parse(v);
    return isNaN(t) ? null : t;
  }
  if (typeof v === 'object') {
    if (v.epochSecond != null) return v.epochSecond * 1000;
    if (v.time != null) return v.time;
  }
  return null;
}
function localStr(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function parseTactJson(text) {
  let j;
  try {
    j = JSON.parse(text.trim());
  } catch {
    throw new Error('JSONとして読み取れませんでした。my.json のページの文字をすべてコピーして貼り付けてください。');
  }
  const arr = j.assignment_collection || j.assignments || (Array.isArray(j) ? j : null);
  if (!arr) throw new Error('課題データ（assignment_collection）が見つかりませんでした。');
  return arr
    .filter((a) => a && a.id && !a.draft)
    .map((a) => {
      const ms = toMs(a.dueTime) ?? toMs(a.dueTimeString) ?? toMs(a.dueDate) ?? toMs(a.closeTime);
      const site = a.context || '';
      const submitted = (a.submissions || []).some((s) => s && s.submitted === true && (s.dateSubmitted || s.dateSubmittedEpochSeconds));
      return {
        aid: String(a.id),
        title: a.title || '(無題の課題)',
        site,
        siteTitle: a.siteTitle || '',
        due: ms ? localStr(ms) : '',
        link: site ? `${TACT_BASE}/portal/site/${encodeURIComponent(site)}` : TACT_BASE,
        submitted,
      };
    });
}

const norm = (s) => String(s || '').replace(/\s/g, '').toLowerCase();

// 同じ課題を重複登録しないように探す
export function findSame(todos, item) {
  return todos.find((t) => {
    if (t.source !== 'tact' || t.kind === 'quiz') return false;
    if (item.tactAid && t.tactAid === item.tactAid) return true;
    if (!t.due || !item.due || t.due !== item.due) return false;
    const a = norm(t.title), b = norm(item.title);
    return a && b && (a.includes(b) || b.includes(a));
  });
}

export function courseForSite(site) {
  if (!site) return null;
  return list('slots').find((s) => s.link && s.link.includes(site)) || null;
}

export function importTact(items) {
  let added = 0, updated = 0;
  batch(() => {
    for (const a of items) {
      const slot = courseForSite(a.site);
      const course = slot?.name || shortCourse(store.data.settings.tactSites?.[a.site] || a.siteTitle);
      const cand = { tactAid: a.aid, title: a.title, due: a.due };
      const ex = findSame(list('todos'), cand);
      if (ex) {
        const patch = { ...ex, tactAid: a.aid, tactSite: a.site, kind: 'assignment', link: a.link, course: ex.course || course };
        if (slot?.color && (!ex.color || ex.color === TACT_COLOR)) patch.color = slot.color;
        if (a.submitted && !ex.done) Object.assign(patch, { done: true, doneAt: Date.now() }); // TACTで提出済みなら完了に
        if (!ex.edited) Object.assign(patch, { title: a.title, due: a.due });
        if (JSON.stringify(patch) !== JSON.stringify(ex)) {
          upsert('todos', patch, { silent: true });
          updated++;
        }
      } else if (!store.data.todos.some((t) => t.id === 'tact-a-' + a.aid && t.deleted)) {
        upsert('todos', {
          id: 'tact-a-' + a.aid,
          source: 'tact',
          tactAid: a.aid,
          tactSite: a.site,
          kind: 'assignment',
          title: a.title,
          due: a.due,
          link: a.link,
          course,
          color: slot?.color || TACT_COLOR,
          done: a.submitted,
          note: '',
        }, { silent: true });
        added++;
      }
    }
  });
  return { added, updated };
}
