// カメラと写真からバーコードを読む。映像はこの端末の中だけで処理し、保存も送信もしない
import {decode, toGray} from './barcode.js';
import {isISBN, parseSub} from './isbn.js';

// 1回の読み取り：本の番号と、同じ画面に写っている2段目。2冊写っているときは、2段目をどちらの本か決められないので使わない
export function pick(codes) {
  const isbns = codes.filter(isISBN), subs = codes.filter(c => parseSub(c));
  return {isbns, sub: isbns.length === 1 && subs.length === 1 ? subs[0] : null};
}

const canvas = document.createElement('canvas'), cx = canvas.getContext('2d', {willReadFrequently: true});
function grab(src, sx, sy, sw, sh, max) {
  const k = Math.min(1, max / Math.max(sw, sh)), w = canvas.width = Math.round(sw * k), h = canvas.height = Math.round(sh * k);
  cx.drawImage(src, sx, sy, sw, sh, 0, 0, w, h);
  return decode(toGray(cx.getImageData(0, 0, w, h)), w, h);
}

let stream = null, timer = 0, run = 0;
export function stop(video) {
  run++; clearTimeout(timer);
  stream?.getTracks().forEach(t => t.stop());
  stream = null; video.srcObject = null;
}
// 同じ番号が2回続けて読めたら onRead({isbn, sub}) を呼ぶ。見えている間は繰り返さない。2段目が後から読めたら sub 付きでもう一度
export async function start(video, onRead) {
  stop(video);
  const me = run;
  const s = await navigator.mediaDevices.getUserMedia({audio: false, video: {facingMode: {ideal: 'environment'}, width: {ideal: 1920}, height: {ideal: 1080}}});
  if (me !== run) { s.getTracks().forEach(t => t.stop()); return false; }   // 待つ間に画面を離れた
  stream = s; video.srcObject = s; await video.play();
  const seen = new Map();      // 番号 → {hits, at, told}
  const tick = () => {
    if (me !== run) return;
    if (video.videoWidth && !document.hidden) {
      // 画面に見えている範囲だけを読む（object-fit: cover の切り取りと同じ）
      const vw = video.videoWidth, vh = video.videoHeight, k = Math.max(video.clientWidth / vw, video.clientHeight / vh) || 1;
      const sw = Math.min(vw, video.clientWidth / k), sh = Math.min(vh, video.clientHeight / k);
      const now = Date.now(), {isbns, sub} = pick(grab(video, (vw - sw) / 2, (vh - sh) / 2, sw, sh, 1280));
      for (const [c, x] of seen) if (now - x.at > 1500) seen.delete(c);
      const note = c => { const x = seen.get(c) || {hits: 0}; x.hits++; x.at = now; seen.set(c, x); return x; };
      const y = sub && note(isbns[0] + sub);
      for (const isbn of isbns) {
        const x = note(isbn), pair = y?.hits > 1 ? sub : null;
        if (x.hits > 1 && (!x.told || (pair && x.told !== pair))) { x.told = pair || x.told || 'isbn'; onRead({isbn, sub: pair}); }
      }
    }
    timer = setTimeout(tick, 90);
  };
  tick();
  return true;
}

// 写真1枚を読む。大きさを変えて試す（小さく写っているときは大きいまま、ぼけているときは縮めた方が読める）
export async function readPhoto(file) {
  const img = await createImageBitmap(file);
  try {
    for (const max of [1600, 1000, 2600, 640]) {
      const r = pick(grab(img, 0, 0, img.width, img.height, max));
      if (r.isbns.length) return r;
    }
    return {isbns: [], sub: null};
  } finally { img.close(); }
}

let audio = null;
export function unlock() { try { audio ||= new (self.AudioContext || self.webkitAudioContext)(); audio.resume(); } catch {} }
export function beep(high = true) {
  navigator.vibrate?.(high ? 40 : [30, 60, 30]);
  if (!audio) return;
  const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime;
  o.frequency.value = high ? 1320 : 520; g.gain.setValueAtTime(.12, t); g.gain.exponentialRampToValueAtTime(.001, t + .12);
  o.connect(g).connect(audio.destination); o.start(t); o.stop(t + .13);
}
