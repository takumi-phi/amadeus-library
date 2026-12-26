// 端末の同期の試験: node tests/sync.js （要 Playwright + Chromium）。GitHub は模擬。2つのコンテキストを2台の端末に見立てる
const {serve, launch, ok, finish, watch, noSplash, outside, API} = require('./helpers.js');
const TOKEN = 'dummy-token', GH = 'https://api.github.com/';
(async () => {
  const {server, url} = await serve(), origin = url.replace(/\/$/, ''), b = await launch(), errs = [];
  const R = {private: true, text: null, sha: 0, puts: 0, race: null, big: false, status: 0, reqs: []};
  const H = {'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization,content-type', 'access-control-allow-methods': 'GET,PUT', 'access-control-expose-headers': 'x-ratelimit-remaining'};
  const github = async r => {
    const q = r.request(), u = new URL(q.url()), send = (status, json) => r.fulfill({status, headers: H, json});
    if (q.method() === 'OPTIONS') return r.fulfill({status: 204, headers: H});
    R.reqs.push([q.method(), u.href, q.postData() || '']);
    if (R.status) return send(R.status, {});
    if (q.headers().authorization !== 'Bearer ' + TOKEN) return send(401, {});
    const p = u.pathname.replace('/repos/me/data', '');
    if (p.startsWith('/repos')) return send(404, {});
    if (p === '') return send(200, {private: R.private});
    const b64 = () => Buffer.from(R.text).toString('base64').replace(/(.{60})/g, '$1\n');
    if (p.startsWith('/git/blobs/')) return send(200, {content: b64(), encoding: 'base64'});
    if (q.method() === 'GET') return R.text === null ? send(404, {}) : send(200, {sha: 's' + R.sha, ...(R.big ? {content: '', encoding: 'none'} : {content: b64(), encoding: 'base64'})});
    if (R.race) { const f = R.race; R.race = null; f(); }
    const d = q.postDataJSON();
    if (R.text !== null && !d.sha) return send(422, {});
    if (R.text !== null && d.sha !== 's' + R.sha) return send(409, {});
    R.text = Buffer.from(d.content, 'base64').toString(); R.sha++; R.puts++; return send(R.sha === 1 ? 201 : 200, {content: {sha: 's' + R.sha}});
  };
  const device = async (errs2 = errs) => {
    const c = await b.newContext({viewport: {width: 390, height: 844}}); await noSplash(c); await outside(c); await c.route(GH + '**', github);
    const p = await c.newPage(); watch(p, origin, errs2, [], [...API, GH]); await p.goto(url); await p.waitForFunction(() => document.body.dataset.route === ''); return p;
  };
  const go = async (p, h) => { await p.evaluate(h => { location.hash = h; }, h); await p.waitForFunction(h => document.body.dataset.route === h, h); };
  const link = async (p, token = TOKEN, repo = 'https://github.com/me/data') => { await go(p, '#config'); await p.fill('#syncRepo', repo); await p.fill('#syncToken', token); await p.click('#syncForm button'); };
  const says = (p, t) => p.waitForFunction(t => document.querySelector('#status').textContent.includes(t), t, {timeout: 9000}).then(() => true, () => false);
  const run = p => p.evaluate(async () => (await import('./js/sync.js')).sync());
  const put = (p, id, x) => p.evaluate(async ([id, x]) => { const s = await import('./js/store.js'), S = await import('./js/schema.js'); await s.put('books', S.normalizeBook({...(await s.get('books', id) || {id, title: id}), ...x})); }, [id, x]);
  const all = (p, s = 'books') => p.evaluate(async s => (await import('./js/store.js')).getAll(s), s), one = async (p, id) => (await all(p)).find(x => x.id === id);
  const file = () => JSON.parse(R.text);

  const A = await device(), B = await device();
  await put(A, 'a1', {title: '架空の本😀', note: 'メモ', read: '読了'}); await put(A, 'a2'); await put(B, 'b1');
  await A.evaluate(async () => { const s = await import('./js/store.js'), S = await import('./js/schema.js'); await s.put('links', S.makeLink('quote', 'a1', 'a2')); await s.setMeta('apiKey', 'SECRET-KEY'); });
  ok(!R.reqs.length, 'つなぐまでは GitHub と通信しない');

  await link(A, 'wrong'); ok(await says(A, 'トークンが無効') && await A.evaluate(async () => !await (await import('./js/sync.js')).getConf()), '無効なトークンは伝えて、設定に残さない');
  R.private = false; await link(A); ok(await says(A, '公開リポジトリ') && R.text === null, '公開リポジトリには書かない'); R.private = true;
  await link(A, TOKEN, 'me/none'); ok(await says(A, '見つからない'), '保存先がなければ伝える');
  await link(A); ok(await says(A, '同期しました') && file().data.books.length === 2 && file().data.links.length === 1, '空の保存先に、この端末の記録が入る');
  await link(B); ok(await says(B, '取り込みました') && (await all(B)).length === 3 && (await all(B, 'links')).length === 1 && (await one(B, 'a1')).note === 'メモ' && (await one(B, 'a1')).title === '架空の本😀', '2台目は、互いの記録が合わさる（メモ・関連・絵文字も）');
  await run(A); ok((await all(A)).length === 3, '1台目にも2台目の本が届く');
  const n = R.puts; await run(A); await run(B); await run(A); ok(R.puts === n, '変わっていなければ書き込まない');

  // 新しい方を採る・削除
  await put(A, 'a1', {note: '古い'}); await A.waitForTimeout(20); await put(B, 'a1', {note: '新しい'}); await run(B); await run(A); await run(B);
  ok((await one(A, 'a1')).note === '新しい' && (await one(B, 'a1')).note === '新しい', '同じ本を2台で直したら、後から直した方にそろう');
  await go(A, '#book/a2'); await A.click('#bDel'); await A.click('#askYes'); await says(A, '削除しました'); await run(A); await run(B); await run(A);
  ok(!await one(B, 'a2') && !(await all(B, 'links')).length && !await one(A, 'a2'), '削除はもう1台にも届き、復活しない（関連も）');
  const future = '2030-01-01T00:00:00.000Z'; await B.evaluate(async f => { const s = await import('./js/store.js'); await s.put('books', {...await s.get('books', 'b1'), updated: f}, {touch: false}); }, future); await run(B); await run(A);
  await put(A, 'b1', {note: '時計が遅れた端末で直した'}); await run(A); await run(B); ok((await one(B, 'b1')).note === '時計が遅れた端末で直した', '相手の時計が進んでいても、後から直した内容が負けない');

  // 時計の進んだ端末が直した本を2台で直すと、どちらも「相手の日時＋1ミリ秒」になり、同じ日時で中身が違う記録ができる
  await put(A, 't1', {note: 'もと'}); await A.evaluate(async f => { const s = await import('./js/store.js'); await s.put('books', {...await s.get('books', 't1'), updated: f}, {touch: false}); }, future); await run(A); await run(B);
  await put(A, 't1', {note: 'Aで直した'}); await put(B, 't1', {note: 'Bで直した'});
  const ta = (await one(A, 't1')).updated, tb = (await one(B, 't1')).updated;
  for (const d of [A, B, A, B]) await run(d);
  const na = (await one(A, 't1')).note, nb = (await one(B, 't1')).note, nf = file().data.books.find(x => x.id === 't1').note;
  ok(ta === tb && na === nb && na === nf, '日時まで同じ別の内容でも、2台と保存先が同じ中身にそろう（A:' + na + ' B:' + nb + ' 保存先:' + nf + '）');
  const tp = R.puts; await run(A); await run(B); await run(A); ok(R.puts === tp, 'そろった後は書き込みを繰り返さない');

  // 衝突・大きいファイル
  await put(A, 'c1'); R.race = () => { const f = file(); f.data.books.push({...f.data.books[0], id: 'raced', title: '割り込み'}); R.text = JSON.stringify(f); R.sha++; };
  const r1 = await run(A); ok(r1.state === 'ok' && file().data.books.some(x => x.id === 'raced') && file().data.books.some(x => x.id === 'c1') && !!await one(A, 'raced'), '読んでから書くまでに別の端末が書いても、両方残る');
  await Promise.all([put(A, 'p1'), put(B, 'p2')]); await Promise.all([run(A), run(B)]); ok(['p1', 'p2'].every(i => file().data.books.some(x => x.id === i)), '2台が同時に同期しても、どちらの本も消えない');
  R.big = true; await run(B); await run(A); ok(!!await one(A, 'p2') && !!await one(B, 'p1'), '1MB を超えるファイルも読める'); R.big = false;

  // 壊れたファイル・知らない形
  const good = R.text, shaPuts = R.puts, count = (await all(A)).length;
  for (const [t, m] of [['{こわれた', '壊れた'], [good.replace('"schema": 2', '"schema": 99'), '新しい形の'], [JSON.stringify({...JSON.parse(good), data: {books: [{x: 1}], links: []}}), '読めない記録のある']]) {
    R.text = t; const r = await run(A); ok(r.state === 'error' && R.text === t && R.puts === shaPuts && (await all(A)).length === count, m + 'ファイルは上書きせず、端末の記録も変えない');
  }
  await go(A, ''); await A.reload(); ok(await A.waitForFunction(() => document.querySelector('#alert').textContent.includes('同期が止まっています')).then(() => true, () => false), '止まっていることを画面で伝える');
  R.text = good;
  R.status = 500; const before = (await run(A)).at; ok((await run(A)).state === 'offline' && before, '一時的な不調では、前回の同期時刻を残す'); R.status = 0;

  // 自動の同期
  await run(A); await go(A, '#edit'); await A.fill('#e-title', '自動で届く本'); await A.click('[data-screen=edit] .primary'); await A.waitForTimeout(5500);
  ok(file().data.books.some(x => x.title === '自動で届く本'), '記録を変えると、少し後に自動で保存先へ入る');
  await go(B, ''); await B.evaluate(() => dispatchEvent(new Event('online'))); ok(await B.waitForFunction(() => document.querySelector('#books').textContent.includes('自動で届く本')).then(() => true, () => false), '通信が戻ると自動で受け取り、書架に出る');
  await put(B, 'a1', {note: '起動時に届く'}); await run(B); await A.reload(); ok(await says(A, '取り込みました') && (await one(A, 'a1')).note === '起動時に届く', '起動すると自動で受け取る');

  ok(R.reqs.every(([, u, d]) => u.startsWith(GH + 'repos/me/') && !u.includes(TOKEN) && !d.includes(TOKEN)) && !R.text.includes('SECRET-KEY') && !R.text.includes(TOKEN), 'トークンと APIキーを保存先に入れない');
  await go(A, '#config'); await A.click('#syncOff'); await A.click('#askYes'); await says(A, '同期をやめました'); const m = R.reqs.length; await put(A, 'z'); await run(A); await A.reload(); await A.waitForTimeout(500);
  ok(R.reqs.length === m && await A.evaluate(async () => !await (await import('./js/sync.js')).getConf()) && !!await one(A, 'a1'), '同期をやめると通信せず、トークンを消し、記録は残る');
  const real = errs.filter(e => !/status of (4\d\d|500)/.test(e)); ok(!real.length, 'エラー・想定外の通信なし ' + real.join(' / '));
  await b.close(); server.close(); finish();
})().catch(e => { console.log('FAIL ' + e.message); process.exit(1); });
