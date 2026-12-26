// 画面の試験: node tests/smoke.js （要 Playwright + Chromium）。openBD は模擬応答、カメラは作った映像
const fs = require('fs'), os = require('os'), path = require('path'), zlib = require('zlib');
const {chromium} = require('playwright');
const {serve, launch, ok, finish, watch, noSplash, outside, API} = require('./helpers.js'), {draw} = require('./ean.js');
const A = '9784999999019', B = '9784999999026', C = '9784999999033', SUB = '1923043065005';
const REC = {
  [A]: {title: '論理学概論', author: 'R.C.スミス／著 山本一郎／訳', publisher: '架空書房', pubdate: '1995'},
  [B]: {title: '有機化学入門', volume: '上', author: 'J.Brown／著 S.Green／著', publisher: '架空化学社', pubdate: '2015-02'},
  [C]: {title: '有機化学入門', volume: '下', author: 'J.Brown／著 S.Green／著', publisher: '架空化学社', pubdate: '2015-05'},
};
function png({data, w, h}) {      // 写真の取り込み用
  const T = Array.from({length: 256}, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ n >>> 1 : n >>> 1; return n >>> 0; });
  const crc = b => { let c = -1; for (const x of b) c = T[(c ^ x) & 255] ^ c >>> 8; return (c ^ -1) >>> 0; };
  const chunk = (t, d) => { const b = Buffer.concat([Buffer.from(t), d]), o = Buffer.alloc(b.length + 8); o.writeUInt32BE(d.length); b.copy(o, 4); o.writeUInt32BE(crc(b), b.length + 4); return o; };
  const head = Buffer.alloc(13); head.writeUInt32BE(w); head.writeUInt32BE(h, 4); head[8] = 8;
  const raw = Buffer.alloc((w + 1) * h); for (let y = 0; y < h; y++) Buffer.from(data.buffer, y * w, w).copy(raw, y * (w + 1) + 1);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const mock = (ctx, seen) => outside(ctx, {books: REC, seen});
const freshPage = async b => { const c = await b.newContext(); await noSplash(c); await mock(c, []); return c.newPage(); };
(async () => {
  const {server, url} = await serve(), origin = url.replace(/\/$/, ''), b = await launch(), errs = [], seen = [];
  const ctx = await b.newContext({viewport: {width: 1024, height: 768}, acceptDownloads: true, timezoneId: 'Asia/Tokyo'}); await noSplash(ctx); await mock(ctx, seen);
  const p = await ctx.newPage(); watch(p, origin, errs, [], API);
  const at = (h, q = p) => q.waitForFunction(h => document.body.dataset.route === h, h);
  const go = async (h, q = p) => { await q.evaluate(h => { location.hash = h; }, h); await at(h, q); };
  const until = (s, v, q = p) => q.waitForFunction(([s, v]) => document.querySelector(s).textContent.includes(v), [s, v], {timeout: 8000}).then(() => true, () => false);
  const all = (s, q = p) => q.evaluate(async s => (await import('./js/store.js')).getAll(s), s);
  const text = s => p.textContent(s);
  await p.goto(url); await at('');
  ok((await text('#books')).includes('まだ本がない'), '起動するとすぐ書架。空のときは始め方が出る');

  // 登録：番号の入力
  await go('#scan'); await p.fill('#isbnIn', '4-9999-9901-1'); await p.press('#isbnIn', 'Enter');
  ok(await until('#scanMsg', '正しくない'), '誤った ISBN は登録しない');
  await p.fill('#isbnIn', '978-4-9999-9901-9'); await p.press('#isbnIn', 'Enter');
  ok(await until('#got', '山本一郎 訳'), '番号から書誌が入る');
  await p.fill('#isbnIn', A); await p.press('#isbnIn', 'Enter');
  ok(await until('#scanMsg', '登録済み') && (await all('books')).length === 1, '同じ本は二重に登録しない');
  // 登録：写真（2段目から定価と分野）
  await p.setInputFiles('#photo', {name: 'a.png', mimeType: 'image/png', buffer: png(draw({codes: [B, SUB], w: 900, h: 700, mod: 5, rot: 3}))});
  ok(await until('#got', '有機化学入門 上') && await until('#got', '7,150円'), '写真の2段のバーコードから書誌と税込の定価が入る');
  ok((await all('books')).find(x => x.isbn === B).fields.join() === '化学', '分類の番号から分野が入る');
  await p.setInputFiles('#photo', {name: 'b.png', mimeType: 'image/png', buffer: png(draw({noise: 60}))});
  ok(await until('#scanMsg', '読めなかった'), '読めない写真はそう伝える');
  // 書誌なし・通信断でも本は残る
  await p.fill('#isbnIn', '9780306406157'); await p.press('#isbnIn', 'Enter');
  ok(await until('#got', '書誌が見つからない'), '書誌のない本も番号だけで残る');
  await ctx.unroute('https://api.openbd.jp/**'); await ctx.route(/openbd|openlibrary/, r => r.abort('internetdisconnected'));
  await p.fill('#isbnIn', C); await p.press('#isbnIn', 'Enter');
  ok(await until('#got', '通信できるとき'), '通信できないときも登録できる');
  await ctx.unrouteAll(); await mock(ctx, seen);
  await go('#book/isbn-' + C); await p.click('#bLook'); ok(await until('#bTitle', '有機化学入門 下'), 'あとから書誌を埋められる');
  ok(seen.filter(u => !u.includes('/search.json')).every(u => /^https:\/\/api\.openbd\.jp\/v1\/get\?isbn=[\d,]+$|^https:\/\/openlibrary\.org\/api\/books\?format=json&jscmd=data&bibkeys=(ISBN:\d{13},?)+$/.test(u)), '書誌を調べるときに外へ送るのは ISBN だけ');

  // 関連
  ok((await text('#bSug')).includes('同じ書名の別の巻'), '上巻が候補に出る');
  await p.click('#bSug button'); await p.fill('#lNote', '下巻へ'); await p.click('#linkForm .primary');
  ok(await until('#bLinks', '前の巻') && (await text('#bLinks')).includes('下巻へ'), '候補から関連付ける');
  await p.click('#bLinks .to'); await at('#book/isbn-' + B); ok((await text('#bLinks')).includes('次の巻'), '相手の本からは逆の向きで見える');
  await p.fill('#lFind', '論理学'); await p.selectOption('#lType', 'quote:in'); await p.click('#linkForm .primary');
  ok(await until('#bLinks', 'この本を引用している本'), '相手を絞って、向きを選んで足す');
  const q = (await all('links')).find(l => l.type === 'quote'); ok(q.a === 'isbn-' + A && q.b === 'isbn-' + B, '向きどおりに保存する');
  await go('#network'); ok(await p.locator('#map .bk').count() === 3 && await p.locator('#map .e').count() === 2 && await p.locator('#map .tip').count() === 2, '関連図に3冊と2本の線');
  await p.selectOption('#nType', 'next'); await p.waitForFunction(() => document.querySelectorAll('#map .bk').length === 2); ok(true, '種類で絞れる');
  await p.locator('#map a').first().click(); await p.waitForFunction(() => location.hash.startsWith('#book/')); ok(true, '図の本を押すと開く');

  // 編集・読書状況・検索
  await go('#edit'); await p.fill('#e-title', '判断力批判 <b>'); await p.fill('#e-author', 'カント'); await p.fill('#e-price', '千円'); await p.click('#editForm .primary');
  ok(await until('#eErr', '定価は数字'), '数でない定価は断る');
  await p.fill('#e-price', '１,２００'); await p.check('#e-fields input[value=哲学]'); await p.click('#editForm .primary');
  await p.waitForFunction(() => document.body.dataset.route?.startsWith('#book/'));
  ok(await text('#bTitle') === '判断力批判 <b>' && (await text('#bInfo')).includes('1,200円'), '手で登録できる（記号はそのまま文字として出る）');
  await p.click('#bRead [data-v=読書中]'); await p.waitForSelector('#bRead [data-v=読書中][aria-pressed=true]');
  await go(''); ok(await text('#count') === '5冊', '冊数');
  await p.fill('#q', '入門　上'); await p.waitForFunction(() => document.querySelectorAll('#books li').length === 1); ok(true, '複数の語で探せる');
  await p.fill('#q', '978-4-9999-9901-9'); await p.waitForFunction(() => document.querySelector('#books').textContent.includes('論理学') && document.querySelectorAll('#books li').length === 1); ok(true, 'ハイフン付きの ISBN でも探せる');
  await p.fill('#q', ''); await p.selectOption('#fRead', '読書中'); await p.waitForFunction(() => { const l = document.querySelectorAll('#books li'); return l.length === 1 && l[0].textContent.includes('判断力'); }); ok(true, '読書状況で絞れる');
  await p.selectOption('#fRead', '');

  // 書き出しと復元
  await go('#export');
  const [d] = await Promise.all([p.waitForEvent('download'), p.click('#json')]), json = fs.readFileSync(await d.path());
  const [d2] = await Promise.all([p.waitForEvent('download'), p.click('#csv')]), csv = fs.readFileSync(await d2.path());
  ok(csv.toString().includes('書名,著者,出版社,出版年,版,ISBN,分野'), 'CSV の列は蔵書台帳と同じ');
  const x = await freshPage(b); watch(x, origin, errs, [], API); await x.goto(url); await at('', x); await go('#export', x);
  await x.setInputFiles('#restoreFile', {name: 'l.csv', mimeType: 'text/csv', buffer: csv}); ok(await until('#restoreMsg', '追加 5冊', x), 'CSV を別の環境で読む'); await x.click('#restoreGo'); await until('#status', '取り込みました', x);
  await x.setInputFiles('#restoreFile', {name: 'l.csv', mimeType: 'text/csv', buffer: csv}); ok(await until('#restoreMsg', '追加 0冊・登録済みで飛ばす 5冊', x), 'もう一度読んでも増えない');
  const y = await freshPage(b); watch(y, origin, errs, [], API); await y.goto(url); await at('', y); await go('#export', y);
  await y.setInputFiles('#restoreFile', {name: 'l.json', mimeType: 'application/json', buffer: json}); await until('#restoreMsg', '追加 7件', y); await y.click('#restoreGo'); await until('#status', '取り込みました', y);
  ok(JSON.stringify(await all('books', y)) === JSON.stringify(await all('books')) && (await all('links', y)).length === 2, 'JSON で本と関連が元どおりになる');

  // 削除
  await go('#book/isbn-' + B); await p.click('#bDel'); ok(await until('#askMsg', '関連 2件'), '削除の前に消える関連を伝える'); await p.click('#askYes'); await at('');
  ok((await all('books')).length === 4 && !(await all('links')).length, '本と関連が消える');
  await go('#export'); await p.setInputFiles('#restoreFile', {name: 'l.json', mimeType: 'application/json', buffer: json}); await until('#restoreMsg', '追加'); await p.click('#restoreGo'); await until('#status', '取り込みました');
  ok((await all('books')).length === 4, '削除した本は古いバックアップから復活しない');
  await go('#scan'); await p.fill('#isbnIn', B); await p.press('#isbnIn', 'Enter'); await until('#got', '有機化学入門 上'); ok((await all('books')).length === 5, '削除した本を読み直すと登録できる');

  // 起動演出
  const c2 = await b.newContext(); await mock(c2, []); const s = await c2.newPage(); await s.goto(url); await s.waitForSelector('#splash', {state: 'visible'}); ok(true, '起動演出が出る'); await s.click('#splash'); await s.waitForSelector('#splash', {state: 'hidden'}); ok(true, '押すと飛ばせる');
  await b.close();

  // カメラ：作った映像（2段のバーコード）を本物のカメラの経路で読む
  const g = draw({codes: [A, '1923041038006'.slice(0, 12) + [...Array(10).keys()].find(k => [...('192304103800' + k)].reduce((a, c, i) => a + c * (i % 2 ? 3 : 1), 0) % 10 === 0)], w: 640, h: 480, mod: 3.4, rot: 2, blur: .8, noise: 12});
  const y4m = path.join(os.tmpdir(), 'amadeus-library-' + process.pid + '.y4m'), frame = Buffer.concat([Buffer.from('FRAME\n'), Buffer.from(g.data), Buffer.alloc(640 * 480 / 2, 128)]);
  fs.writeFileSync(y4m, Buffer.concat([Buffer.from('YUV4MPEG2 W640 H480 F10:1 Ip A1:1 C420jpeg\n'), ...Array(5).fill(frame)]));
  const cb = await chromium.launch({...(process.env.CHROME_PATH ? {executablePath: process.env.CHROME_PATH} : {}), args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--use-file-for-fake-video-capture=' + y4m]});
  try {
    const cc = await cb.newContext({viewport: {width: 390, height: 844}, permissions: ['camera']}); await noSplash(cc); await mock(cc, seen);
    const k = await cc.newPage(); watch(k, origin, errs, [], API); await k.goto(url + '#scan'); await at('#scan', k); await k.click('#camGo');
    ok(await until('#got', '論理学概論', k), 'カメラの映像から登録する'); await k.waitForTimeout(1500);
    const bs = await all('books', k); ok(bs.length === 1 && bs[0].price === 4180 && bs[0].fields.join() === '数学', '映り続けても1冊。2段目の定価と分野も入る');
    if (process.env.SHOT) await k.screenshot({path: process.env.SHOT});
    await go('', k); ok(await k.evaluate(() => !document.querySelector('#video').srcObject), '画面を離れるとカメラが止まる');
  } finally { await cb.close(); fs.unlinkSync(y4m); }
  ok(!errs.length, 'エラー・想定外の通信なし ' + errs.join(' / '));
  server.close(); finish();
})().catch(e => { console.log('FAIL ' + e.message); process.exit(1); });
