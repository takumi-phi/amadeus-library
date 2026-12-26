// CSV。列は Notion の「蔵書台帳」と同じ名前・同じ順。Notion から書き出した CSV もそのまま読める（純粋関数）
import {toISBN13} from './isbn.js';
import {FIELDS, FORMATS, OWNS, READS} from './config.js';

export const COLS = [['書名', 'title'], ['著者', 'author'], ['出版社', 'publisher'], ['出版年', 'year'], ['版', 'edition'], ['ISBN', 'isbn'], ['分野', 'fields'], ['形式', 'format'],
  ['所蔵状況', 'own'], ['読書状況', 'read'], ['定価', 'price'], ['購入価格', 'paid'], ['購入日', 'bought'], ['備考', 'note']];
const NUM = ['year', 'price', 'paid'];

export function parseCSV(text) {
  const rows = [[]]; let cell = '', q = false;
  const s = text.replace(/^\uFEFF/, '');
  const push = () => { rows[rows.length - 1].push(cell); cell = ''; };
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c !== '"') cell += c; else if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; }
    else if (c === '"' && !cell) q = true;
    else if (c === ',') push();
    else if (c === '\n' || c === '\r') { if (c === '\r' && s[i + 1] === '\n') i++; push(); rows.push([]); }
    else cell += c;
  }
  push();
  return rows.filter(r => r.some(x => x.trim()));
}

// Notion の日付は表示の設定で形が変わる。2026-09-26・2026/9/26・2026年9月26日・September 26, 2026 を読む
export function toDate(v) {
  const p = (y, m, d) => y + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0');
  const m = v.match(/(\d{4})[-\/年.](\d{1,2})[-\/月.](\d{1,2})/);
  if (m) return p(m[1], m[2], m[3]);
  const e = v.match(/([A-Z][a-z]{2})[a-z]*\.? (\d{1,2}), (\d{4})/), i = e ? 'JanFebMarAprMayJunJulAugSepOctNovDec'.indexOf(e[1]) : -1;
  return i >= 0 ? p(e[3], i / 3 + 1, e[2]) : '';
}

const quote = v => /[",\r\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
export function toCSV(books) {
  return [COLS.map(c => c[0]), ...books.map(b => COLS.map(([, k]) => k === 'fields' ? b.fields.join(', ') : b[k] == null ? '' : String(b[k])))].map(r => r.map(quote).join(',')).join('\r\n') + '\r\n';
}

const same = b => (b.title + '|' + b.author).normalize('NFKC').replace(/\s/g, '');
// 取り込みの計画。手元にある本（ISBN が同じ、ISBN がなければ書名と著者が同じ）は変えずに飛ばす
export function planCSV(text, books) {
  const [head, ...rows] = parseCSV(text);
  const at = Object.fromEntries(COLS.map(([name, k]) => [k, (head || []).findIndex(h => h.trim() === name)]));
  if (at.title < 0) throw Error('「書名」の列がありません');
  const isbns = new Set(books.map(b => b.isbn).filter(Boolean)), names = new Set(books.map(same)), add = [];
  let skip = 0, bad = 0;
  for (const r of rows) {
    const b = {};
    for (const [, k] of COLS) {
      const v = (r[at[k]] ?? '').trim();
      b[k] = k === 'fields' ? FIELDS.filter(f => v.split(/,\s*/).includes(f)) : k === 'isbn' ? toISBN13(v) || '' : k === 'bought' ? toDate(v)
        : NUM.includes(k) ? (v && Number.isFinite(+v.replace(/[,¥￥円]/g, '')) ? +v.replace(/[,¥￥円]/g, '') : null) : v;
    }
    if (!FORMATS.includes(b.format)) b.format = '紙';
    if (!OWNS.includes(b.own)) b.own = '所持';
    if (!READS.includes(b.read)) b.read = '';
    if (!b.title && !b.isbn) { bad++; continue; }
    if (b.isbn ? isbns.has(b.isbn) : names.has(same(b))) { skip++; continue; }
    if (b.isbn) isbns.add(b.isbn);
    names.add(same(b)); add.push(b);
  }
  return {add, skip, bad};
}
