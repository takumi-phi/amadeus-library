// データの形。JSONバックアップの schema 版番号もここで管理する。
// 記録はリポジトリに入れない（端末のIndexedDBとJSONバックアップだけに置く）。
import {isDate} from './merge.js';
import {DEFAULTS, FIELDS, FORMATS, OWNS, READS, WANT} from './config.js';
import {toISBN13} from './isbn.js';
import {TYPES} from './links.js';

export const APP = 'amadeus-library';
export const SCHEMA = 2;            // JSONバックアップの形式版。形を変えたら上げ、migrate() に変換を足す
export const DB_NAME = 'amadeus-library';
export const DB_VERSION = 2;        // IndexedDBの版。ストアを増やしたら上げる
export const STORES = ['books', 'links']; // バックアップ・統合の対象
export const BACKUP_WARN_DAYS = 7;  // 最終書き出しからこの日数を超えたら警告

export const uid = () => crypto.randomUUID();
export const now = () => new Date().toISOString();
// 今の時刻。ただし前の日時より必ず後にする（端末の時計が遅れていても、直した内容が負けないように）
export const after = (...prev) => { const t = now(), m = prev.filter(Boolean).sort().pop(); return m && m >= t ? new Date(Date.parse(m) + 1).toISOString() : t; };

const str = v => typeof v === 'string' ? v.trim() : '';
const num = v => typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(v) : null;
const one = (v, list, def = '') => list.includes(v) ? v : def;
const base = x => {
  if (!x || typeof x !== 'object' || typeof x.id !== 'string' || !x.id) throw Error('IDがない');
  return {id: x.id, created: isDate(x.created) ? x.created : '', updated: isDate(x.updated) ? x.updated : ''};
};

// 本：項目は Notion の蔵書台帳と同じ。書名は空でもよいが、その場合は ISBN が要る（電波のない所で先に読み取るため）
export function normalizeBook(x) {
  const b = base(x);
  for (const k of ['title', 'author', 'publisher', 'edition', 'note']) b[k] = str(x[k]);
  b.isbn = toISBN13(str(x.isbn)) || '';
  if (!b.title && !b.isbn) throw Error('書名もISBNもない');
  for (const k of ['year', 'price', 'paid']) b[k] = num(x[k]);
  b.fields = Array.isArray(x.fields) ? FIELDS.filter(f => x.fields.includes(f)) : [];
  b.format = one(x.format, FORMATS, '紙');
  b.own = one(x.own, [...OWNS, WANT], '所持');
  b.read = one(x.read, READS);
  b.bought = /^\d{4}-\d{2}-\d{2}$/.test(x.bought) ? x.bought : '';
  return b;
}

// 関連：a から b への線。向きのない種類は ID の小さい方を a にそろえ、同じ関連が2本できないようにする
export const linkId = (type, a, b) => type + '|' + a + '|' + b;
export function makeLink(type, a, b, note = '') {
  if (!TYPES[type].dir && a > b) [a, b] = [b, a];
  return {id: linkId(type, a, b), type, a, b, note};
}
function normalizeLink(x) {
  const l = base(x);
  if (!Object.hasOwn(TYPES, x.type) || !str(x.a) || !str(x.b) || x.a === x.b) throw Error('関連の形が不正');
  return {...l, type: x.type, a: x.a, b: x.b, note: str(x.note)};
}
export const NORMALIZE = {books: normalizeBook, links: normalizeLink};

// Google Books の APIキーは設定に入れず、別の meta（apiKey）に置く。どちらもバックアップに入らない
export function normalizeSettings(x) {
  const c = {...DEFAULTS};
  for (const k of Object.keys(c)) if (typeof x?.[k] === 'boolean') c[k] = x[k];
  return c;
}

// 古い schema のバックアップを現在の形へ変換する
export function migrate(data) {
  if (data.schema === SCHEMA) return data;
  if (data.schema === 1) return {...data, schema: SCHEMA};   // 2：所蔵状況に「未所持」を足しただけ
  throw Error('対応していない形式版です（schema ' + data.schema + '）');
}
