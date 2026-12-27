// 上端の切り替えメニュー：移動・今いる画面の印・幅ごとの収まり
const {launch, serve, noSplash, ok, finish} = require('./helpers.js');
(async () => {
  const {server, url} = await serve(), b = await launch(), c = await b.newContext({serviceWorkers: 'block'}); await noSplash(c);
  const p = await c.newPage(), errs = []; p.on('pageerror', e => errs.push(e.message));
  const cur = () => p.evaluate(() => [...document.querySelectorAll('.tabs [aria-current=page]')].map(a => a.textContent).join());
  const at = async s => { await p.waitForSelector(`[data-screen=${s}]:not([hidden])`); };
  await p.goto(url + '#menu'); await at('menu'); ok(await cur() === '', 'MENU ではどれにも印を付けない');
  for (const [name, s] of [['SCAN', 'scan'], ['ADD', 'edit'], ['NETWORK', 'network'], ['EXPORT', 'export'], ['SHELF', 'shelf']]) { await p.click(`.tabs a:text-is("${name}")`); await at(s); ok(await cur() === name && await p.evaluate(() => document.querySelectorAll('.screen:not([hidden])').length) === 1, name + ' を押すと移り、印が付く'); }
  await p.evaluate(async () => { const s = await import('./js/store.js'), t = new Date().toISOString(); await s.put('books', (await import('./js/schema.js')).normalizeBook({id: 'b1', title: '架空の本', created: t, updated: t})); });
  for (const h of ['#book/b1', '#edit/b1']) { await p.goto(url + h); await at(h.slice(1, 5)); ok(await cur() === 'SHELF', h + '：親の SHELF に印'); }
  for (const w of [320, 390, 744, 834, 961, 1024, 1194, 1366]) {
    await p.setViewportSize({width: w, height: 700}); await p.waitForFunction(w => document.querySelector('.tone').classList.contains('up') === (w >= 700), w);
    const r = await p.evaluate(() => { const box = e => e.getBoundingClientRect(), T = [...document.querySelectorAll('.tabs a')], others = [...document.querySelectorAll('.bar > :not(.tabs):not(.status)')].filter(e => e.offsetWidth);
      const hit = T.some(t => others.some(o => { const a = box(t), z = box(o); return a.left < z.right - 1 && z.left < a.right - 1 && a.top < z.bottom - 1 && z.top < a.bottom - 1; }));
      return {over: document.documentElement.scrollWidth - innerWidth, h: Math.min(...T.map(t => box(t).height)), w: Math.min(...T.map(t => box(t).width)), cut: T.some(t => t.scrollWidth > t.clientWidth + 1), hit}; });
    ok(r.over <= 0 && r.h >= 43.9 && r.w >= 36 && !r.cut && !r.hit, w + 'px：全部見えて、押せる大きさで、重ならない' + (r.over > 0 || r.hit || r.cut ? JSON.stringify(r) : ''));
  }
  ok(!errs.length, 'エラーなし' + errs.join(' / '));
  await b.close(); server.close(); finish();
})().catch(e => { console.log('FAIL ' + e.message); process.exit(1); });
