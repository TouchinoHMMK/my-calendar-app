// GitHub Contents API でデータファイルを読み書きする
const API = 'https://api.github.com';

function b64enc(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
function b64dec(b64) {
  const bin = atob(b64.replace(/\s/g, ''));
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

function url(cfg) {
  const path = (cfg.path || 'data.json').split('/').map(encodeURIComponent).join('/');
  return `${API}/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(cfg.repo)}/contents/${path}`;
}
function headers(cfg) {
  return {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${cfg.token}`,
    'X-GitHub-Api-Version': '2022-11-28',
  };
}
async function fail(res) {
  let msg = '';
  try {
    msg = (await res.json()).message || '';
  } catch {}
  const hint = {
    401: 'トークンが無効です',
    403: 'トークンの権限が足りません（Contents: Read and write が必要）',
    404: 'リポジトリが見つかりません（名前・トークンの対象リポジトリを確認）',
  }[res.status];
  const e = new Error(`${hint || 'GitHubエラー'} (${res.status}${msg ? ': ' + msg : ''})`);
  e.status = res.status;
  return e;
}

export async function ghGet(cfg) {
  const q = cfg.branch ? `?ref=${encodeURIComponent(cfg.branch)}` : '';
  const res = await fetch(url(cfg) + q, { headers: headers(cfg), cache: 'no-store' });
  if (res.status === 404) {
    // ファイルが無いのか、リポジトリが無いのかを区別
    const r2 = await fetch(`${API}/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(cfg.repo)}`, {
      headers: headers(cfg),
      cache: 'no-store',
    });
    if (r2.ok) return null;
    throw await fail(r2);
  }
  if (!res.ok) throw await fail(res);
  const j = await res.json();
  return { sha: j.sha, data: JSON.parse(b64dec(j.content || '')) };
}

export async function ghPut(cfg, data, sha) {
  const body = {
    message: `update calendar data (${new Date().toISOString()})`,
    content: b64enc(JSON.stringify(data, null, 1)),
  };
  if (sha) body.sha = sha;
  if (cfg.branch) body.branch = cfg.branch;
  const res = await fetch(url(cfg), { method: 'PUT', headers: headers(cfg), body: JSON.stringify(body) });
  if (!res.ok) throw await fail(res);
  return (await res.json()).content.sha;
}
