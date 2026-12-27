// 読み取り・ISBN・候補・CSV の単体試験（ブラウザ不要）: node tests/barcode.js
const {ok, finish} = require('./helpers.js');
const {draw} = require('./ean.js');
(async () => {
  const {decode} = await import('../js/barcode.js'), I = await import('../js/isbn.js'), K = await import('../js/links.js'), C = await import('../js/csv.js'), U = await import('../js/lookup.js');
  const A = '9784999999019', S = '1923041038002';
  const sub = S.slice(0, 12) + [...Array(10).keys()].find(d => I.ean13ok(S.slice(0, 12) + d));
  const read = o => { const g = draw(o); return decode(g.data, g.w, g.h); };
  const is = (r, ...c) => r.length === c.length && c.every(x => r.includes(x));
  ok(is(read({codes: [A]}), A), '正面のバーコードを読む');
  ok(is(read({codes: [A, sub]}), A, sub), '2段とも同時に読む');
  for (const mod of [1.6, 2, 2.7, 5, 9]) ok(is(read({codes: [A], mod, w: Math.max(400, mod * 130)}), A), '細い線の幅 ' + mod + 'px');
  for (const rot of [5, 12, 90, 180, 187, 270]) ok(is(read({codes: [A], rot, h: 640}), A), rot + '度傾けても読む');
  for (const blur of [1, 1.6]) ok(is(read({codes: [A], mod: 3, blur}), A), 'ぼけ ' + blur + 'px');
  ok(is(read({codes: [A], noise: 25}), A), 'ざらつき');
  ok(is(read({codes: [A], shade: .6}), A), '片側が暗い');
  ok(is(read({codes: [A], dark: 90, light: 150}), A), '明暗の差が小さい');
  let wrong = 0, hit = 0; const N = 160;   // ぼけは線の幅の半分まで（それ以上は読めないことがある）
  for (let i = 0; i < N; i++) {
    const s = '978' + String((i * 7919 + 13) * 104729 % 1e9).padStart(9, '0'), code = s + [...Array(10).keys()].find(d => I.ean13ok(s + d));
    const mod = 2 + i % 5 * .7, r = read({codes: [code], w: Math.round(mod * 125), h: 220, mod, blur: mod * (i % 4) / 6, noise: i % 3 * 12, rot: i % 9 - 4, seed: i + 1});
    if (r.includes(code)) hit++; if (r.some(c => c !== code)) wrong++;
  }
  ok(hit >= N * .97, '条件を変えた' + N + '枚のうち ' + hit + '枚を読む'); ok(wrong === 0, '別の番号に読み違えない（' + wrong + '）');
  ok(!read({codes: [], noise: 120}).length, '何もない画像からは読まない');

  ok(I.toISBN13('4-9999-9901-3') === A && I.toISBN13('ISBN 4999999013') === A, 'ISBN-10 を13桁にする');
  ok(I.toISBN13('ISBN978-4-9999-9901-9') === A && I.toISBN13('９７８４９９９９９９０１９') === A, 'ハイフンと全角を受ける');
  ok(I.toISBN13('9784999999010') === null && I.toISBN13(sub) === null && I.toISBN13('') === null, '検査数字の違うもの・ISBNでないものは断る');
  ok(I.parseSub(sub).base === 3800 && I.parseSub(sub).ccode === '3041' && I.fieldOf('3041')[0] === '数学' && !I.fieldOf('3036').length, '2段目から価格と分野');
  ok(U.withTax(6500) === 7150 && U.withTax(5800) === 6380 && U.withTax(3800) === 4180 && U.withTax(0) === null, '税込の定価');

  const bk = (id, title, author = '') => ({id, title, author});
  const B = [bk('1', '有機化学 上 第2版', 'J. Brown / S. Green'), bk('2', '有機化学 下 第2版', 'J. Brown / S. Green'), bk('3', '有機合成', 'S. Green / P. Black'), bk('4', '論理学', 'R. Smith')];
  let s = K.suggest(B[0], B, []);
  ok(s.map(x => x.book.id).join() === '2,3' && s[0].choice === 'next:out' && K.suggest(B[1], B, [])[0].choice === 'next:in', '候補：下巻が「次の巻」、同じ著者が続く');
  ok(K.suggest(B[0], B, [{a: '1', b: '2'}]).map(x => x.book.id).join() === '3', 'つないだ本は候補に出さない');
  ok(K.people('山本一郎 著、R. Smith').join() === '山本一郎,rsmith', '著者を分ける');
  const ids = Array.from({length: 30}, (_, i) => 'n' + i), E = ids.slice(1).map((x, i) => [x, ids[i >> 1]]), a = K.layout(ids, E, 390), z = K.layout(ids, E, 390);
  ok(JSON.stringify([...a.at]) === JSON.stringify([...z.at]) && [...a.at.values()].every(p => p.x >= 0 && p.x <= 390 && p.y >= 0 && p.y <= a.height), '図は毎回同じで、枠に収まる');
  let over = 0; const P = [...a.at.values()]; P.forEach((p, i) => P.slice(0, i).forEach(q => { if (Math.abs(p.x - q.x) < 140 && Math.abs(p.y - q.y) < 50) over++; }));
  ok(over === 0, '30冊でも名札が重ならない（' + over + '）');

  const full = {title: 'a "b", c', author: 'x\ny', publisher: 'p', year: 1995, edition: '', isbn: A, fields: ['哲学', '数学'], format: '紙', own: '売却予定', read: '読了', price: 7150, paid: null, bought: '2026-09-26', note: ''};
  const back = C.planCSV('\uFEFF' + C.toCSV([full]), []);
  ok(JSON.stringify(back.add[0]) === JSON.stringify(full), 'CSV を書いて読むと元に戻る');
  ok(C.planCSV(C.toCSV([full, {...full, isbn: '', title: 'z'}]), [full]).skip === 1, '手元にある本は飛ばす');
  ok(C.toDate('2026年9月6日') === '2026-09-06' && C.toDate('September 26, 2026') === '2026-09-26' && C.toDate('') === '', 'Notion の日付');
  let e = ''; try { C.planCSV('a,b\n1,2', []); } catch (x) { e = x.message; } ok(e.includes('書名'), '台帳でない CSV は断る');

  const o = U.fromOpenBD({summary: {title: '本', volume: '上', author: '山田太郎／著 田中花子／訳', publisher: 'P', pubdate: '1995-03'}, onix: {ProductSupply: {SupplyDetail: {Price: [{PriceAmount: '6500'}]}}, DescriptiveDetail: {Subject: [{SubjectSchemeIdentifier: '78', SubjectCode: '3043'}]}}});
  ok(o.title === '本 上' && o.author === '山田太郎 / 田中花子 訳' && o.year === 1995 && o.price === 7150 && o.fields[0] === '化学', 'openBD の形を読む：' + o.author);
  // 実際の応答の形（2026-12-25 に確かめたもの）
  const real = U.fromOpenBD({summary: {title: '論理学概論 : 基礎と応用', volume: '', publisher: '架空書房', pubdate: '199503', author: 'Smith,RobertC 山本,一郎,1958-'}, onix: {DescriptiveDetail: {Contributor: [{ContributorRole: [], PersonName: {content: 'Smith, Robert C'}}, {ContributorRole: [], PersonName: {content: '山本, 一郎, 1958-'}}]}, ProductSupply: {SupplyDetail: {Price: [{PriceAmount: '2884 (税込)'}]}}}});
  ok(real.author === 'Robert C Smith / 山本一郎' && real.price === 2884 && real.year === 1995, '実際の openBD の著者と税込価格：' + real.author);
  ok(U.personName('ドゥルーズ, ジル, 1925-1995') === 'ジル・ドゥルーズ' && U.personName('山田太郎') === '山田太郎', '名前の形をそろえる');
  ok(K.people('Samuel G Green')[0] === K.people('S. Green')[0], '略した欧文名も同じ著者とみなす');
  const nv = U.fromOpenBD({summary: {title: '架空の新書 １１１９', volume: '１１１９', author: '山本 一郎／著'}, onix: {DescriptiveDetail: {Contributor: [{ContributorRole: ['A01'], PersonName: {content: '山本 一郎'}}]}}});
  ok(nv.title === '架空の新書' && nv.author === '山本一郎' && U.fromOpenBD({summary: {title: '架空の本. 上'}}).title === '架空の本 上', '新書の通し番号を書名に入れない。巻の表し方をそろえる');
  ok(['1536', '１１１９', '34-231-1', '34‐231‐1', 'な31-3', 'な 31-3', 'あ220-2', '青231-1', '231-1', 'A-12-3', 'も10'].every(U.serial), '新書・文庫の整理番号を見分ける');
  ok(!['', '上', '下', '1', '12', '第2巻', '第1-2巻', '1-2', '上巻', '前編', 'II', '別巻1', '巻1', '1(上)'].some(U.serial), '本当の巻は番号と間違えない');
  const vt = (title, volume) => U.fromOpenBD({summary: {title, volume}}).title;
  ok(vt('架空の反逆', '34-231-1') === '架空の反逆' && vt('架空の反逆 な31-3', 'な31-3') === '架空の反逆' && vt('架空の反逆', '下') === '架空の反逆 下' && vt('架空の反逆 上', '上') === '架空の反逆 上' && vt('架空の 2001', '2001') === '架空の', '整理番号を書名に入れず、巻は残す');
  const st = (title, volume, series, no, wrap = y => y) => U.fromOpenBD({summary: {title, volume}, onix: {DescriptiveDetail: {Collection: wrap({TitleDetail: {TitleElement: wrap({TitleElementLevel: '02', PartNumber: no, TitleText: {content: series}})}})}}}).title;
  ok(st('架空の合理性', '3', '架空講義集', '3') === '架空の合理性' && st('架空の合理性', 'B-1772', '架空ブックス', 'B-1772', y => [y]) === '架空の合理性', '叢書の何冊目かの番号を、書名の巻にしない');
  ok(st('架空物語 1', '648', '架空文庫', '648') === '架空物語 1' && st('架空物語', '3', '架空文庫', '') === '架空物語 3' && st('架空物語', '3', '架空物語', '3') === '架空物語 3' && st('架空物語 3', '3', '架空文庫', '3') === '架空物語 3', '本当の巻は残す');
  const dup = U.fromOpenBD({summary: {title: 'x'}, onix: {DescriptiveDetail: {Contributor: ['Green, Samuel, 1932-', '山本, 一郎', 'Green, Samuel, 1932-'].map(content => ({PersonName: {content}, ContributorRole: []}))}}});
  ok(dup.author === 'Samuel Green / 山本一郎', '同じ著者を二重に入れない');
  ok(U.fromOpenBD(null) === null && U.fromOpenBD({summary: {}}) === null, 'openBD にない本');
  const f = U.fill({title: '手で直した', price: null, fields: []}, {title: 'x', price: 100, fields: ['化学']});
  ok(f.title === '手で直した' && f.price === 100 && f.fields[0] === '化学', '空いた項目だけ埋める');

  // 関連書の絞り込みと、Open Library の書誌
  const Dv = await import('../js/discover.js');
  ok(Dv.writers('ジャン・スミス / 山本一郎 訳').join() === 'ジャン・スミス' && Dv.writers('A. Smith / B. Brown / C. White').length === 2 && Dv.writers('山本一郎 編').join() === '山本一郎', '訳者を除いた著者で探す');
  ok(Dv.work('論理学概論 上 第2版') === '論理学概論' && Dv.work('差異と反復. 上') === '差異と反復' && Dv.work('Critique of Pure Reason: Unified Edition') === 'Critique of Pure Reason' && Dv.work('論理') === '', '巻・版・副題を外した書名で探す');
  const X = (title, author, isbn) => ({title, author, isbn, isbns: [isbn], year: 2000, cover: ''}), own = [{title: 'Organic Synthesis', isbn: '9780306406157'}];
  const hit2 = Dv.sift('author', 'S. Green', [X('Space Novel', 'Henry S. Green Jr.', '1'), X('Workbook', 'Samuel G. Green', '2'), X('Workbook', 'Samuel Green', '3'), X('Organic synthesis', 'Samuel Green', '4'), X('Owned', 'S. Green', '9780306406157')], own);
  ok(hit2.map(x => x.isbn).join() === '2', '同姓の別人・重複・手元の本を除く');
  ok(Dv.sift('title', '論理学概論', [X('論理学概論 を読む', 'z', '5'), X('倫理学', 'z', '6')], []).length === 1, '書名を含む本だけ残す');
  const jp = U.fromOpenLibrary('9784999999019', {title: 'Ronrigaku gairon', authors: [{name: '山本一郎'}], publishers: [{name: 'Kakū'}], publish_date: 'Dec 26, 2003'});
  ok(jp.title === '' && jp.author === '山本一郎' && jp.publisher === '' && jp.year === 2003, '和書のローマ字の項目は使わない');
  ok(U.coverURL('http://books.google.com/x') === 'https://books.google.com/x' && U.coverURL('https://evil.example/x') === '' && U.coverURL('javascript:1') === '', '書影は決まった配信元だけ');
  finish();
})();
