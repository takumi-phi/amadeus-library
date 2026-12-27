import * as store from './store.js';
import * as backup from './backup.js';
import * as cam from './scanner.js';
import * as cloud from './sync.js';
import * as aws from './writing.js';
import {uid, after, normalizeSettings, normalizeBook, makeLink} from './schema.js';
import {VERSION, SPLASH, BRANCH, PAGE, FIELDS, FORMATS, OWNS, READS, WANT, RETRY_DAYS, SYNC} from './config.js';
import {toISBN13, parseSub, fieldOf} from './isbn.js';
import {TYPES, CHOICES, groupsOf, suggest, layout} from './links.js';
import {toCSV, planCSV} from './csv.js';
import {lookup, collect, lacking, fill, withTax} from './lookup.js';
import {discover} from './discover.js';

const $ = id => document.getElementById(id);
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const wait = ms => new Promise(r => setTimeout(r, ms));
const el = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; };
const status = (s, warn = false) => { $('status').textContent = s; $('status').className = 'status' + (warn ? ' warn' : ''); };
const options = (sel, list, value) => { sel.replaceChildren(...list.map(([v, t]) => new Option(t, v))); if (value != null) sel.value = value; };
const same = list => list.map(x => [x, x]);
const titleOf = b => b.title || '書名未入力（' + b.isbn + '）';
const bookHref = b => '#book/' + encodeURIComponent(b.id);
const yen = n => n.toLocaleString('ja-JP') + '円';

let cfg = normalizeSettings(null);

// Artifact では confirm() が使えないので、画面の中で確かめる
function ask(msg, yes = '削除') {
  $('askMsg').textContent = msg; $('askYes').textContent = yes;
  $('ask').returnValue = '';
  $('ask').showModal(); $('askNo').focus();
  return new Promise(r => $('ask').addEventListener('close', () => r($('ask').returnValue === 'yes'), {once: true}));
}
$('askYes').onclick = () => $('ask').close('yes');
$('askNo').onclick = () => $('ask').close('');

// ---- 画面切り替え ------------------------------------------------------
function show(name) {
  for (const s of document.querySelectorAll('.screen')) {
    const on = s.dataset.screen === name;
    if (on && s.hidden) { s.hidden = false; s.classList.remove('entering'); void s.offsetWidth; s.classList.add('entering'); scrollTo(0, name === 'shelf' ? shelfTop : 0); }
    else if (!on) s.hidden = true;
  }
  // 上端のメニューで、今いる画面を示す。本や1枚のカードを開いている間は、その親を示す
  const tab = name === 'book' || (name === 'edit' && arg) ? 'shelf' : name;
  for (const a of $('tabs').children) a.dataset.tab === tab ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current');
}
const RENDER = {shelf: renderShelf, menu() {}, scan: renderScan, book: renderBook, edit: renderEdit, network: renderNetwork, export: renderExport, config: renderConfig};
let screen = 'shelf', arg = '', routeSeq = 0, shelfTop = 0;
// 起動直後（ハッシュなし）は書架。遷移が重なったら最後の遷移だけを表示する
async function route() {
  const seq = ++routeSeq;
  const hash = location.hash, i = hash.indexOf('/'), name = hash.slice(1, i < 0 ? undefined : i);
  if (!document.querySelector('[data-screen=shelf]').hidden) shelfTop = scrollY;   // 本を見て戻ったとき、同じ位置から続ける
  arg = ''; try { arg = i < 0 ? '' : decodeURIComponent(hash.slice(i + 1)); } catch {}
  delete document.body.dataset.route;
  resetBranches();
  screen = Object.hasOwn(RENDER, name) ? name : 'shelf';
  if (screen !== 'scan') camOff();
  const found = await RENDER[screen](arg);
  if (seq !== routeSeq) return;
  if (found === false) { location.hash = '#'; return; }
  show(screen);
  if (screen === 'network') drawMap();
  if (screen === 'menu') $('branches').querySelector('.branch').focus({preventScroll: true});
  await renderAlert();
  if (seq === routeSeq) document.body.dataset.route = location.hash;   // 試験用：描画が終わった印
}

// ---- A-UI-02 Branch Resolve（Amadeus と同じ） ------------------------------
let resolving = false;
function resetBranches() {
  resolving = false;
  const b = $('branches'); b.classList.remove('resolving');
  for (const x of b.children) { x.classList.remove('chosen'); x.style.removeProperty('--dx'); x.style.removeProperty('--dy'); }
}
async function resolveBranch(btn) {
  if (resolving) return;                 // 連打・二重遷移を防ぐ
  resolving = true;
  const box = $('branches').getBoundingClientRect(), r = btn.getBoundingClientRect();
  if (!reduced.matches) {
    btn.style.setProperty('--dx', (box.left + box.width / 2 - (r.left + r.width / 2)) + 'px');
    btn.style.setProperty('--dy', (box.top + box.height / 2 - (r.top + r.height / 2)) + 'px');
  }
  btn.classList.add('chosen');
  $('branches').classList.add('resolving');
  await wait(reduced.matches ? 80 : BRANCH.fadeMs + 120);
  if (screen === 'menu') location.hash = '#' + btn.dataset.to;   // 待つ間に別の画面へ移っていたら何もしない
}
$('branches').addEventListener('click', e => { const b = e.target.closest('.branch'); if (b) resolveBranch(b); });
$('branches').addEventListener('keydown', e => {
  const list = [...$('branches').children], i = list.indexOf(document.activeElement);
  const step = {ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1}[e.key];
  if (i < 0 || !step || resolving) return;
  e.preventDefault(); list[(i + step + list.length) % list.length].focus();
});

// ---- 本の保存 -------------------------------------------------------------
// 登録と書誌の書き込みは1つずつ順に行い、毎回保存済みの内容から始める（連続で読んでも二重に登録しない）
let chain = Promise.resolve();
const inOrder = fn => (chain = chain.then(fn, fn));
const findISBN = async isbn => (await store.getAll('books')).find(b => b.isbn === isbn);
// ISBN で登録した本のIDは ISBN から作る。2台で同じ本を読んでも、統合したとき1冊になる
async function newId(isbn) { const id = 'isbn-' + isbn; return isbn && !await store.get('books', id) ? id : uid(); }
async function save(b) { const ok = await store.put('books', normalizeBook(b)); await backup.markChanged(); return ok; }
const patchBook = (id, patch) => inOrder(async () => { const b = await store.get('books', id); if (!b) return false; const n = fill(b, patch); if (JSON.stringify(n) === JSON.stringify(b)) return false; await save(n); return true; });

const apiKey = async () => await store.getMeta('apiKey') || '';
const noteCover = async (isbn, cover, error) => { if (cover || !error) { await store.setCache({['cover:' + isbn]: cover}); if (cover) covers.set(isbn, cover); } };
const NOFIND = '書誌が見つからない。書名を手で入れてください';
const noNet = () => window.claude ? 'この表示（Artifact）からは書誌を調べられない。書名は手で入れてください' : '書誌を調べられない。通信できるときに「書誌を調べて空欄を埋める」を押してください';

// ---- 自動で集める：書影と、空欄の多い本の書誌 -------------------------------------
// 起動時と取り込みの後に、まとめて調べる。見つからなかった本は30日おく。つながらなかった本は次の起動で調べ直す
const online = () => !window.claude && navigator.onLine !== false;
const fresh = c => c && Date.now() - c.at < RETRY_DAYS * 864e5;
let covers = new Map();
const loadCovers = async () => { covers = new Map([...await store.getCache()].filter(([k, c]) => k.startsWith('cover:') && c.value).map(([k, c]) => [k.slice(6), c.value])); };
function coverOf(b) {
  const box = el('span', null, 'cover'), u = covers.get(b.isbn) || b.cover;
  if (u) { const i = el('img'); i.alt = ''; i.loading = 'lazy'; i.decoding = 'async'; i.referrerPolicy = 'no-referrer'; i.onerror = () => i.remove(); i.src = u; box.append(i); }
  return box;
}
let gathering = null, again = false;
const gather = () => { if (gathering) again = true; return gathering ||= (async () => {
  if (!cfg.lookup || !online()) return;
  const [books, cache] = await Promise.all([store.getAll('books'), store.getCache()]);
  const need = books.filter(b => b.isbn && ((!cache.get('cover:' + b.isbn)?.value && !fresh(cache.get('cover:' + b.isbn))) || (lacking(b) && !fresh(cache.get('look:' + b.isbn)))));
  if (!need.length) return;
  const isbns = [...new Set(need.map(b => b.isbn))], {got, error} = await collect(isbns, await apiKey());
  let n = 0; const keep = {};
  for (const i of isbns) { const c = got.get(i).cover; if (c || !error.has(i)) keep['cover:' + i] = c; if (!error.has(i)) keep['look:' + i] = 1; }
  await store.setCache(keep); await loadCovers();
  for (const b of need) { const x = got.get(b.isbn).book; if (x && lacking(b) && await patchBook(b.id, x)) n++; }
  if (n) status(n + '冊の書誌を補いました');
  if (n || Object.values(keep).some(v => typeof v === 'string' && v)) await redraw();
})().catch(() => {}).finally(() => { gathering = null; if (again) { again = false; gather(); } }); };
// 画面を描き直す（入力中の編集画面には触れない）
async function redraw() {
  if (!['shelf', 'scan', 'book', 'network'].includes(screen)) return;
  if (await RENDER[screen](arg) === false) location.hash = '#'; else if (screen === 'network') drawMap();
}

// ---- SHELF ----------------------------------------------------------------
const mine = b => b.own !== '売却済' && b.own !== WANT;
const ANY = '', HAVE = '手元の本', norm = s => s.normalize('NFKC').toLowerCase();
options($('fOwn'), [[HAVE, HAVE], ...same([...OWNS, WANT]), [ANY, 'すべての所蔵状況']]);
options($('fField'), [[ANY, 'すべての分野'], ...same(FIELDS), ['-', '分野なし']]);
options($('fRead'), [[ANY, 'すべての読書状況'], ...same(READS), ['-', '未設定']]);
options($('fSort'), [['new', '登録の新しい順'], ['title', '書名順'], ['author', '著者順'], ['year', '出版年の新しい順'], ['links', '関連の多い順']]);
let limit = PAGE;
const matches = (b, words) => { const t = norm([b.title, b.author, b.publisher, b.isbn, b.note, b.edition].join(' ')); return words.every(w => t.includes(w)); };
const wordsOf = s => { const i = toISBN13(s); return i ? [i] : norm(s).split(/\s+/).filter(Boolean); };
function row(b, n, sub) {
  const li = el('li', null, mine(b) ? '' : 'gone'), a = el('a'); a.href = bookHref(b); li.dataset.id = b.id;
  const st = el('span', null, 'st');
  if (b.read) st.append(el('span', b.read, b.read === '読書中' ? 'now' : b.read === '読了' ? 'fin' : ''));
  if (b.own !== '所持') st.append(el('span', b.own));
  if (n) st.append(el('span', '関連 ' + n));
  a.append(coverOf(b), el('b', titleOf(b)), st, el('small', sub ?? ([b.author, b.publisher, b.year].filter(Boolean).join('・') || '著者・出版社は未入力')));
  li.append(a); return li;
}
async function data() {
  const [books, links] = await Promise.all([store.getAll('books'), store.getAll('links')]), byId = new Map(books.map(b => [b.id, b]));
  const live = links.filter(l => byId.has(l.a) && byId.has(l.b)), n = {};
  for (const l of live) { n[l.a] = (n[l.a] || 0) + 1; n[l.b] = (n[l.b] || 0) + 1; }
  return {books, links: live, byId, n};
}
async function renderShelf() {
  const {books, n} = await data(), own = $('fOwn').value, f = $('fField').value, r = $('fRead').value, words = wordsOf($('q').value);
  const list = books.filter(b => (own === ANY || (own === HAVE ? mine(b) : b.own === own)) && (f === ANY || (f === '-' ? !b.fields.length : b.fields.includes(f)))
    && (r === ANY || (r === '-' ? !b.read : b.read === r)) && matches(b, words));
  const ja = (x, y) => x && y ? x.localeCompare(y, 'ja') : !x - !y, late = (a, b) => b.created.localeCompare(a.created);
  list.sort({new: late, title: (a, b) => ja(a.title, b.title), author: (a, b) => ja(a.author, b.author) || ja(a.title, b.title), year: (a, b) => (b.year || 0) - (a.year || 0) || late(a, b), links: (a, b) => (n[b.id] || 0) - (n[a.id] || 0) || late(a, b)}[$('fSort').value]);
  const have = books.filter(mine).length;
  $('count').textContent = list.length === have && own === HAVE ? have + '冊' : list.length + '冊（手元に' + have + '冊）';
  $('books').replaceChildren(...list.slice(0, limit).map(b => row(b, n[b.id])));
  if (!list.length) $('books').append(el('li', books.length ? '条件に合う本はない。' : 'まだ本がない。裏表紙のバーコードを読むか、EXPORT から蔵書台帳のCSVを取り込む。', 'none'));
  $('more').hidden = list.length <= limit;
}
for (const id of ['q', 'fOwn', 'fField', 'fRead', 'fSort']) $(id).addEventListener('input', () => { limit = PAGE; renderShelf(); });
$('more').onclick = () => { limit += PAGE; renderShelf(); };

// ---- SCAN -----------------------------------------------------------------
const got = [];              // 今回読んだ本 {id, state}
const say = (s, warn = false) => { $('scanMsg').textContent = s; $('scanMsg').classList.toggle('error', warn); };
let flash = 0;
function hit() { $('finder').classList.add('hit'); clearTimeout(flash); flash = setTimeout(() => $('finder').classList.remove('hit'), 500); }
async function renderScan() {
  const {byId, n} = await data();
  const list = got.filter(g => byId.has(g.id));
  $('got').replaceChildren(...list.map(g => { const b = byId.get(g.id); return row(b, n[b.id], g.state || [b.author, b.publisher, b.price && yen(b.price)].filter(Boolean).join('・')); }));
  $('gotNone').hidden = !!list.length;
}
const refreshScan = () => screen === 'scan' ? renderScan() : null;
const subPatch = sub => { const s = sub && parseSub(sub); return s ? {price: withTax(s.base), fields: fieldOf(s.ccode)} : {}; };

// 読み取った ISBN を登録する。書誌を待たずに先に保存するので、電波がなくても続けて読める
async function register({isbn, sub}) {
  const r = await inOrder(async () => {
    const old = await findISBN(isbn);
    if (old?.own === WANT) { const book = {...old, own: '所持'}; await save(book); return {book, came: true}; }   // 探していた本が手に入った
    if (old) return {book: old, old: true};
    const book = normalizeBook({id: await newId(isbn), isbn, ...subPatch(sub)});
    await save(book);
    return {book};
  });
  const id = r.book.id;
  let g = got.find(g => g.id === id);
  if (r.old) {
    if (g?.fresh) { if (sub) { await patchBook(id, subPatch(sub)); await refreshScan(); } if (g.busy) return; }
    if (!sub || !g?.fresh) { hit(); if (cfg.sound) cam.beep(false); say('登録済み：' + titleOf(r.book)); }
    if (!g) { got.unshift({id, state: '登録済み'}); await refreshScan(); }
    return;
  }
  if (r.came) { hit(); if (cfg.sound) cam.beep(); say('未所持だった本を「所持」にした：' + titleOf(r.book)); if (g) got.splice(got.indexOf(g), 1); got.unshift({id, fresh: true, state: '未所持 → 所持'}); await patchBook(id, subPatch(sub)); return refreshScan(); }
  hit(); if (cfg.sound) cam.beep(); say('登録した：' + isbn);
  g = {id, fresh: true, busy: cfg.lookup, state: cfg.lookup ? '書誌を調べています…' : ''};
  const at = got.findIndex(x => x.id === id); if (at >= 0) got.splice(at, 1);   // 削除してから読み直した本
  got.unshift(g);
  await refreshScan(); await renderAlert();
  if (!cfg.lookup) return;
  const {found, cover, error} = await lookup(isbn, await apiKey());
  await noteCover(isbn, cover, error);
  if (found) await patchBook(id, found);
  g.busy = false; g.state = found ? '' : error ? noNet() : NOFIND;
  if (found && got[0] === g) say('登録した：' + found.title);
  await refreshScan();
}
function camOff() { cam.stop($('video')); $('finder').classList.remove('live'); $('camIdle').hidden = false; $('camStop').hidden = true; }
$('camGo').onclick = async () => {
  cam.unlock(); $('camGo').disabled = true; say('カメラを準備しています…');
  try {
    if (!navigator.mediaDevices?.getUserMedia) throw Error();
    if (await cam.start($('video'), register)) { $('finder').classList.add('live'); $('camIdle').hidden = true; $('camStop').hidden = false; say('裏表紙のバーコードを2段とも枠に入れる。'); }
  } catch (e) {
    camOff();
    say(e.name === 'NotAllowedError' ? 'カメラが許可されていない。「写真から読む」か ISBN の入力を使ってください。' : 'カメラを使えない。「写真から読む」か ISBN の入力を使ってください。', true);
  }
  $('camGo').disabled = false;
};
$('camStop').onclick = () => { camOff(); say('カメラを止めた。'); };
$('photo').onchange = async () => {
  const f = $('photo').files[0]; $('photo').value = '';
  if (!f) return;
  cam.unlock(); say('写真を読んでいます…');
  try {
    const {isbns, sub} = await cam.readPhoto(f);
    if (!isbns.length) return say('バーコードを読めなかった。近づけて、明るい所でまっすぐ撮り直してください。', true);
    for (const isbn of isbns) await register({isbn, sub});
  } catch { say('この写真を開けない。', true); }
};
$('isbnForm').onsubmit = e => {
  e.preventDefault(); cam.unlock();
  const isbn = toISBN13($('isbnIn').value);
  if (!isbn) return say('ISBN の数字が正しくない。10桁か13桁を確かめてください。', true);
  $('isbnIn').value = ''; register({isbn, sub: null});
};
document.addEventListener('visibilitychange', () => { if (document.hidden && screen === 'scan') camOff(); });

// ---- 本 -------------------------------------------------------------------
let book = null, linkable = [];
async function renderBook(id) {
  const {books, links, byId} = await data(), b = byId.get(id);
  if (!b) return false;
  if (book?.id !== id) { $('lFind').value = $('lNote').value = ''; $('linkHead').textContent = '関連を足す'; $('lType').value = 'quote:out'; }
  book = b;
  $('bCover').replaceChildren(coverOf(b)); $('bTitle').textContent = titleOf(b);
  $('bBy').textContent = [b.author, b.publisher, b.year && b.year + '年', b.edition].filter(Boolean).join('・');
  $('bRead').replaceChildren(...READS.map(r => { const x = el('button', r); x.setAttribute('aria-pressed', String(b.read === r)); x.dataset.v = r; return x; }));
  const info = [['ISBN', b.isbn], ['分野', b.fields.join('・')], ['形式', b.format], ['所蔵状況', b.own], ['定価', b.price && yen(b.price) + '（税込）'], ['購入価格', b.paid != null && yen(b.paid)], ['購入日', b.bought]];
  $('bInfo').replaceChildren(...info.filter(x => x[1]).flatMap(([k, v]) => [el('dt', k), el('dd', v)]));
  $('bNote').textContent = b.note; $('bNote').hidden = !b.note;
  $('bEdit').href = '#edit/' + encodeURIComponent(id); $('bLook').hidden = !b.isbn;
  const gs = groupsOf(id, links, byId);
  $('bLinks').replaceChildren(...gs.flatMap(([label, list]) => {
    const ul = el('ul', null, 'rels');
    for (const {link, book: o} of list) {
      const li = el('li'), a = el('a', titleOf(o), 'to'), x = el('button', '外す'); a.href = bookHref(o);
      a.append(el('small', [o.author, link.note].filter(Boolean).join('｜')));
      x.dataset.link = link.id; x.setAttribute('aria-label', '「' + titleOf(o) + '」との関連を外す');
      li.append(a, x); ul.append(li);
    }
    return [el('h3', label), ul];
  }));
  if (!gs.length) $('bLinks').append(el('p', 'まだ関連がない。', 'muted'));
  const sug = suggest(b, books, links);
  $('bSug').replaceChildren(...(sug.length ? [el('h3', '候補')] : []), ...(sug.length ? [(() => {
    const ul = el('ul', null, 'rels');
    for (const s of sug) { const li = el('li'), a = el('a', titleOf(s.book), 'to'), x = el('button', '選ぶ'); a.href = bookHref(s.book); a.append(el('small', s.why)); x.dataset.id = s.book.id; x.dataset.choice = s.choice; x.setAttribute('aria-label', '「' + titleOf(s.book) + '」を関連の相手に選ぶ'); li.append(a, x); ul.append(li); }
    return ul;
  })()] : []));
  await renderCards(b); renderFound(b, books);
  linkable = books.filter(x => x.id !== id).sort((x, y) => titleOf(x).localeCompare(titleOf(y), 'ja'));
  $('linkForm').hidden = !linkable.length;
  fillTargets();
}
// AWS に書いた引用・点検読書のカード（読むだけ）
async function renderCards(b) {
  const gs = b.title ? await aws.cardsOf(b.title) : [], n = gs.reduce((a, g) => a + g[1].length, 0);
  if (book !== b) return;
  $('bCards').replaceChildren(...(n ? [el('h2', 'AWS のカード ' + n + '枚')] : []), ...gs.flatMap(([t, list]) => {
    const ul = el('ul', null, 'cards');
    for (const c of list) { const li = el('li'); li.append(el('p', c.text)); if (c.locator) li.append(el('small', c.locator)); ul.append(li); }
    return [el('h3', t), ul];
  }));
}
// 手元にない関連書。結果は控えておき、30日は調べ直さない。著者名か書名を直したら調べ直す
let foundSeq = 0;
async function renderFound(b, books) {
  const seq = ++foundSeq, box = $('bFound'), key = 'found:' + b.id, about = b.author + '|' + b.title;
  if (box.dataset.id !== b.id) { box.replaceChildren(); box.dataset.id = b.id; }
  if (!cfg.discover || !(b.title || b.author)) return box.replaceChildren();
  let c = (await store.getCache()).get(key), groups = fresh(c) && c.value.about === about && c.value.key === !!await apiKey() ? c.value.groups : null;
  if (!groups) {
    if (!online()) return;
    if (seq === foundSeq && !box.childElementCount) box.replaceChildren(el('p', '手元にない関連書を探しています…', 'muted small'));
    try { const k = await apiKey(); groups = await discover(b, books, k); await store.setCache({[key]: {about, key: !!k, groups}}); }
    catch { if (seq === foundSeq) box.replaceChildren(el('p', '手元にない関連書を調べられなかった。次に開いたときに調べ直す。', 'muted small')); return; }
  }
  if (seq !== foundSeq) return;
  const own = new Set(books.map(x => x.isbn).filter(Boolean)), nodes = [];
  for (const g of groups) {
    const list = g.list.filter(x => !own.has(x.isbn)); if (!list.length) continue;
    const ul = el('ul', null, 'rels');
    for (const x of list) {
      const li = el('li'), t = el('div'), add = el('button', '加える'); add.setAttribute('aria-label', '「' + x.title + '」を未所持の本として加える');
      t.append(el('b', x.title), el('small', [x.author, x.publisher, x.year].filter(Boolean).join('・'))); add.onclick = () => want(b, x, g.kind, add); li.append(coverOf(x), t, add); ul.append(li);
    }
    nodes.push(el('h3', g.kind === 'author' ? '手元にない本：' + g.text + ' の著作' : '手元にない本：書名に「' + g.text + '」'), ul);
  }
  box.replaceChildren(...nodes, ...(nodes.length ? [el('p', '「加える」と、未所持の本として書架に入り、上の「関連を足す」の相手に選ばれる。', 'muted small')] : []));
}
async function want(b, x, kind, btn) {
  btn.disabled = true;
  const id = await inOrder(async () => { const old = await findISBN(x.isbn); if (old) return old.id; const n = {...normalizeBook({...x, id: await newId(x.isbn), own: WANT})}; await save(n); return n.id; });
  if (x.cover) await noteCover(x.isbn, x.cover, false);
  if (screen !== 'book' || book.id !== b.id) return;
  await renderBook(b.id); choose(id, kind === 'author' ? 'topic:out' : 'guide:in'); status('未所持の本として加えました'); await renderAlert();
}
function choose(id, choice) {
  $('lFind').value = ''; fillTargets(id); $('lType').value = choice;
  $('linkForm').scrollIntoView({block: 'center', behavior: reduced.matches ? 'auto' : 'smooth'}); $('lType').focus({preventScroll: true});
}
function fillTargets(want = $('lBook').value) {
  const words = wordsOf($('lFind').value), list = linkable.filter(b => matches(b, words));
  options($('lBook'), list.length ? list.map(b => [b.id, titleOf(b) + (b.author ? '｜' + b.author : '')]) : [['', '合う本がない']]);
  if (list.some(b => b.id === want)) $('lBook').value = want;
}
options($('lType'), CHOICES);
$('lFind').oninput = () => fillTargets();
$('bRead').onclick = async e => {
  const v = e.target.dataset.v; if (!v) return;
  const id = book.id;
  await inOrder(async () => { const b = await store.get('books', id); if (b) await save({...b, read: b.read === v ? '' : v}); });   // もう一度押すと未設定に戻す
  await renderBook(id); $('bRead').querySelector('[data-v="' + v + '"]')?.focus();
};
$('bSug').onclick = e => {
  const x = e.target.closest('button'); if (!x) return;
  choose(x.dataset.id, x.dataset.choice);
};
$('linkForm').onsubmit = async e => {
  e.preventDefault();
  const other = $('lBook').value, [type, dir] = $('lType').value.split(':');
  if (!other) { $('lFind').focus(); return; }
  const l = dir === 'in' ? makeLink(type, other, book.id, $('lNote').value.trim()) : makeLink(type, book.id, other, $('lNote').value.trim());
  const old = await store.get('links', l.id);
  await store.put('links', old ? {...old, note: l.note || old.note} : l); await backup.markChanged();
  $('lNote').value = $('lFind').value = '';
  status(old ? '同じ関連があるのでメモだけ直しました' : '関連付けました'); await renderBook(book.id); await renderAlert();
};
$('bLinks').onclick = async e => {
  const id = e.target.dataset.link; if (!id) return;
  if (!await ask('この関連を外しますか？\n本は残ります。', '外す')) return;
  await store.remove('links', id, after((await store.get('links', id))?.updated)); await backup.markChanged();
  status('関連を外しました'); await renderBook(book.id);
};
$('bLook').onclick = async () => {
  const {id, isbn} = book; status('書誌を調べています…'); $('bLook').disabled = true;
  const {found, cover, error} = await lookup(isbn, await apiKey());
  await noteCover(isbn, cover, error); $('bLook').disabled = false;
  if (!found) return status(error ? '書誌を調べられません' : '書誌が見つかりません', true);
  await patchBook(id, found); status('空いている項目を埋めました');
  if (screen === 'book' && book.id === id) await renderBook(id);
};
$('bDel').onclick = async () => {
  const b = book, ls = (await store.getAll('links')).filter(l => l.a === b.id || l.b === b.id);
  if (!await ask('「' + titleOf(b) + '」を削除しますか？' + (ls.length ? '\n関連 ' + ls.length + '件も消えます。' : '') + '\n手放した本は、所蔵状況を「売却済」にすると記録が残ります。')) return;
  const t = after(b.updated, ...ls.map(l => l.updated));
  await store.removeMany('links', Object.fromEntries(ls.map(l => [l.id, t])));
  await store.remove('books', b.id, t); await backup.markChanged();
  status('削除しました'); location.hash = '#';
};

// ---- 登録・編集 -------------------------------------------------------------
const TEXT = ['title', 'author', 'publisher', 'edition', 'note'], NUMS = {year: '出版年', price: '定価', paid: '購入価格'};
let editing = null;
options($('e-format'), same(FORMATS)); options($('e-own'), same([...OWNS, WANT])); options($('e-read'), [['', '未設定'], ...same(READS)]);
$('e-fields').append(...FIELDS.map(f => { const l = el('label', null, 'chk'), i = el('input'); i.type = 'checkbox'; i.value = f; l.append(i, f); return l; }));
function putForm(b) {
  for (const k of [...TEXT, 'isbn', 'format', 'own', 'read', 'bought']) $('e-' + k).value = b[k] ?? '';
  for (const k of Object.keys(NUMS)) $('e-' + k).value = b[k] ?? '';
  for (const i of $('e-fields').querySelectorAll('input')) i.checked = b.fields.includes(i.value);
}
// 画面の内容。数が読めないときは err に理由を入れる
function getForm() {
  const b = {fields: [...$('e-fields').querySelectorAll('input:checked')].map(i => i.value)}; let err = '';
  for (const k of [...TEXT, 'isbn', 'format', 'own', 'read', 'bought']) b[k] = $('e-' + k).value.trim();
  for (const [k, name] of Object.entries(NUMS)) { const v = $('e-' + k).value.normalize('NFKC').replace(/[,¥円年\s]/g, ''); b[k] = v ? +v : null; if (v && !/^\d+$/.test(v)) err ||= name + 'は数字で入れてください。'; }
  if (b.isbn) { const i = toISBN13(b.isbn); if (i) b.isbn = i; else err ||= 'ISBN の数字が正しくない。10桁か13桁を確かめてください。'; }
  if (!b.title && !b.isbn) err ||= '書名か ISBN を入れてください。';
  return {b, err};
}
const editErr = s => { $('eErr').textContent = s; $('eErr').hidden = !s; };
async function renderEdit(id) {
  editing = id ? await store.get('books', id) : null;
  if (id && !editing) return false;
  $('eHead').textContent = id ? 'EDIT' : 'ADD'; $('eBack').href = id ? bookHref(editing) : '#menu'; editErr('');
  putForm(editing || {fields: [], format: '紙', own: '所持'});
}
$('eLook').onclick = async () => {
  const isbn = toISBN13($('e-isbn').value);
  if (!isbn) return editErr('ISBN の数字が正しくない。10桁か13桁を確かめてください。');
  editErr(''); status('書誌を調べています…'); const was = routeSeq;
  const {found, error} = await lookup(isbn, await apiKey());
  if (was !== routeSeq) return;
  if (!found) return status(error ? '書誌を調べられません' : '書誌が見つかりません', true);
  putForm(fill(getForm().b, found)); status('空いている項目を埋めました');
};
$('editForm').onsubmit = async e => {
  e.preventDefault();
  const {b, err} = getForm(); editErr(err);
  if (err) return;
  const dup = b.isbn && (await store.getAll('books')).find(x => x.isbn === b.isbn && x.id !== editing?.id);
  if (dup && !await ask('同じ ISBN の「' + titleOf(dup) + '」が登録済みです。\n2冊目として保存しますか？', '保存')) return;
  const id = editing?.id;
  const saved = await inOrder(async () => { const old = id ? await store.get('books', id) : null, n = {...(old || {id: id || await newId(b.isbn)}), ...b}; await save(n); return n; });
  status('保存しました'); location.hash = bookHref(saved); gather();
};

// ---- NETWORK --------------------------------------------------------------
const NS = 'http://www.w3.org/2000/svg';
const svg = (tag, at, text) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(at)) e.setAttribute(k, v); if (text != null) e.textContent = text; return e; };
// 名札は2行まで。全角を1、半角を0.55として数える
function lines(s, max = 11) {
  const size = t => [...t].reduce((a, c) => a + (/[ -~｡-ﾟ]/.test(c) ? .55 : 1), 0), out = [''];
  // 欧文は語の切れ目で、和文は1字ずつ折る。1行に入らない長い語だけは途中で切る
  for (const w of s.match(/[!-~]+ ?|[^!-~]/g) || []) for (const c of size(w.trimEnd()) > max ? w : [w]) {
    if (size((out[out.length - 1] + c).trimEnd()) > max) {
      if (out.length === 2) { let t = out[1].trimEnd(); while (size(t) > max - 1) t = t.slice(0, -1); out[1] = t + '…'; return out; }
      out.push('');
    }
    out[out.length - 1] += c;
  }
  return out;
}
options($('nType'), [['', 'すべての関連'], ...Object.entries(TYPES).map(([k, t]) => [k, t.name])]);
let net = null, drawn = 0;
async function renderNetwork() {
  const {links, byId} = await data(), type = $('nType').value, ls = links.filter(l => !type || l.type === type).sort((a, b) => a.created.localeCompare(b.created));
  net = {ls, byId, ids: [...new Set(ls.flatMap(l => [l.a, l.b]))]}; drawn = 0;
  $('nInfo').textContent = ls.length ? '本 ' + net.ids.length + '冊・関連 ' + ls.length + '件' : type ? 'この種類の関連はない。' : 'まだ関連がない。本の画面の「関連を足す」でつなぐと、ここに図ができる。';
  $('nList').replaceChildren(...ls.map(l => {
    const li = el('li'), a = el('a', titleOf(byId.get(l.a))), b = el('a', titleOf(byId.get(l.b))), t = TYPES[l.type]; a.href = bookHref(byId.get(l.a)); b.href = bookHref(byId.get(l.b));
    li.append(a, el('span', t.dir ? '─ ' + t.name + ' →' : '─ ' + t.name + ' ─'), b); if (l.note) li.append(el('small', l.note, 'muted')); return li;
  }));
}
function drawMap() {
  const W = $('map').clientWidth; if (!net || !W || W === drawn) return;
  drawn = W; $('map').replaceChildren(); if (!net.ls.length) return;
  const {width, height, at} = layout(net.ids, net.ls.map(l => [l.a, l.b]), W), s = svg('svg', {viewBox: `0 0 ${width} ${height}`, role: 'group', 'aria-label': '関連の図。同じ内容を下に一覧で示す'});
  const HW = 15, HH = 21;           // 表紙の幅と高さの半分
  for (const l of net.ls) {
    const p = at.get(l.a), q = at.get(l.b), d = Math.hypot(q.x - p.x, q.y - p.y) || 1, ux = (q.x - p.x) / d, uy = (q.y - p.y) / d;
    s.append(svg('path', {class: 'e', d: `M${p.x} ${p.y}L${q.x} ${q.y}`}));
    if (TYPES[l.type].dir) { const out = Math.min(HW / (Math.abs(ux) || 1e-6), HH / (Math.abs(uy) || 1e-6)) + 3, x = q.x - ux * out, y = q.y - uy * out; s.append(svg('path', {class: 'tip', d: `M${x} ${y}L${x - ux * 10 - uy * 4.5} ${y - uy * 10 + ux * 4.5}L${x - ux * 10 + uy * 4.5} ${y - uy * 10 - ux * 4.5}Z`})); }
  }
  for (const id of net.ids) {
    const b = net.byId.get(id), {x, y} = at.get(id), a = svg('a', {href: bookHref(b), 'aria-label': titleOf(b) + (b.own === WANT ? '（未所持）' : ''), class: b.own === WANT ? 'want' : ''}), u = covers.get(b.isbn);
    a.append(svg('rect', {class: 'hitbox', x: x - 60, y: y - HH, width: 120, height: 80}), svg('rect', {class: 'bk', x: x - HW, y: y - HH, width: HW * 2, height: HH * 2}));
    if (u) { const i = svg('image', {x: x - HW, y: y - HH, width: HW * 2, height: HH * 2}); i.addEventListener('error', () => i.remove()); i.setAttribute('href', u); a.append(i); }
    a.append(...lines(titleOf(b)).map((t, i) => svg('text', {x, y: y + HH + 16 + i * 16}, t)));
    s.append(a);
  }
  $('map').append(s);
}
$('nType').onchange = async () => { await renderNetwork(); drawMap(); };
addEventListener('resize', () => { if (screen === 'network') drawMap(); });

// ---- EXPORT ----------------------------------------------------------------
async function renderExport() {
  const s = await backup.backupState();
  $('backupState').textContent = s.last ? '最終バックアップ：' + new Date(s.last).toLocaleString('ja-JP') + (s.dirty ? '（その後に変更あり）' : '') : 'まだバックアップしていません。';
}
$('json').onclick = async () => { const ok = await backup.exportJSON(); status(ok ? 'バックアップを書き出しました' : 'バックアップを保存できませんでした', !ok); await renderExport(); await renderAlert(); };
$('csv').onclick = async () => { const ok = await backup.download(toCSV((await store.getAll('books')).filter(b => b.own !== WANT).sort((a, b) => a.created.localeCompare(b.created))), 'amadeus-library-' + backup.stamp() + '.csv', 'text/csv;charset=utf-8'); status(ok ? 'CSVを書き出しました' : 'CSVを保存できませんでした', !ok); };
let plan = null;             // 取り込みを実行する関数
const endRestore = () => { plan = null; $('restorePlan').hidden = true; $('restoreFile').value = ''; };
$('restoreFile').onchange = async () => {
  const f = $('restoreFile').files[0];
  if (!f) return;
  try {
    const text = await f.text();
    if (/^\uFEFF?\s*\{/.test(text)) {
      const p = await backup.planImport(text), sum = k => Object.values(p.stores).reduce((a, x) => a + x[k], 0);
      $('restoreMsg').textContent = '追加 ' + sum('added') + '件・更新 ' + sum('updated') + '件・削除 ' + sum('removed') + '件' + (p.bad ? '・読めない記録 ' + p.bad + '件' : '') + '。この端末の新しい記録は残る。';
      plan = () => backup.applyImport(p);
    } else {
      const p = planCSV(text, await store.getAll('books'));
      $('restoreMsg').textContent = '追加 ' + p.add.length + '冊・登録済みで飛ばす ' + p.skip + '冊' + (p.bad ? '・書名のない行 ' + p.bad : '') + '。いまある本は変えない。';
      plan = () => inOrder(async () => { for (const b of p.add) if (!b.isbn || !await findISBN(b.isbn)) await save({...b, id: await newId(b.isbn)}); });
    }
    $('restorePlan').hidden = false;
  } catch (e) { endRestore(); status('読み込めません：' + e.message, true); }
};
$('restoreGo').onclick = async () => { if (!plan) return; const go = plan; endRestore(); await go(); status('取り込みました'); gather(); await renderExport(); await renderAlert(); };
$('restoreCancel').onclick = endRestore;

// ---- 設定 ---------------------------------------------------------------
async function renderConfig() {
  for (const i of document.querySelectorAll('[data-k]')) i.checked = cfg[i.dataset.k];
  $('apiKey').value = await apiKey();
  await renderSync();
  $('setStorage').textContent = store.storageOK ? 'この端末のブラウザ内（IndexedDB）' : '使えません（一時保存のみ）';
  $('setPersist').textContent = await navigator.storage?.persisted?.().catch(() => false) ? '許可済み（自動削除されにくい）' : '未許可（ホーム画面に追加すると通りやすい）';
  $('setVer').textContent = VERSION;
}
document.querySelector('[data-screen=config]').addEventListener('change', async e => {
  if (e.target.id === 'apiKey') await store.setMeta('apiKey', e.target.value.trim());
  else if (e.target.dataset.k) { cfg = normalizeSettings({...cfg, [e.target.dataset.k]: e.target.checked}); await store.setMeta('settings', cfg); if (e.target.checked) gather(); }
  else return;
  status('設定を保存しました');
});

// ---- 端末の同期 ------------------------------------------------------------
// 起動時・前面に戻ったとき・通信が戻ったとき・記録を変えた少し後・開いている間は5分ごと
async function renderSync() {
  const c = await cloud.getConf(), s = await cloud.getState(), at = s.at ? '最終同期：' + new Date(s.at).toLocaleString('ja-JP') : 'まだ同期していない';
  $('syncForm').hidden = !!c; $('syncOn').hidden = !c;
  $('syncInfo').textContent = window.claude ? 'この画面では外部と通信できない。' : !c ? 'つないでいない。記録はこの端末だけにある。' : c.repo + '。' + at + (s.message ? '。' + s.message + '。' : '');
  await renderAws();
  if (!c && !$('syncRepo').value && location.hostname.endsWith('.github.io')) $('syncRepo').value = location.hostname.split('.')[0] + '/amadeus-data';
}
async function renderAws(msg = '') {
  const c = await cloud.getConf(), w = await aws.getLink();
  $('awsBox').hidden = !c; if (!c) return;
  $('awsForm').hidden = !!w; $('awsOn').hidden = !w;
  $('awsInfo').textContent = w ? w.repo + ' を読んでいる。' + (w.error ? w.error + '。' : '') : msg || 'つなぐと、本の画面に、その本から引いた引用と点検読書のカードが出る。AWS の原稿は読むだけで、書き換えない。';
  if (!w && !$('awsRepo').value) $('awsRepo').value = aws.guess(c);
}
const awsNow = async () => { if (online() && await aws.refresh() && screen === 'book') await renderCards(book); };
$('awsForm').onsubmit = async e => {
  e.preventDefault(); const btn = $('awsForm').querySelector('button'); btn.disabled = true; status('AWS の保存先を確かめています…');
  try { await aws.connect($('awsRepo').value); await renderAws(); status('AWS とつなぎました'); }
  catch (x) { await renderAws(x.message + '。'); status('つなげません：' + x.message, true); }
  btn.disabled = false;
};
$('awsNow').onclick = async () => { $('awsNow').disabled = true; try { await aws.refresh(true); status('AWS のカードを読み直しました'); } catch (x) { status('読めません：' + x.message, true); } await renderAws(); $('awsNow').disabled = false; };
$('awsOff').onclick = async () => { await aws.disconnect(); await renderAws(); status('AWS とのつながりを解除しました'); };
let syncTimer = 0;
async function syncNow(tell = false) {
  clearTimeout(syncTimer); syncTimer = 0;
  if (window.claude || !await cloud.getConf()) return;
  if (!online()) { if (tell) status('オフラインです。つながったときに同期します', true); return; }
  const r = await cloud.sync(inOrder); awsNow().catch(() => {});
  if (r.changed) { status('ほかの端末の変更を取り込みました（' + r.changed + '件）'); if (!(screen === 'book' && $('linkForm').contains(document.activeElement))) await redraw(); gather(); }
  else if (tell) status(r.state === 'ok' ? '同期しました' : '同期できません：' + r.message, r.state !== 'ok');
  if (screen === 'config') await renderSync();
  await renderAlert();
}
addEventListener('amadeus:changed', () => { clearTimeout(syncTimer); syncTimer = setTimeout(syncNow, SYNC.wait); });
addEventListener('online', () => syncNow());
document.addEventListener('visibilitychange', () => { if (!document.hidden || syncTimer) syncNow(); });   // 隠れるときは、まだ送っていない変更だけ送る
setInterval(() => { if (!document.hidden) syncNow(); }, SYNC.every);
$('syncForm').onsubmit = async e => {
  e.preventDefault(); const btn = $('syncForm').querySelector('button'); btn.disabled = true; status('保存先を確かめています…');
  try { await cloud.connect($('syncRepo').value, $('syncToken').value); $('syncToken').value = ''; await renderSync(); await syncNow(true); }
  catch (x) { status('つなげません：' + x.message, true); }
  btn.disabled = false;
};
$('syncNow').onclick = async () => { $('syncNow').disabled = true; status('同期しています…'); await syncNow(true); $('syncNow').disabled = false; };
$('syncOff').onclick = async () => { if (!await ask('この端末の同期をやめますか？\n記録は、この端末にも保存先にも残ります。', 'やめる')) return; await aws.disconnect(); await cloud.disconnect(); await renderSync(); await renderAlert(); status('同期をやめました'); };

// ---- 警告 ---------------------------------------------------------------
async function renderAlert() {
  const msgs = [];
  if (!store.storageOK) msgs.push('端末内に保存できません。ページを閉じる前に「EXPORT」からJSONバックアップを出力してください。');
  else {
    const c = await cloud.getConf(), y = await cloud.getState(), synced = c && y.state !== 'error' && y.at && Date.now() - Date.parse(y.at) < 7 * 864e5;
    if (c && y.state === 'error') msgs.push('同期が止まっています：' + y.message + '。「SET」で確かめてください。');
    const s = await backup.backupState(), n = (await store.getAll('books')).length;
    // 使い始めの1冊目から急かさない。10冊たまったら最初のバックアップを促す
    if (s.warn && !synced && (s.last || n >= 10)) msgs.push(s.last ? s.days + '日以上バックアップしていません。「EXPORT」からJSONバックアップを出力してください。' : 'まだJSONバックアップがありません。ブラウザのデータが消えると復元できません。');
  }
  $('alert').textContent = msgs.join(' ');
  $('alert').hidden = !msgs.length;
}

// 別のタブで変わったら読み直す（編集中の入力は消さない）
store.onChange(async m => {
  if (m.meta === 'settings') cfg = normalizeSettings(await store.getMeta('settings'));
  if (m.store) await redraw();
});

// ---- A-UI-01 起動演出（?splash=1 で必ず表示） ------------------------------
const SPLASH_SEEN = 'amadeus-library.splashShown';
async function splash() {
  const force = new URLSearchParams(location.search).has('splash');
  let seen = false; try { seen = sessionStorage.getItem(SPLASH_SEEN) === '1'; } catch {}
  if (!force && (!SPLASH.enabled || (SPLASH.oncePerLaunch && seen))) return;
  try { sessionStorage.setItem(SPLASH_SEEN, '1'); } catch {}
  const s = $('splash'); s.hidden = false;
  let skip;
  const skipped = new Promise(r => { skip = r; });
  s.addEventListener('pointerdown', skip, {once: true});
  addEventListener('keydown', skip, {once: true});
  await Promise.race([wait(reduced.matches ? 400 : SPLASH.ms), skipped]);
  removeEventListener('keydown', skip);
  s.classList.add('out'); await wait(reduced.matches ? 0 : 350); s.hidden = true;
}

// ---- 起動 ---------------------------------------------------------------
document.documentElement.style.setProperty('--fade', BRANCH.fadeMs + 'ms');
document.documentElement.style.setProperty('--enter', BRANCH.enterMs + 'ms');
document.documentElement.style.setProperty('--scale', BRANCH.scale);
addEventListener('hashchange', route);

await store.open();
cfg = normalizeSettings(await store.getMeta('settings'));
await loadCovers();
if (!store.storageOK) status('端末内保存を確認できません。一時保存のみです', true);
if ('serviceWorker' in navigator && location.protocol !== 'file:' && !window.claude) navigator.serviceWorker.register('sw.js').catch(() => {});
await Promise.all([splash(), route()]);
syncNow().catch(() => {}).finally(gather);   // 先にほかの端末の新しい記録を受け取ってから、空欄を補う
addEventListener('online', gather);
