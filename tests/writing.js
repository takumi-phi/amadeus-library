// AWS との連携の試験: node tests/writing.js （要 Playwright + Chromium）。GitHub は模擬、本とカードは架空
const {serve, launch, ok, finish, watch, noSplash, outside, API} = require('./helpers.js');
const GH = 'https://api.github.com/';
(async () => {
  const W = await import('../js/links.js'), t = (a, b) => W.matches(a, b);
  ok(t('架空の反逆', '架空の反逆') && t('架空システム', '架空システム : 或る理論の要綱 上') && t('架空システム 上', '架空システム : 或る理論の要綱 上') && t('架空の反復', '架空の反復 上') && t('Ｃritique of Fiction', 'Critique of fiction: Unified Edition') && t('架空システム：或る理論の要綱', '架空システム : 或る理論の要綱 上'), '副題・巻を省いた書名や、全角・大文字の違いは同じ本とみなす');
  ok(!t('架空システム 下', '架空システム : 或る理論の要綱 上') && !t('架空の論理', '架空の論理学') && !t('全集 : 詩', '全集 : 小説') && !t('', '架空') && !t('架空', '') && !t('1984', '2001'), '別の巻・別の副題・名前の一部だけの一致は、別の本とみなす');

  const {server, url} = await serve(), b = await launch(), errs = [], reqs = [];
  const c = (id, kind, title, text, x = {}) => ({id, kind, note: '', text, created: '2026-12-0' + id + 'T00:00:00.000Z', updated: '2026-12-01T00:00:00.000Z', source: {title, author: '', publisher: '', locator: ''}, ...x});
  const S = {aws: true, lib: null, sha: 1, off: false, w: {app: 'amadeus-writing', schema: 5, data: {cards: [c(1, 'quote', '架空の反逆', '架空の引用文その一', {source: {title: '架空の反逆', locator: 'p.12'}}), c(2, 'reading', '架空の反逆', '架空の主張', {note: '主張'}), c(3, 'thought', '', '秘密の思索'), c(4, 'quote', '別の本', '別の引用')]}, deleted: {}}};
  const ctx = await b.newContext({viewport: {width: 390, height: 844}}); await noSplash(ctx); await outside(ctx);
  await ctx.route(GH + '**', r => {
    const q = r.request(), u = new URL(q.url()), send = (status, json) => r.fulfill({status, json, headers: {'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,PUT'}});
    if (q.method() === 'OPTIONS') return send(200, {}); if (S.off) return r.abort('internetdisconnected');
    reqs.push([q.method(), u.pathname]); const [, , , name, ...rest] = u.pathname.split('/'), path = rest.join('/'), b64 = t => Buffer.from(t).toString('base64');
    if (name === 'data') { if (!path) return send(200, {private: true}); if (q.method() === 'PUT') { S.lib = Buffer.from(q.postDataJSON().content, 'base64').toString(); return send(200, {content: {}}); } return S.lib ? send(200, {sha: 's', encoding: 'base64', content: b64(S.lib)}) : send(404, {}); }
    if (name !== 'amadeus-writing-data' || !S.aws) return send(404, {});
    return path ? send(200, {sha: 'w' + S.sha, encoding: 'base64', content: b64(JSON.stringify(S.w))}) : send(200, {private: true});
  });
  const p = await ctx.newPage(); watch(p, url.replace(/\/$/, ''), errs, [], [...API, GH]);
  const go = async h => { await p.evaluate(h => { location.hash = h; }, h); await p.waitForFunction(h => document.body.dataset.route === h, h); };
  const has = (s, v) => p.waitForFunction(([s, v]) => document.querySelector(s).textContent.includes(v), [s, v], {timeout: 8000}).then(() => true, () => false);
  await p.goto(url); await p.waitForFunction(() => document.body.dataset.route === '');
  await p.evaluate(async () => { const s = await import('./js/store.js'), M = await import('./js/schema.js'); await s.put('books', M.normalizeBook({id: 'b1', title: '架空の反逆'})); await s.put('books', M.normalizeBook({id: 'b2', title: '関係のない本'})); });
  await go('#config'); ok(await p.locator('#awsBox').isHidden(), '同期をつなぐまでは出さない');
  await p.fill('#syncRepo', 'me/data'); await p.fill('#syncToken', 'dummy'); await p.click('#syncForm button'); await p.waitForSelector('#awsBox:not([hidden])');
  ok(await p.inputValue('#awsRepo') === 'me/amadeus-writing-data' && !reqs.some(r => r[1].includes('writing')), 'AWS の保存先の名前を先に入れておく。押すまで読みに行かない');
  S.aws = false; await p.click('#awsForm button'); ok(await has('#awsInfo', '見つからない') && await p.locator('#awsForm').isVisible(), 'トークンの対象に入っていなければ伝える'); S.aws = true;
  await p.click('#awsForm button'); ok(await has('#status', 'AWS とつなぎました'), 'つなぐとカードを読む');
  ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('button')].every(e => !e.offsetParent || e.offsetHeight >= 44)), '設定の画面がはみ出さず、ボタンは44px以上');
  await go('#book/b1'); const text = await p.textContent('#bCards'); ok(text.includes('2枚') && text.includes('架空の引用文その一') && text.includes('p.12') && text.includes('架空の主張') && !text.includes('別の引用') && !text.includes('秘密'), '本の画面に、その本の引用と点検読書だけが出る');
  await go('#book/b2'); ok(await p.textContent('#bCards') === '', 'カードのない本には何も出さない');
  S.w.data.cards.push(c(5, 'quote', '架空の反逆', '<b>増えた引用</b>')); S.sha++; await go('#book/b1'); await p.reload(); ok(await has('#bCards', '<b>増えた引用</b>'), '開き直すと、増えたカードが出る（文字のまま表示する）');
  S.off = true; await p.reload(); ok(await has('#bCards', '架空の引用文その一'), '電波がなくても、前に読んだカードが出る'); S.off = false;
  ok(!reqs.some(r => r[0] !== 'GET' && r[1].includes('writing')), 'AWS の保存先には一度も書き込まない');
  await p.evaluate(async () => { const s = await import('./js/store.js'); await s.put('books', {...await s.get('books', 'b1'), note: '変えた'}); await (await import('./js/sync.js')).sync(); });
  ok(S.lib.includes('変えた') && !S.lib.includes('引用文') && !await p.evaluate(async () => JSON.stringify(await (await import('./js/backup.js')).buildBackup()).includes('引用文')), 'カードの文章を、蔵書の保存先にもバックアップにも入れない');
  await go('#config'); await p.click('#awsOff'); await has('#status', '解除'); await go('#book/b1'); ok(await p.textContent('#bCards') === '' && await p.evaluate(async () => !(await (await import('./js/store.js')).getCache()).get('writing:cards').value), '解除すると控えも消える');
  const real = errs.filter(e => !/status of 404|ERR_INTERNET/.test(e)); ok(!real.length, 'エラー・想定外の通信なし ' + real.join(' / '));
  await b.close(); server.close(); finish();
})().catch(e => { console.log('FAIL ' + e.message); process.exit(1); });
