// ISBN から書誌と書影を引く。送るのは ISBN だけ。
// openBD（和書）→ 足りなければ Open Library（洋書と書影）→ それでもなければ Google Books（APIキーがあるときだけ）
import {fieldOf} from './isbn.js';
import {TAX} from './config.js';

const OPENBD = 'https://api.openbd.jp/v1/get', OPENLIB = 'https://openlibrary.org/api/books';
export const GOOGLE = 'https://www.googleapis.com/books/v1/volumes';
export const withTax = base => base ? Math.floor(base * TAX + 1e-6) : null;
const yearOf = s => +(String(s ?? '').match(/\d{4}/)?.[0]) || null;
export async function json(url) {
  const r = await fetch(url, {credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(15000)});
  if (!r.ok) throw Error('HTTP ' + r.status);
  return r.json();
}

// openBD の名前は「山本, 一郎, 1958-」「Green, Samuel G」「山田太郎」など。読む順に直し、生没年を外す
export function personName(v) {
  const p = String(v || '').split(/[,，]\s*/).map(x => x.trim()).filter(x => x && !/^(?:ca\. ?)?\d{3,4}\??(?:-(?:\d{3,4})?)?$/.test(x));
  if (p.length < 2) return /^[一-龠々ぁ-んァ-ヶー\s]+$/.test(p[0] || '') && /[一-龠]/.test(p[0]) ? p[0].replace(/\s+/g, '') : p[0] || '';   // 「山本 一郎」は詰める
  if (/^[ -\u024F]+$/.test(p[0])) return p.slice(1).join(' ') + ' ' + p[0];
  return /^[ァ-ヶー・＝=.\s]+$/.test(p[0]) ? p.slice(1).join('') + '・' + p[0] : p.join('');
}
const ROLE = {B06: ' 訳', B01: ' 編', B20: ' 監修', B10: ' 編訳'};
const authorsOf = x => {
  const list = x.onix?.DescriptiveDetail?.Contributor;
  const names = (Array.isArray(list) ? list : []).map(c => { const n = personName(c.PersonName?.content || c.CorporateName?.content), r = [c.ContributorRole].flat(); return n && n + (r.includes('A01') ? '' : ROLE[r.find(k => ROLE[k])] || ''); }).filter(Boolean);
  // 書誌の一覧がないときだけ「著者／著 訳者／訳」の形の要約を使う
  return names.length ? [...new Set(names)] : String(x.summary.author || '').split(/\s+(?=\S+[／\/])/).map(p => p.replace(/[／\/]\s*(?:著|文|作)?$/, '').replace(/[／\/](?=\S{1,4}$)/, ' ').trim()).filter(Boolean);
};
// 価格は「6500」（税抜）か「2884 (税込)」
const priceOf = v => { const n = +(String(v ?? '').replace(/,/g, '').match(/\d+/)?.[0]) || 0; return /税込/.test(v) ? n || null : withTax(n); };

// 「巻」の欄には、新書・文庫の整理番号も入ってくる（1536、34-231-1、な31-3、あ220-2、青231-1）。書名には本当の巻だけを付ける
export const serial = v => /^(?:\d{3,}(?:-\d+)*|\d+(?:-\d+){2,}|(?!第)[ぁ-んァ-ヶ一-龠A-Za-z]{1,3}-?\d+(?:-\d+)+|[ぁ-んァ-ヶ]-?\d+)$/.test(v.normalize('NFKC').replace(/[‐‑–—―−ー]/g, '-').replace(/\s/g, ''));
// 叢書の何冊目かを表す番号か（「ジャン・ニコ講義セレクション」の 3 など）。叢書の欄にある番号と同じなら、その本の巻ではない
const inSeries = (x, v) => [x.onix?.DescriptiveDetail?.Collection ?? []].flat().flatMap(c => [c?.TitleDetail?.TitleElement ?? []].flat())
  .some(t => String(t.PartNumber || '').trim() === v && t.TitleText?.content && t.TitleText.content.trim() !== x.summary.title.trim());
export function fromOpenBD(x) {
  const s = x?.summary;
  if (!s?.title) return null;
  const price = [x.onix?.ProductSupply?.SupplyDetail?.Price ?? []].flat().map(p => priceOf(p.PriceAmount)).find(Boolean) || null;
  const c = [x.onix?.DescriptiveDetail?.Subject ?? []].flat().find(t => t.SubjectSchemeIdentifier === '78')?.SubjectCode;
  const v = String(s.volume || '').trim(), no = serial(v), vol = no || inSeries(x, v) ? '' : v, name = s.title.trim(), bare = no && name.endsWith(' ' + v) ? name.slice(0, -v.length).trim() : name;
  return {
    title: bare.replace(/\s+[０-９]{3,}$/, '').replace(/\.\s*(?=(?:[上中下]|\d{1,2})$)/, ' ') + (vol && !s.title.includes(vol) ? ' ' + vol : ''),
    author: authorsOf(x).join(' / '), publisher: String(s.publisher || '').trim(), year: yearOf(s.pubdate), price, fields: fieldOf(c),
  };
}
const japanese = s => /[ぁ-んァ-ヶ一-龠]/.test(s);
// 書影は決まった配信元のものだけを使う（CSP の img-src と同じ）
export function coverURL(u) {
  const s = String(u || '').replace(/^http:/, 'https:');
  return /^https:\/\/(cover\.openbd\.jp|covers\.openlibrary\.org|books\.google\.com)\//.test(s) ? s : '';
}
// Open Library は和書をローマ字で持つことが多い。日本の本（9784）は、日本語で書かれた項目だけを使う
export function fromOpenLibrary(isbn, x) {
  if (!x?.title) return null;
  const use = s => !isbn.startsWith('9784') || japanese(s) ? s : '';
  return {title: use(x.title + (x.subtitle ? ': ' + x.subtitle : '')), author: (x.authors || []).map(a => use(a.name)).filter(Boolean).join(' / '), publisher: use(x.publishers?.[0]?.name || ''), year: yearOf(x.publish_date)};
}
export function fromGoogle(x) {
  const v = x?.items?.[0]?.volumeInfo;
  if (!v?.title) return null;
  return {title: v.title + (v.subtitle ? '｜' + v.subtitle : ''), author: (v.authors || []).join(' / '), publisher: v.publisher || '', year: yearOf(v.publishedDate)};
}

// 空いている項目だけを埋める。手で直した内容は上書きしない
export function fill(book, patch) {
  const out = {...book};
  for (const [k, v] of Object.entries(patch || {})) if (Array.isArray(v) ? v.length && !out[k]?.length : v && !out[k]) out[k] = v;
  return out;
}

// 空欄が残っていて、調べ直す価値のある本か。定価などだけが空の本は、わざと空けてあるかもしれないので触らない
export const lacking = b => !!b.isbn && (!b.title || !b.author || !b.publisher || !b.year);

const chunks = (list, n) => Array.from({length: Math.ceil(list.length / n)}, (_, i) => list.slice(i * n, i * n + n));
// まとめて調べる。返り値：Map(ISBN → {book: 書誌か null, cover: 画像のURLか ''})。つながらず確かめきれなかった ISBN は error に入る
export async function collect(isbns, key = '') {
  const got = new Map(isbns.map(i => [i, {book: null, cover: ''}])), error = new Set();
  const add = (i, book, cover) => { const g = got.get(i); if (!g) return; if (book) g.book = g.book ? fill(g.book, book) : book; g.cover ||= coverURL(cover); };
  for (const c of chunks(isbns, 100)) {
    try { for (const x of await json(OPENBD + '?isbn=' + c.join(','))) if (x) add(x.summary?.isbn, fromOpenBD(x), x.summary?.cover); } catch { c.forEach(i => error.add(i)); }
  }
  const rest = isbns.filter(i => { const g = got.get(i); return !g.book || !g.cover; });
  for (const c of chunks(rest, 40)) {
    try { for (const [k, x] of Object.entries(await json(OPENLIB + '?format=json&jscmd=data&bibkeys=' + c.map(i => 'ISBN:' + i).join(',')))) { const i = k.slice(5); add(i, fromOpenLibrary(i, x), x.cover?.medium); } } catch { c.forEach(i => error.add(i)); }
  }
  // Google Books は1冊ずつなので、一度に調べる数を抑える
  if (key) for (const i of rest.filter(i => { const g = got.get(i); return !g.book?.title || !g.cover; }).slice(0, 30)) {
    try { const x = await json(GOOGLE + '?q=isbn:' + i + '&key=' + encodeURIComponent(key)); add(i, fromGoogle(x), x?.items?.[0]?.volumeInfo?.imageLinks?.thumbnail); } catch { error.add(i); }
  }
  return {got, error};
}
// 1冊を調べる。返り値：{found: 書誌か null, cover, error: 見つからず、つながらない所もあったか}
export async function lookup(isbn, key) {
  const {got, error} = await collect([isbn], key), {book, cover} = got.get(isbn);
  return {found: book?.title ? book : null, cover, error: error.has(isbn)};
}
