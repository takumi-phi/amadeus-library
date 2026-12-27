// Amadeus Writing System（AWS）のカードを、本ごとに見せる。AWS が GitHub に置いた amadeus-writing.json を読むだけで、書かない。
// カードには ISBN がないので書名で照合する。カードの控えは端末の cache にだけ置き、同期・バックアップに入れない
import * as store from './store.js';
import {getConf, readFile, repoInfo, repoName} from './sync.js';
import {matches} from './links.js';

const FILE = 'amadeus-writing.json', KEY = 'writing', CACHE = 'writing:cards', EVERY = 300000;
const TYPES = ['引用', '要約', '構成', '主張', '概念', '疑問', '関連'];
const str = v => typeof v === 'string' ? v.trim() : '';
let last = 0, running = null;
export const getLink = async () => await getConf() ? await store.getMeta(KEY) || null : null;
export const guess = conf => conf.repo.split('/')[0] + '/amadeus-writing-data';

export function parse(text) {
  const d = JSON.parse(text.replace(/^\uFEFF/, ''));
  if (d?.app !== 'amadeus-writing' || !Array.isArray(d.data?.cards)) throw Error('AWS の記録ではない');
  return d.data.cards.filter(c => (c?.kind === 'quote' || c?.kind === 'reading') && str(c.source?.title) && str(c.text))
    .map(c => ({type: c.kind === 'quote' ? '引用' : TYPES.includes(c.note) ? c.note : '主張', text: str(c.text), title: str(c.source.title), locator: str(c.source.locator), created: str(c.created)}));
}
export async function cardsOf(title) {
  if (!await getLink()) return [];
  const list = ((await store.getCache()).get(CACHE)?.value?.cards || []).filter(c => matches(c.title, title));
  return TYPES.map(t => [t, list.filter(c => c.type === t).sort((a, b) => a.created.localeCompare(b.created))]).filter(x => x[1].length);
}
// 読み直す。返り値：カードが変わったか。つながらないときは前の控えを使い続ける
export function refresh(force = false) {
  if (running) return running;
  return running = (async () => {
    const conf = await getConf(), w = await getLink(); if (!w || (!force && Date.now() - last < EVERY)) return false;
    const old = (await store.getCache()).get(CACHE)?.value;
    try {
      const f = await readFile({...conf, repo: w.repo}, FILE, old?.sha); last = Date.now();
      if (f.text === null) throw Error('AWS の記録が見つからない。AWS で自動保存をつないだかを確かめる');
      if (f.text) { let cards; try { cards = parse(f.text); } catch (e) { throw Error('AWS の記録を読めない（' + e.message + '）'); } await store.setCache({[CACHE]: {sha: f.sha, cards}}); }
      if (w.error) await store.setMeta(KEY, {repo: w.repo, error: ''});
      return !!f.text;
    } catch (e) {
      if (e.state !== 'offline') await store.setMeta(KEY, {repo: w.repo, error: e.message});
      if (force) throw e;
      return false;
    }
  })().finally(() => { running = null; });
}
export async function connect(repo) {
  const name = repoName(repo), conf = await getConf(); if (!name) throw Error('「利用者名/リポジトリ名」で入れる');
  await repoInfo({...conf, repo: name});
  await store.setCache({[CACHE]: null}); await store.setMeta(KEY, {repo: name, error: ''});
  try { await refresh(true); } catch (e) { await disconnect(); throw e; }
}
export async function disconnect() { await store.setMeta(KEY, null); await store.setCache({[CACHE]: null}); }
