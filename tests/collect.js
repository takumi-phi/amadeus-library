// 自動で集める機能の試験: node tests/collect.js （要 Playwright + Chromium）。外のサービスはすべて模擬応答
const {serve, launch, ok, finish, watch, noSplash, outside, API} = require('./helpers.js');
const J = '9784999999019', W = '9780306406157', N = '9784999999026';
(async () => {
  const {server, url} = await serve(), origin = url.replace(/\/$/, ''), b = await launch(), errs = [], seen = [];
  const ctx = await b.newContext({viewport: {width: 390, height: 844}, colorScheme: 'light'}); await noSplash(ctx);
  await outside(ctx, {seen,
    books: {[J]: {title: '論理学概論', author: '山本一郎／著', publisher: '架空書房', pubdate: '2001', cover: 'https://cover.openbd.jp/' + J + '.jpg'}},
    lib: {[W]: {title: 'Organic Synthesis', authors: [{name: 'Samuel G. Green'}], publishers: [{name: 'Fiction Press'}], publish_date: '1982', cover: {medium: 'https://covers.openlibrary.org/b/id/1-M.jpg'}}},
    docs: q => q.get('author') === 'Samuel G. Green' ? [{title: 'Solar Novel', author_name: ['Henry S. Green Jr.'], isbn: ['9780140328721']}, {title: 'Workbook for Synthesis', author_name: ['Samuel G. Green'], isbn: ['9780471929642'], first_publish_year: 1990, cover_i: 9}] : []});
  const p = await ctx.newPage(); watch(p, origin, errs, [], API);
  const at = h => p.waitForFunction(h => document.body.dataset.route === h, h), go = async h => { await p.evaluate(h => { location.hash = h; }, h); await at(h); };
  const until = (s, v) => p.waitForFunction(([s, v]) => document.querySelector(s)?.textContent.includes(v), [s, v], {timeout: 8000}).then(() => true, () => false);
  const all = s => p.evaluate(async s => (await import('./js/store.js')).getAll(s), s);

  // v0.1.0 の保存領域を作ってから、新しい版で開く
  await p.goto(url + 'css/style.css');
  await p.evaluate(([J, W, N]) => new Promise((ok, ng) => {
    const r = indexedDB.open('amadeus-library', 1), t = '2026-12-25T00:00:00.000Z', bk = (isbn, x) => ({id: 'isbn-' + isbn, created: t, updated: t, title: '', author: '', publisher: '', edition: '', note: '', isbn, year: null, price: null, paid: null, fields: [], format: '紙', own: '所持', read: '', bought: '', ...x});
    r.onupgradeneeded = () => { for (const s of ['books', 'links']) r.result.createObjectStore(s, {keyPath: 'id'}); for (const s of ['meta', 'deleted']) r.result.createObjectStore(s, {keyPath: 'key'}); };
    r.onsuccess = () => { const x = r.result.transaction(['books', 'links'], 'readwrite'), o = x.objectStore('books');
      o.put(bk(J)); o.put(bk(W)); o.put(bk(N, {title: '手で直した書名', author: '山本一郎', publisher: '架空書房', year: 1999, note: 'だいじなメモ'}));
      x.objectStore('links').put({id: 'quote|isbn-' + J + '|isbn-' + N, type: 'quote', a: 'isbn-' + J, b: 'isbn-' + N, note: '', created: t, updated: t});
      x.oncomplete = () => { r.result.close(); ok(); }; }; r.onerror = ng;
  }), [J, W, N]);
  await p.goto(url); await at('');
  ok(await until('#books', '論理学概論') && await until('#books', 'Organic Synthesis'), '起動すると、前の版で書名のなかった本の書誌が入る（和書と洋書）');
  let bs = await all('books'); const keep = bs.find(x => x.isbn === N);
  ok(bs.length === 3 && keep.note === 'だいじなメモ' && keep.price === null && keep.updated === '2026-12-25T00:00:00.000Z' && (await all('links')).length === 1, '前の版の記録と関連がそのまま残り、そろっている本には触らない');
  await p.waitForFunction(() => document.querySelectorAll('#books .cover img').length === 2); ok(true, '書影が出る。ない本は無地の表紙');
  ok(seen.filter(u => u.startsWith(API[0])).length === 1, 'openBD へは1回にまとめて送る');
  const n = seen.filter(u => !/covers?\./.test(u)).length; await p.reload(); await at(''); await p.waitForTimeout(600);
  ok(seen.filter(u => !/covers?\./.test(u)).length === n, '見つからなかった本も、次の起動ですぐには調べ直さない');

  // 関連書
  await go('#book/isbn-' + W);
  ok(await until('#bFound', 'Workbook for Synthesis') && !(await p.textContent('#bFound')).includes('Solar'), '同じ著者の手元にない本だけが出る（同姓の別人は出ない）');
  const m = seen.filter(u => u.includes('search.json')).length; await go(''); await go('#book/isbn-' + W); await until('#bFound', 'Workbook'); ok(seen.filter(u => u.includes('search.json')).length === m, '2度目は控えから出す');
  await p.click('#bFound button'); await until('#status', '未所持');
  ok(await p.evaluate(() => document.querySelector('#lBook').selectedOptions[0].textContent.includes('Workbook')) && !(await p.textContent('#bFound')).includes('Workbook'), '加えると、関連の相手に選ばれ、一覧から消える');
  await p.click('#linkForm .primary'); await until('#bLinks', 'Workbook'); ok((await all('books')).find(x => x.isbn === '9780471929642').own === '未所持', '未所持の本とも関連付けられる');
  await go(''); ok(await p.textContent('#count') === '3冊' && !(await p.textContent('#books')).includes('Workbook'), '未所持の本は手元の冊数に入らない');
  await go('#network'); ok(await p.locator('#map .want').count() === 1 && await p.locator('#map image').count() >= 2, '関連図に表紙が出て、未所持の本は破線になる');
  await go('#export'); const [d] = await Promise.all([p.waitForEvent('download'), p.click('#csv')]); ok(!require('fs').readFileSync(await d.path(), 'utf8').includes('Workbook'), '未所持の本は台帳用の CSV に入れない');
  await go('#scan'); await p.fill('#isbnIn', '9780471929642'); await p.press('#isbnIn', 'Enter'); ok(await until('#scanMsg', '「所持」にした') && (await all('books')).find(x => x.isbn === '9780471929642').own === '所持', '未所持の本を読み取ると「所持」になる');
  const v1 = await p.evaluate(async () => { const B = await import('./js/backup.js'), x = await B.buildBackup(); return [x.schema, (await B.planImport(JSON.stringify({...x, schema: 1}))).total]; }); ok(v1[0] === 2 && v1[1] === 6, '前の版のバックアップも読める');

  // 切ると送らない
  await go('#config'); await p.uncheck('[data-k=lookup]'); await p.uncheck('[data-k=discover]'); await p.waitForTimeout(200); const z = seen.length;
  await go('#scan'); await p.fill('#isbnIn', '9780140328721'); await p.press('#isbnIn', 'Enter'); await until('#got', '9780140328721'); await go('#book/isbn-' + J); await p.reload(); await p.waitForTimeout(600);
  ok(!seen.slice(z).some(u => !/covers?\./.test(u)), '設定を切ると、何も調べに行かない');

  // 明るい表示
  const bg = () => p.evaluate(() => getComputedStyle(document.body).backgroundColor);
  ok(await bg() === 'rgb(247, 245, 242)', '端末が明るい設定なら明るく表示する');
  await p.click('.tone [data-tone=dark]'); ok(await bg() === 'rgb(0, 0, 0)' && await p.evaluate(() => localStorage.getItem('amadeus.theme')) === 'dark', '暗い表示を選べて、姉妹アプリと共有する');
  ok(!errs.length, 'エラー・想定外の通信なし ' + errs.join(' / '));

  // つながらないとき
  const c2 = await b.newContext(); await noSplash(c2); await c2.route(/openbd|openlibrary/, r => r.abort('internetdisconnected')); const q = await c2.newPage(); await q.goto(url); await q.waitForFunction(() => document.body.dataset.route === '');
  await q.evaluate(async () => { const s = await import('./js/store.js'), S = await import('./js/schema.js'); await s.put('books', S.normalizeBook({id: 'x', isbn: '9780306406157', title: 'T is a long title', author: 'Someone'})); location.hash = '#book/x'; });
  ok(await q.waitForFunction(() => document.querySelector('#bFound').textContent.includes('調べられなかった')).then(() => true, () => false) && await q.evaluate(async () => ![...(await (await import('./js/store.js')).getCache()).keys()].length), 'つながらないときは伝え、「見つからない」とは覚えない');
  await b.close(); server.close(); finish();
})().catch(e => { console.log('FAIL ' + e.message); process.exit(1); });
