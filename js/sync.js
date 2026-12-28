// 端末どうしの同期。保存先は利用者の GitHub の非公開リポジトリにある1つのファイル（中身は JSON バックアップと同じ形）。
// 取得 → 統合（記録ごとに新しい更新が勝つ・削除は墓標）→ 端末へ反映 → 違いがあれば書き戻す。
// 公開のリポジトリには書かない。読めない・形の分からないファイルは上書きしない。APIキーとトークンは送らない。
import * as store from './store.js';
import {buildBackup, planImport} from './backup.js';
import {STORES, now} from './schema.js';
import {canon} from './merge.js';

const API = 'https://api.github.com/repos/', FILE = 'library.json', CONF = 'sync', STATE = 'syncState';
const TRIES = 5;

class Stop extends Error { constructor(state, message) { super(message); this.state = state; } }
export const getConf = async () => await store.getMeta(CONF) || null;
export const getState = async () => await store.getMeta(STATE) || {state: 'idle', at: '', message: ''};
// 「owner/name」。リポジトリの URL を貼られてもよい
export const repoName = s => (/^(?:https:\/\/github\.com\/)?([\w-]+\/[\w.-]+?)(?:\.git)?\/?$/.exec(s.trim()) || [])[1] || '';

const encode = s => { const b = new TextEncoder().encode(s); let t = ''; for (let i = 0; i < b.length; i += 8192) t += String.fromCharCode(...b.subarray(i, i + 8192)); return btoa(t); };
const decode = s => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\s/g, '')), c => c.charCodeAt(0)));

async function call({repo, token}, path, {body, accept = []} = {}) {
  let r;
  try {
    r = await fetch(API + repo + path, {method: body ? 'PUT' : 'GET', body: body && JSON.stringify(body), credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store', signal: AbortSignal.timeout(20000),
      headers: {authorization: 'Bearer ' + token, accept: 'application/vnd.github+json', ...(body ? {'content-type': 'application/json'} : {})}});
  } catch { throw new Stop('offline', 'GitHub につながらない'); }
  if (r.ok) { try { return await r.json(); } catch { throw new Stop('offline', '通信が途中で切れた'); } }
  if (accept.includes(r.status)) return null;
  if (r.status === 401) throw new Stop('error', 'トークンが無効か、期限が切れている');
  if (r.status === 429 || (r.status === 403 && r.headers.get('x-ratelimit-remaining') === '0')) throw new Stop('offline', 'GitHub の回数制限中');
  if (r.status === 403) throw new Stop('error', 'トークンに Contents の読み書きの権限がない');
  if (r.status === 404) throw new Stop('error', '保存先が見つからない。名前と、トークンで選んだリポジトリを確かめる');
  throw new Stop(r.status >= 500 ? 'offline' : 'error', 'GitHub の応答 ' + r.status);
}
// 公開のリポジトリには記録を置かない。後から公開に変えられることもあるので、書く前に毎回確かめる
async function checkPrivate(conf) { if ((await call(conf, '')).private !== true) throw new Stop('error', '保存先が公開リポジトリなので同期しない。非公開にする'); }
const pull = conf => readFile(conf, FILE);
export const repoInfo = conf => call(conf, '');
// 返り値：{sha, text}。ファイルがなければ text は null、known と同じ版なら ''（中身は読まない）
export async function readFile(conf, file, known) {
  const f = await call(conf, '/contents/' + file, {accept: [404]});
  if (!f) return {sha: undefined, text: null};
  if (known && f.sha === known) return {sha: f.sha, text: ''};
  // 1MB を超えると中身が省かれるので、別に取る
  return {sha: f.sha, text: decode(f.encoding === 'base64' ? f.content : (await call(conf, '/git/blobs/' + f.sha)).content)};
}

// 日時だけでなく中身も比べる（同じ日時で中身の違う記録を、そろったと見なさない）
const index = b => new Map(STORES.flatMap(s => [...(b.data[s] || []).map(r => [s + ':' + r.id, canon(r)]), ...(b.deleted?.[s] || []).map(t => ['x' + s + ':' + t.id, t.deleted])]));
const same = (a, b) => { const x = index(a), y = index(b); return x.size === y.size && [...x].every(([k, v]) => y.get(k) === v); };

// 外部の記録を端末へ反映する。返り値：変わった記録の数
async function apply(text) {
  let plan;
  try { plan = await planImport(text); } catch (e) { throw new Stop('error', '保存先のファイルを読めない（' + e.message + '）。上書きはしていない。アプリを開き直して新しい版にする'); }
  if (plan.bad) throw new Stop('error', '保存先に読めない記録が' + plan.bad + '件ある。上書きはしていない');
  const cur = await store.getDeleted(); let n = 0;
  for (const s of STORES) {
    const p = plan.stores[s], tombs = Object.fromEntries(Object.entries(p.deleted).filter(([id, t]) => !cur[s][id] || t > cur[s][id]));
    await store.removeMany(s, tombs); n += p.removed;
    if (p.added + p.updated) n += await store.putMany(s, p.records);
  }
  return n;
}

async function round(conf, order) {
  let changed = 0;
  for (let i = 0; i < TRIES; i++) {
    const {sha, text} = await pull(conf);
    if (text !== null) changed += await order(() => apply(text));
    const mine = await buildBackup();
    if (text !== null && same(mine, JSON.parse(text.replace(/^\uFEFF/, '')))) return changed;
    for (const s of STORES) { mine.data[s].sort((a, b) => a.id < b.id ? -1 : 1); mine.deleted[s].sort((a, b) => a.id < b.id ? -1 : 1); }
    await checkPrivate(conf);
    // sha が古い（＝読んだ後に別の端末が書いた）と 409・422 になる。取り直して統合し直す
    if (await call(conf, '/contents/' + FILE, {body: {message: 'Amadeus Library の同期', content: encode(JSON.stringify(mine, null, 1)), sha}, accept: [409, 422]})) return changed;
    await new Promise(r => setTimeout(r, 200 + Math.random() * 600 * (i + 1)));
  }
  throw new Stop('offline', 'ほかの端末の書き込みと重なった');
}

let running = null, again = false;
// 1回同期する。重ねて呼ばれたら、走っている1回の後にもう1回だけ行う。返り値：{state, at, message, changed}
export function sync(order = fn => fn()) {
  if (running) { again = true; return running; }
  const work = async () => {
    const conf = await getConf(); if (!conf) return {...await getState(), changed: 0};
    const before = await getState(); let s, changed = 0;
    try { changed = await round(conf, order); s = {state: 'ok', at: now(), message: ''}; }
    catch (e) { s = {state: e.state || 'error', at: before.at, message: e.state ? e.message : '端末内の処理に失敗した'}; }
    if (await getConf()) await store.setMeta(STATE, s);
    return {...s, changed};
  };
  const once = () => navigator.locks ? navigator.locks.request('amadeus-library.sync', work) : work();   // 別のタブと同時に走らせない
  return running = (async () => { let r = await once(); while (again) { again = false; const q = await once(); r = {...q, changed: q.changed + r.changed}; } return r; })().finally(() => { running = null; again = false; });
}
// つなぐ：保存先を確かめてから設定を残す。だめなら例外
export async function connect(repo, token) {
  const conf = {repo: repoName(repo), token: token.trim()};
  if (!conf.repo) throw Error('保存先は「利用者名/リポジトリ名」で入れる');
  if (!conf.token) throw Error('トークンを入れる');
  await checkPrivate(conf);
  await store.setMeta(STATE, {state: 'idle', at: '', message: ''}); await store.setMeta(CONF, conf);
}
export async function disconnect() { await store.setMeta(CONF, null); await store.setMeta(STATE, {state: 'idle', at: '', message: ''}); }
