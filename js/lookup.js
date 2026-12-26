// ISBN から書誌を引く。送るのは ISBN だけ。openBD を先に、なければ Google Books（APIキーがあるときだけ）
import {fieldOf} from './isbn.js';
import {TAX} from './config.js';

const OPENBD = 'https://api.openbd.jp/v1/get', GOOGLE = 'https://www.googleapis.com/books/v1/volumes';
export const withTax = base => base ? Math.floor(base * TAX + 1e-6) : null;
const yearOf = s => +(String(s ?? '').match(/\d{4}/)?.[0]) || null;
async function json(url) {
  const r = await fetch(url, {credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(10000)});
  if (!r.ok) throw Error('HTTP ' + r.status);
  return r.json();
}

// openBD の名前は「山本, 一郎, 1958-」「Green, Samuel G」「山田太郎」など。読む順に直し、生没年を外す
export function personName(v) {
  const p = String(v || '').split(/[,，]\s*/).map(x => x.trim()).filter(x => x && !/^(?:ca\. ?)?\d{3,4}\??(?:-(?:\d{3,4})?)?$/.test(x));
  if (p.length < 2) return p[0] || '';
  if (/^[ -\u024F]+$/.test(p[0])) return p.slice(1).join(' ') + ' ' + p[0];
  return /^[ァ-ヶー・＝=.\s]+$/.test(p[0]) ? p.slice(1).join('') + '・' + p[0] : p.join('');
}
const ROLE = {B06: ' 訳', B01: ' 編', B20: ' 監修', B10: ' 編訳'};
const authorsOf = x => {
  const list = x.onix?.DescriptiveDetail?.Contributor;
  const names = (Array.isArray(list) ? list : []).map(c => { const n = personName(c.PersonName?.content || c.CorporateName?.content), r = [c.ContributorRole].flat(); return n && n + (r.includes('A01') ? '' : ROLE[r.find(k => ROLE[k])] || ''); }).filter(Boolean);
  // 書誌の一覧がないときだけ「著者／著 訳者／訳」の形の要約を使う
  return names.length ? names : String(x.summary.author || '').split(/\s+(?=\S+[／\/])/).map(p => p.replace(/[／\/]\s*(?:著|文|作)?$/, '').replace(/[／\/](?=\S{1,4}$)/, ' ').trim()).filter(Boolean);
};
// 価格は「6500」（税抜）か「2884 (税込)」
const priceOf = v => { const n = +(String(v ?? '').replace(/,/g, '').match(/\d+/)?.[0]) || 0; return /税込/.test(v) ? n || null : withTax(n); };

export function fromOpenBD(x) {
  const s = x?.summary;
  if (!s?.title) return null;
  const price = [x.onix?.ProductSupply?.SupplyDetail?.Price ?? []].flat().map(p => priceOf(p.PriceAmount)).find(Boolean) || null;
  const c = [x.onix?.DescriptiveDetail?.Subject ?? []].flat().find(t => t.SubjectSchemeIdentifier === '78')?.SubjectCode;
  const vol = String(s.volume || '').trim();
  return {
    title: s.title.trim() + (vol && !s.title.includes(vol) ? ' ' + vol : ''),
    author: authorsOf(x).join(' / '), publisher: String(s.publisher || '').trim(), year: yearOf(s.pubdate), price, fields: fieldOf(c),
  };
}
export function fromGoogle(x) {
  const v = x?.items?.[0]?.volumeInfo;
  if (!v?.title) return null;
  return {title: v.title + (v.subtitle ? '｜' + v.subtitle : ''), author: (v.authors || []).join(' / '), publisher: v.publisher || '', year: yearOf(v.publishedDate)};
}

// 返り値：{found: 書誌か null, error: どこにもつながらなかったか}
export async function lookup(isbn, key = '') {
  let error = false;
  try { const b = fromOpenBD((await json(OPENBD + '?isbn=' + isbn))?.[0]); if (b) return {found: b, error}; } catch { error = true; }
  if (key) {
    try { return {found: fromGoogle(await json(GOOGLE + '?q=isbn:' + isbn + '&key=' + encodeURIComponent(key))), error: false}; } catch { error = true; }
  }
  return {found: null, error};
}

// 空いている項目だけを埋める。手で直した内容は上書きしない
export function fill(book, patch) {
  const out = {...book};
  for (const [k, v] of Object.entries(patch || {})) if (Array.isArray(v) ? v.length && !out[k]?.length : v && !out[k]) out[k] = v;
  return out;
}
