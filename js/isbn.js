// ISBN と、日本の本の裏にある2段目のバーコード（192…）を読む純粋関数
const half = s => String(s ?? '').replace(/[０-９Ｘｘ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0));

// EAN-13 の検査数字
export const ean13ok = s => /^\d{13}$/.test(s) && [...s].reduce((a, c, i) => a + c * (i % 2 ? 3 : 1), 0) % 10 === 0;
const check13 = s12 => String((10 - [...s12].reduce((a, c, i) => a + c * (i % 2 ? 3 : 1), 0) % 10) % 10);
export const isISBN = s => ean13ok(s) && /^97[89]/.test(s);

// ISBN-10・13、ハイフン・全角・「ISBN」付きを13桁にそろえる。正しくなければ null
export function toISBN13(v) {
  const s = half(v).toUpperCase().replace(/^\s*ISBN(-?1[03])?[:：\s]*/, '').replace(/[\s\-‐‑–—−ー－]/g, '');
  if (/^\d{13}$/.test(s)) return isISBN(s) ? s : null;
  if (!/^\d{9}[\dX]$/.test(s)) return null;
  const sum = [...s].reduce((a, c, i) => a + (c === 'X' ? 10 : +c) * (10 - i), 0);
  if (sum % 11) return null;
  const s12 = '978' + s.slice(0, 9);
  return s12 + check13(s12);
}

// 2段目：192 ＋ Cコード4桁 ＋ 本体価格5桁 ＋ 検査数字。価格 00000 は「書いていない」
export function parseSub(s) {
  if (!ean13ok(s) || !s.startsWith('192')) return null;
  return {ccode: s.slice(3, 7), base: +s.slice(7, 12) || null};
}

// Cコードの下2桁（内容）から台帳の分野を当てる。当てはまらなければ付けない
export function fieldOf(ccode) {
  if (!/^\d{4}$/.test(ccode || '')) return [];
  const n = +ccode.slice(2);
  if (n === 10 || n === 12) return ['哲学'];
  if (n >= 41 && n <= 43) return [['数学', '物理', '化学'][n - 41]];
  if (n >= 80 && n <= 89) return ['語学'];
  if (n >= 90 && n <= 98) return ['文学'];
  return [];
}
