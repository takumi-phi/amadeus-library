// 試験用：EAN-13 の画像を作る。mod=1単位の幅px、rot=傾き、blur=ぼけ(σ)、noise=ざらつき、shade=右端の暗さ
const L = ['0001101','0011001','0010011','0111101','0100011','0110001','0101111','0111011','0110111','0001011'];
const R = L.map(s => s.replace(/./g, c => c === '0' ? '1' : '0')), G = R.map(s => [...s].reverse().join(''));
const P = ['LLLLLL','LLGLGG','LLGGLG','LLGGGL','LGLLGG','LGGLLG','LGGGLL','LGLGLG','LGLGGL','LGGLGL'];
const bits = c => '101' + [...c.slice(1, 7)].map((d, i) => (P[c[0]][i] === 'L' ? L : G)[d]).join('') + '01010' + [...c.slice(7)].map(d => R[d]).join('') + '101';
function draw({codes = [], w = 640, h = 420, mod = 3.3, rot = 0, blur = 0, noise = 0, shade = 0, dark = 25, light = 235, seed = 1} = {}) {
  w = Math.round(w); const t = rot * Math.PI / 180, cos = Math.cos(t), sin = Math.sin(t), B = codes.map(bits), bh = 34 * mod, gap = 12 * mod;
  const top = -(codes.length * bh + (codes.length - 1) * gap) / 2, SS = 3; let a = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let ink = 0;
    for (let k = 0; k < SS * SS; k++) {
      const px = x + (k % SS + .5) / SS - w / 2, py = y + ((k / SS | 0) + .5) / SS - h / 2, u = (px * cos + py * sin) / mod + 47.5, v = -px * sin + py * cos - top, i = Math.floor(v / (bh + gap));
      if (i >= 0 && i < B.length && v - i * (bh + gap) < bh && B[i][Math.floor(u)] === '1') ink++;
    }
    a[y * w + x] = light + (dark - light) * ink / (SS * SS);
  }
  if (blur) for (const [dx, dy] of [[1, 0], [0, 1]]) {
    const r = Math.ceil(blur * 3), K = Array.from({length: 2 * r + 1}, (_, i) => Math.exp(-((i - r) ** 2) / (2 * blur * blur))), s = K.reduce((p, c) => p + c), o = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let v = 0; for (let i = -r; i <= r; i++) v += K[i + r] * a[Math.min(h - 1, Math.max(0, y + i * dy)) * w + Math.min(w - 1, Math.max(0, x + i * dx))]; o[y * w + x] = v / s; }
    a = o;
  }
  let q = seed * 2654435761 >>> 0; const rnd = () => (q = Math.imul(q ^ q >>> 15, 2246822519) + 1013904223 >>> 0) / 2 ** 32;
  const data = Uint8Array.from(a, (v, i) => Math.max(0, Math.min(255, v * (1 - shade * (i % w) / w) + (rnd() + rnd() - 1) * noise)));
  return {data, w, h};
}
module.exports = {draw, bits};
