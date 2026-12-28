// 本どうしの関連。種類・候補・図の配置（どれも純粋関数）
// dir が true なら a → b の向きがある。out は a の画面、in は b の画面での見出し
export const TYPES = {
  quote:   {dir: true,  name: '引用', out: '引用している本', in: 'この本を引用している本'},
  critique:{dir: true,  name: '批判・応答', out: '批判・応答している相手', in: 'この本への批判・応答'},
  guide:   {dir: true,  name: '解説', out: '解説している原典', in: 'この本の解説書'},
  next:    {dir: true,  name: '続き', out: '次の巻', in: '前の巻'},
  edition: {dir: false, name: '別の版・翻訳', out: '別の版・翻訳'},
  pair:    {dir: false, name: '併せて読む', out: '併せて読む'},
  topic:   {dir: false, name: '同じ主題', out: '同じ主題'},
};
// 画面の選択肢。向きのある種類は両側から選べる。値は「種類:向き」
export const CHOICES = Object.entries(TYPES).flatMap(([k, t]) => t.dir ? [[k + ':out', t.out], [k + ':in', t.in]] : [[k + ':out', t.out]]);

// ある本から見た関連を見出しごとにまとめる。相手の本がない関連は出さない
export function groupsOf(id, links, byId) {
  const g = new Map();
  for (const l of links) {
    if (l.a !== id && l.b !== id) continue;
    const other = byId.get(l.a === id ? l.b : l.a);
    if (!other) continue;
    const t = TYPES[l.type], label = l.b === id && t.dir ? t.in : t.out;
    if (!g.has(label)) g.set(label, []);
    g.get(label).push({link: l, book: other});
  }
  return CHOICES.map(c => c[1]).filter(x => g.has(x)).map(x => [x, g.get(x)]);
}

const squash = s => s.normalize('NFKC').toLowerCase().replace(/[\s・･.,，、。]/g, '');
// 「J. Brown / N. White」「山本一郎 著」などを人ごとに分ける
// 欧文は頭文字と姓だけで比べる（S. Green と Samuel G Green を同じ人とみなす）
const key = s => { const w = s.trim().split(/[\s.]+/).filter(Boolean); return w.length > 1 && /^[ -\u024F]+$/.test(s) ? squash(w[0][0] + w[w.length - 1]) : squash(s); };
export const people = s => [...new Set(s.normalize('NFKC').split(/[\/;、,]|\s(?:and|&)\s/).map(x => key(x.replace(/[（(\[].*?[)）\]]/g, '').replace(/\s*(共?著|共?編|共?訳|監訳|監修|編著|訳注|編訳)者?$/, ''))).filter(x => x.length > 1))];
// 巻と版を外した書名。同じなら同じ本の別の巻とみなす
const VOL = /(?:第\s*)?([0-9]+|[上中下])\s*巻?$/;
export function series(title) {
  let s = title.normalize('NFKC').replace(/[（(\[〔【](.*?)[)）\]〕】]/g, ' $1 ').replace(/(?:原著)?(?:第\s*[0-9]+\s*版|新版|改訂版|増補版|新装版)/g, ' ').trim();
  const m = s.match(VOL);
  if (!m || !s.slice(0, m.index).trim()) return {key: squash(s), vol: null};
  return {key: squash(s.slice(0, m.index)), vol: {上: 1, 中: 2, 下: 3}[m[1]] ?? +m[1]};
}

// 関連の候補：まだつながっていない本を、理由つきで。確定は人がする
export function suggest(book, books, links, max = 5) {
  const linked = new Set(links.filter(l => l.a === book.id || l.b === book.id).flatMap(l => [l.a, l.b]));
  const me = people(book.author), s = series(book.title), out = [];
  for (const b of books) {
    if (b.id === book.id || linked.has(b.id)) continue;
    const t = series(b.title);
    if (s.key && s.key === t.key) {
      const dir = s.vol && t.vol && s.vol !== t.vol ? (s.vol < t.vol ? 'next:out' : 'next:in') : 'edition:out';
      out.push({book: b, score: 3, why: dir === 'edition:out' ? '同じ書名' : '同じ書名の別の巻', choice: dir});
      continue;
    }
    const same = people(b.author).filter(x => me.includes(x)).length;
    if (same) out.push({book: b, score: 1 + same / 10, why: '同じ著者', choice: 'topic:out'});
  }
  return out.sort((a, b) => b.score - a.score || a.book.title.localeCompare(b.book.title, 'ja')).slice(0, max);
}

// 関連図の配置。同じ入力なら必ず同じ図になる。返り値：{width, height, at: Map(id → {x, y})}
export function layout(ids, edges, width) {
  const n = ids.length, W = Math.max(width, 260), H = Math.max(300, Math.min(460, 170 + n * 50), n * 150 * 104 / W * 2.4);
  const bw = Math.min(150, W / 2 - 4), bh = 88;                // 1冊の名札が占める広さ
  const P = ids.map((id, i) => { const t = i * 2.399963, r = Math.sqrt((i + .5) / n); return {x: W / 2 + r * W * .4 * Math.cos(t), y: H / 2 + r * H * .4 * Math.sin(t)}; });
  const ix = new Map(ids.map((id, i) => [id, i])), E = edges.map(([a, b]) => [ix.get(a), ix.get(b)]);
  const k = Math.sqrt(W * H / Math.max(n, 1)) * .7, ROUNDS = n > 200 ? 80 : 300;
  const clamp = p => { p.x = Math.min(W - bw / 2, Math.max(bw / 2, p.x)); p.y = Math.min(H - bh + 24, Math.max(24, p.y)); };
  for (let r = 0; r < ROUNDS; r++) {
    const heat = k * .5 * (1 - r / ROUNDS), F = P.map(() => [0, 0]);
    for (let i = 0; i < n; i++) for (let j = 0; j < i; j++) {
      const dx = P[i].x - P[j].x || .01, dy = P[i].y - P[j].y || .01, d2 = dx * dx + dy * dy, f = k * k / d2;
      F[i][0] += dx * f; F[i][1] += dy * f; F[j][0] -= dx * f; F[j][1] -= dy * f;
    }
    for (const [a, b] of E) {
      const dx = P[a].x - P[b].x, dy = P[a].y - P[b].y, f = Math.hypot(dx, dy) / k;
      F[a][0] -= dx * f; F[a][1] -= dy * f; F[b][0] += dx * f; F[b][1] += dy * f;
    }
    P.forEach((p, i) => { F[i][0] += (W / 2 - p.x) * .9; F[i][1] += (H / 2 - p.y) * .9; });   // つながりのない群れどうしが端まで離れないように
    P.forEach((p, i) => { const l = Math.hypot(...F[i]) || 1, s = Math.min(l, heat) / l; p.x += F[i][0] * s; p.y += F[i][1] * s; clamp(p); });
  }
  // 名札の重なりをほどく
  for (let r = 0, moved = true; moved && r < 900; r++) {
    moved = false;
    for (let i = 0; i < n; i++) for (let j = 0; j < i; j++) {
      const a = P[i], b = P[j], ox = bw - Math.abs(a.x - b.x), oy = bh - Math.abs(a.y - b.y);
      if (ox <= .5 || oy <= .5) continue;
      moved = true;
      if (ox < oy && r < 300) {   /* 端につかえてほどけないときは、縦だけに逃がす */ const s = (a.x < b.x ? -1 : 1) * ox / 2; a.x += s; b.x -= s; } else { const s = (a.y < b.y ? -1 : 1) * oy / 2; a.y += s; b.y -= s; }
      clamp(a); clamp(b);
    }
  }
  return {width: W, height: H, at: new Map(ids.map((id, i) => [id, P[i]]))};
}

// ---- AWS のカードとの照合（カードには書名しかない） ----
const letters = s => s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
const head = s => s.normalize('NFKC').split(/\s*(?:[:|―—]|--|\s-\s)\s*/)[0];
// 書名が同じ本か。片方が副題や巻を省いていてもよいが、両方に巻があれば同じ巻だけ
export function matches(card, title) {
  if (!card || !title) return false;
  if (letters(card) === letters(title)) return true;
  const a = series(card), b = series(title);
  if (a.vol != null && b.vol != null && a.vol !== b.vol) return false;
  const bare = s => { const v = series(s); return v.vol == null ? s : s.normalize('NFKC').replace(/[\s.]*[（(\[]?(?:第?\s*\d+\s*巻?|[上中下]\s*巻?)[)）\]]?\s*$/, ''); };
  const x = bare(card), y = bare(title), hx = letters(head(x)), hy = letters(head(y));
  if (!hx || !hy) return false;
  // 副題まで両方にあって違うなら別の本
  return letters(x) === letters(y) || (letters(x) === hx && hx === hy) || (letters(y) === hy && hx === hy);
}
