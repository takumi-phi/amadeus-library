// 狭い画面の表示試験: node tests/phone.js （要 Playwright + Chromium）。実機ではない
const {serve, launch, ok, finish, watch, noSplash, outside, API} = require('./helpers.js');
const SCREENS = ['', '#menu', '#scan', '#book/b1', '#edit', '#edit/b1', '#network', '#export', '#config'];
(async () => {
  const {server, url} = await serve(), b = await launch(), errs = [];
  const ctx = await b.newContext({viewport: {width: 375, height: 553}, isMobile: true, hasTouch: true}); await noSplash(ctx);
  await outside(ctx, {docs: q => q.has('author') ? Array.from({length: 4}, (_, i) => ({title: 'とても長い関連書名'.repeat(6) + 'b'.repeat(60) + i, author_name: [q.get('author')], isbn: ['978030640615' + '7'], cover_i: 5})) : []});
  const p = await ctx.newPage(); watch(p, url.replace(/\/$/, ''), errs, [], API);
  const go = async h => { await p.evaluate(h => { location.hash = h; }, h); await p.waitForFunction(h => document.body.dataset.route === h, h); };
  await p.goto(url); await p.waitForFunction(() => document.body.dataset.route === '');
  await p.evaluate(async () => {
    const s = await import('./js/store.js'), S = await import('./js/schema.js'), long = 'とても長い書名'.repeat(8) + 'a'.repeat(90);
    for (let i = 1; i < 12; i++) await s.put('books', S.normalizeBook({id: 'b' + i, title: i + long, author: long, publisher: long, note: long, edition: long, year: 2000, price: 123456, fields: ['哲学', '化学'], own: '売却予定', read: '参照用'}));
    for (let i = 2; i < 12; i++) await s.put('links', S.makeLink(i % 2 ? 'quote' : 'topic', 'b1', 'b' + i, long));
  });
  await go('#menu'); await go('');
  for (const w of [320, 375, 390, 430, 768]) { await p.setViewportSize({width: w, height: 700}); for (const h of SCREENS) {
    await go(h); const o = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth); ok(o <= 0, w + 'px ' + (h || 'shelf') + '：横にはみ出さない' + (o > 0 ? '（' + o + 'px）' : ''));
  } }
  await p.setViewportSize({width: 320, height: 553});
  for (const h of SCREENS) {
    await go(h); await p.waitForTimeout(500);
    const bad = await p.evaluate(() => [...[...document.querySelectorAll('input:not([type=checkbox]):not([type=file]),select,textarea')].filter(e => e.offsetParent && parseFloat(getComputedStyle(e).fontSize) < 16), ...[...document.querySelectorAll('button,.btn,.gear,.back,.books a,.rels a,.chk')].filter(e => e.offsetParent && e.getBoundingClientRect().height < 43.9)].map(e => e.id || e.className || e.textContent.slice(0, 12)));
    ok(!bad.length, (h || 'shelf') + '：入力欄16px以上・ボタン44px以上' + (bad.length ? '：' + bad.join(',') : ''));
  }
  await go('#scan'); ok(await p.evaluate(() => { scrollTo(0, 0); const r = document.querySelector('#camGo').getBoundingClientRect(); return r.top > 0 && r.bottom <= innerHeight; }), 'カメラのボタンがスクロールなしで見える（320×553）');
  ok(!errs.length, 'エラーなし' + errs.join(' / '));
  await b.close(); server.close(); finish();
})().catch(e => { console.log('FAIL ' + e.message); process.exit(1); });
