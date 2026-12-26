// 手元にない関連書を探す。送るのは著者名と書名だけ。
// APIキーがあれば Google Books（和書に強い）、なければ Open Library（洋書が中心。和書は少ない）
import {json, GOOGLE, coverURL} from './lookup.js';
import {people, series} from './links.js';
import {toISBN13} from './isbn.js';

const ROLE = /[\s／\/]*(?:監訳|編訳|共訳|訳|監修|編)者?$/;
// 訳者・編者を除いた、おもな著者（2人まで）
export const writers = author => { const all = author.split(/\s*[\/;；、]\s*/).filter(Boolean), main = all.filter(x => !ROLE.test(x)); return (main.length ? main : all.map(x => x.replace(ROLE, ''))).map(x => x.replace(/\s*(?:共?著)者?$/, '').trim()).filter(Boolean).slice(0, 2); };
// 巻・版・副題を外した書名。短すぎる名前は無関係な本ばかりになるので使わない
export function work(title) {
  const s = title.normalize('NFKC').split(/\s*(?:[:|―—]|--|\s-\s)\s*/)[0].replace(/[（(\[〔【].*?[)）\]〕】]/g, ' ').replace(/(?:原著)?第\s*[0-9]+\s*版|新版|改訂版|増補版|新装版/g, ' ').replace(/[\s.]*(?:第?\s*[0-9]+\s*巻?|[上中下]\s*巻?)\s*$/, '').trim();
  return s.length >= (/[^\x00-\u024F]/.test(s) ? 4 : 8) ? s : '';
}
const norm = s => s.normalize('NFKC').toLowerCase().replace(/\s/g, '');
const pickISBN = list => { const ok = [...new Set((list || []).map(toISBN13).filter(Boolean))]; return ok.find(i => i.startsWith('9784')) || ok[0] || ''; };
const fromOL = d => ({title: d.title || '', author: (d.author_name || []).slice(0, 3).join(' / '), publisher: '', year: d.first_publish_year || null, isbn: pickISBN(d.isbn), isbns: (d.isbn || []).map(toISBN13).filter(Boolean), cover: d.cover_i ? coverURL('https://covers.openlibrary.org/b/id/' + d.cover_i + '-M.jpg') : ''});
const fromGB = ({volumeInfo: v = {}}) => { const isbns = (v.industryIdentifiers || []).map(x => toISBN13(x.identifier)).filter(Boolean); return {title: (v.title || '') + (v.subtitle ? '｜' + v.subtitle : ''), author: (v.authors || []).join(' / '), publisher: v.publisher || '', year: +(v.publishedDate || '').slice(0, 4) || null, isbn: pickISBN(isbns), isbns, cover: coverURL(v.imageLinks?.thumbnail)}; };

async function search(kind, text, key) {
  if (key) return ((await json(GOOGLE + '?maxResults=30&q=' + encodeURIComponent((kind === 'author' ? 'inauthor' : 'intitle') + ':"' + text + '"') + '&key=' + encodeURIComponent(key))).items || []).map(fromGB);
  return ((await json('https://openlibrary.org/search.json?limit=30&fields=title,author_name,isbn,first_publish_year,cover_i&' + kind + '=' + encodeURIComponent(text))).docs || []).map(fromOL);
}

// 検索は名前の一部が合うだけの本も返す。著者・書名が本当に合うものだけを残し、手元の本と重複を除く
export function sift(kind, text, list, books, seen = new Set(), max = 6) {
  const own = new Set(books.map(b => b.isbn).filter(Boolean)), names = new Set(books.map(b => series(b.title).key).filter(Boolean)), who = people(text), out = [];
  for (const x of list) {
    if (!x.title || !x.isbn || x.isbns.some(i => own.has(i))) continue;
    if (kind === 'author' ? !people(x.author).some(p => who.includes(p)) : !norm(x.title).includes(norm(text))) continue;
    const s = series(x.title).key;
    if (seen.has(s) || (kind === 'author' && names.has(s))) continue;
    seen.add(s); const {isbns, ...rest} = x; out.push(rest);
    if (out.length === max) break;
  }
  return out;
}

// 返り値：[{kind, text, list}]。どれか1つでもつながらなければ例外にする（途中の結果を「これで全部」と覚えないため）
export async function discover(book, books, key) {
  const seen = new Set(), out = [];
  for (const [kind, text] of [...writers(book.author).map(a => ['author', a]), ['title', work(book.title)]]) {
    if (!text) continue;
    const list = sift(kind, text, await search(kind, text, key), books, seen);
    if (list.length) out.push({kind, text, list});
  }
  return out;
}
