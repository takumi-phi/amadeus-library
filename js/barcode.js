// EAN-13（本の裏のバーコード）を画像から読む。iPhone の Safari には BarcodeDetector がないため自前で持つ。
// DOM に依存しない純粋関数。gray は輝度（0〜255）の配列、幅 w・高さ h。
//
// 仕組み：画像を横切る線を何本も引き、明暗の境目を小数点以下まで求め、白黒の幅の並びを数字の型と比べる。
// にじみで黒が太る（細る）分は、必ず1単位幅のはずのガード（両端と中央）から見積もって差し引く。
import {ean13ok} from './isbn.js';

const L = [[3,2,1,1],[2,2,2,1],[2,1,2,2],[1,4,1,1],[1,1,3,2],[1,2,3,1],[1,1,1,4],[1,3,1,2],[1,2,1,3],[3,1,1,2]];
const G = L.map(p => [...p].reverse());
const PARITY = ['LLLLLL','LLGLGG','LLGGLG','LLGGGL','LGLLGG','LGGLLG','LGGGLL','LGLGLG','LGLGGL','LGGLGL'];
const RUNS = 59;            // 3 + 6×4 + 5 + 6×4 + 3
const DARK = [0, 2, 28, 30, 56, 58], LIGHT = [1, 27, 29, 31, 57];
const MAX_ERR = 1.6;        // 1桁（7単位）あたりの幅のずれの許容

// 周りの平均より暗ければ黒。境目の位置は直線で補間する。返り値：境目の位置と、最初の区間が黒か
function edges(v, win) {
  const n = v.length, sum = new Float64Array(n + 1), pos = [];
  for (let i = 0; i < n; i++) sum[i + 1] = sum[i] + v[i];
  const diff = i => { const a = Math.max(0, i - win), b = Math.min(n, i + win + 1); return v[i] - (sum[b] - sum[a]) / (b - a) + 2; };
  let prev = diff(0); const first = prev < 0;
  for (let i = 1; i < n; i++) {
    const d = diff(i);
    if (d < 0 !== prev < 0) pos.push(i - 1 + prev / (prev - d));
    prev = d;
  }
  return {pos, first};
}

// ぼけた画像用：山と谷を交互に拾い（全体の明暗差の swing 倍より小さい揺れは無視）、その間で傾きの最も急な所を境目にする
function slopes(v, swing) {
  let lo = Infinity, hi = -Infinity; for (const x of v) { if (x < lo) lo = x; if (x > hi) hi = x; }
  const T = (hi - lo) * swing, ext = [], pos = [];
  if (T < 4) return {pos, first: false};
  let dir = 0, a = 0, b = 0;                 // a：これまでの最小の位置、b：最大の位置
  for (let i = 1; i < v.length; i++) {
    if (v[i] < v[a]) a = i; if (v[i] > v[b]) b = i;
    if (dir >= 0 && v[b] - v[i] > T) { ext.push(b); dir = -1; a = i; }
    else if (dir <= 0 && v[i] - v[a] > T) { ext.push(a); dir = 1; b = i; }
  }
  ext.push(dir > 0 ? b : a);
  for (let k = 1; k < ext.length; k++) {
    const g = i => Math.abs(v[i + 1] - v[i]);
    let at = ext[k - 1]; for (let i = at; i < ext[k]; i++) if (g(i) > g(at)) at = i;
    const l = at > 0 ? g(at - 1) : 0, r = at + 2 < v.length ? g(at + 1) : 0, c = g(at), q = l - 2 * c + r;
    pos.push(at + .5 + (q < 0 ? Math.max(-.5, Math.min(.5, .5 * (l - r) / q)) : 0));
  }
  return {pos, first: ext.length > 1 && v[ext[0]] < v[ext[1]]};
}

function digit(w, at, set) {
  const sum = w[at] + w[at + 1] + w[at + 2] + w[at + 3];
  let best = null, err = MAX_ERR;
  for (const [name, pats] of set) for (let d = 0; d < 10; d++) {
    let e = 0; for (let k = 0; k < 4; k++) e += Math.abs(w[at + k] * 7 / sum - pats[d][k]);
    if (e < err) { err = e; best = [name, d]; }
  }
  return best;
}
const LEFT = [['L', L], ['G', G]], RIGHT = [['R', L]];

// 幅の並び raw（先頭が黒）59個を13桁として読む
function read(raw) {
  const total = raw.reduce((a, b) => a + b, 0), m = total / 95;
  if (raw[0] > 2.4 * m || raw[1] > 2.4 * m || raw[2] > 2.4 * m || raw[56] > 2.4 * m || raw[57] > 2.4 * m || raw[58] > 2.4 * m) return null;
  const mean = list => list.reduce((a, i) => a + raw[i], 0) / list.length;
  const fat = (mean(DARK) - mean(LIGHT)) / 2;
  if (Math.abs(fat) > .8 * m) return null;
  const w = raw.map((x, i) => x + (i % 2 ? fat : -fat));
  let par = '', out = '';
  for (let k = 0; k < 6; k++) { const d = digit(w, 3 + 4 * k, LEFT); if (!d) return null; par += d[0]; out += d[1]; }
  const head = PARITY.indexOf(par);
  if (head < 0) return null;
  for (let k = 0; k < 6; k++) { const d = digit(w, 32 + 4 * k, RIGHT); if (!d) return null; out += d[1]; }
  const code = head + out;
  return ean13ok(code) ? code : null;
}

function scanLine({pos, first}, hit) {
  const w = [];
  for (let i = 1; i < pos.length; i++) w.push(pos[i] - pos[i - 1]);
  // pos[0] の直後の区間は、最初の区間の反対の色
  for (let i = first ? 1 : 0; i + RUNS <= w.length; i += 2) {
    const s = w.slice(i, i + RUNS);
    // 逆さまの本は並びを反転して読む
    const code = read(s) || read(s.reverse());
    if (code) { hit(code); i += RUNS - 1; }
  }
}

// 読めた番号を、読めた線の本数の多い順に返す。1本だけの一致は採らない
export function decode(gray, w, h) {
  const votes = new Map(), hit = c => votes.set(c, (votes.get(c) || 0) + 1);
  const sweep = (len, across, at) => {
    const step = Math.max(2, Math.floor(across / 60)), v = new Float32Array(len);
    for (let y = 1, n = 0; y < across - 1; y += step, n++) {
      for (let i = 0; i < len; i++) v[i] = (at(i, y - 1) + at(i, y) + at(i, y + 1)) / 3;
      scanLine(n % 4 > 1 ? slopes(v, n % 4 > 2 ? .12 : .25) : edges(v, Math.max(8, Math.round(len / (n % 4 ? 16 : 40)))), hit);
    }
  };
  sweep(w, h, (i, y) => gray[y * w + i]);
  sweep(h, w, (i, x) => gray[i * w + x]);       // 縦向きの本
  return [...votes].filter(e => e[1] > 1).sort((a, b) => b[1] - a[1]).map(e => e[0]);
}

export function toGray(img) {
  const d = img.data, g = new Uint8Array(img.width * img.height);
  for (let i = 0, j = 0; i < g.length; i++, j += 4) g[i] = (d[j] * 77 + d[j + 1] * 150 + d[j + 2] * 29) >> 8;
  return g;
}
