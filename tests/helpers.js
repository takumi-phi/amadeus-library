// 試験の共通部品：静的サーバーと Chromium の起動
// 手元に Playwright の Chromium がなければ CHROME_PATH=/usr/bin/google-chrome のように指定できる
const http = require('http'), fs = require('fs'), path = require('path');
const {chromium} = require('playwright');
const ROOT = path.join(__dirname, '..');
const TYPES = {'.webmanifest': 'application/manifest+json', '.png': 'image/png', '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8'};

// api：/api/ への要求に答える関数（試験用のダミー。なければ 404 ＝ GitHub Pages と同じ）
async function serve({api} = {}) {
  const server = http.createServer((q, r) => {
    const u = decodeURIComponent(new URL(q.url, 'http://x').pathname);
    if (u.startsWith('/api/')) { if (api) return api(q, r); r.statusCode = 404; return r.end(); }
    const f = path.join(ROOT, u === '/' ? 'index.html' : u);
    if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.statusCode = 404; return r.end(); }
    r.setHeader('content-type', TYPES[path.extname(f)] || 'application/octet-stream');
    r.end(fs.readFileSync(f));
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  return {server, url: 'http://127.0.0.1:' + server.address().port + '/'};
}
const launch = () => chromium.launch(process.env.CHROME_PATH ? {executablePath: process.env.CHROME_PATH} : {});

let fail = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fail++; };
const finish = () => process.exit(fail ? 1 : 0);
// ページの例外・CSP違反・外部への通信を集める
function watch(p, origin, errs, dialogs = [], allow = []) {
  p.on('pageerror', e => errs.push('pageerror: ' + e.message));
  // /api/cards が 404（APIのない配信先）や通信断のときにブラウザが出す読み込み失敗は、アプリの誤りではないので数えない
  let api404 = false;
  p.on('response', r => { if (r.url().includes('/api/') && r.status() === 404) api404 = true; });
  p.on('console', m => { if (m.type() !== 'error') return; const t = m.text(); if ((api404 && /status of 404/.test(t)) || /ERR_INTERNET_DISCONNECTED/.test(t)) return; errs.push('console: ' + t); });
  p.on('request', q => { if (!q.url().startsWith(origin) && !allow.some(a => q.url().startsWith(a)) && !q.url().startsWith('blob:') && !q.url().startsWith('data:')) errs.push('external: ' + q.url()); });
  p.on('dialog', d => { dialogs.push(d.message()); d.accept(); });
}
// 外のサービスの代わり。試験では本物に通信しない。books：openBD、lib：Open Library の書誌、docs：検索結果、seen：送った URL
const CORS = {'access-control-allow-origin': '*'}, PIX = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPj/HwAEAQH/7yMK/gAAAABJRU5ErkJggg==', 'base64');
const API = ['https://api.openbd.jp/', 'https://openlibrary.org/', 'https://covers.openlibrary.org/', 'https://cover.openbd.jp/', 'https://www.googleapis.com/'];
const outside = async (ctx, {books = {}, lib = {}, docs = () => [], google = null, seen = []} = {}) => {
  const on = (host, fn) => ctx.route(host + '**', r => { const u = new URL(r.request().url()); seen.push(u.href); return fn(r, u); });
  await on(API[0], (r, u) => r.fulfill({headers: CORS, json: u.searchParams.get('isbn').split(',').map(i => books[i] ? {summary: {isbn: i, ...books[i]}} : null)}));
  await on(API[1], (r, u) => r.fulfill({headers: CORS, json: u.pathname === '/search.json' ? {docs: docs(u.searchParams)} : Object.fromEntries(u.searchParams.get('bibkeys').split(',').filter(k => lib[k.slice(5)]).map(k => [k, lib[k.slice(5)]]))}));
  await on(API[4], (r, u) => google ? r.fulfill({headers: CORS, json: google(u.searchParams)}) : r.fulfill({status: 429, headers: CORS, json: {}}));
  for (const h of API.slice(2, 4)) await on(h, r => r.fulfill({headers: CORS, contentType: 'image/png', body: PIX}));
};
// 起動演出を飛ばす（演出そのものは smoke.js で試す）
const noSplash = ctx => ctx.addInitScript(() => { try { sessionStorage.setItem('amadeus-library.splashShown', '1'); } catch {} });
// 起動演出なしの新しい環境でページを開く
const freshPage = async (b, opts = {}) => { const c = await b.newContext(opts); await noSplash(c); return c.newPage(); };
module.exports = {serve, launch, ok, finish, watch, noSplash, freshPage, outside, API};
