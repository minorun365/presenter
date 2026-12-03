#!/usr/bin/env node
/* 発表用HTML（present.py の書き出し）をヘッドレスの Chrome で開き、画面の通しの動きを検査する。
   NG の行だけを出し、無ければ OK を出す。

   見るもの
   - 一覧：最初に一覧が開く、上の帯が1枚だけ、横にはみ出さない
   - 操作画面：「1枚ずつ見る」「一覧」で行き来できる、上のパネルの部品どうしが重ならない、
     ノートの無いページでノート欄が出ない、下の帯のサムネイルの枠が切れない
   - 投影画面：窓の名前 pv-audience で開くと一覧へ飛ばない
   - 1画面の発表：「投影」1回で押した窓が全画面のスライドになり、← → で送れて、終えたら元の画面に戻る

   直接開いた形と、別のページの iframe に入れた形（ホスティング先の枠の中）の両方を、PC幅（1440）とスマホ幅（390）で見る。

   使い方: node test/check-present.js <present.html>
   Chrome の場所は環境変数 CHROME_PATH で指定できる。省くと macOS と Linux の定位置から探す。 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');
const puppeteer = require('puppeteer-core');

const file = path.resolve(process.argv[2] || '');
if (!process.argv[2] || !fs.existsSync(file)) { console.error('NG 発表用HTMLが見つかりません: ' + file); process.exit(1); }

const chrome = [
  process.env.CHROME_PATH,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
].find((p) => p && fs.existsSync(p));
if (!chrome) { console.error('NG Chrome が見つかりません。CHROME_PATH で場所を指定してください'); process.exit(1); }

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'check-present-'));
const wrap = path.join(dir, 'frame.html');
fs.writeFileSync(wrap, `<!doctype html><meta name=viewport content="width=device-width"><style>body{margin:0}iframe{border:0;width:100vw;height:100vh;display:block}</style><iframe src="${pathToFileURL(file)}"></iframe>`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const hit = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
const MODES = [['枠の中', pathToFileURL(wrap).href], ['直接', pathToFileURL(file).href + '?view=overview']];
const SLIDES = '.bespoke-marp-parent > svg.bespoke-marp-slide';

(async () => {
  const browser = await puppeteer.launch({ executablePath: chrome, headless: 'new', args: ['--allow-file-access-from-files', '--no-sandbox'] });
  const ng = [];

  // 一覧と操作画面の行き来、はみ出し、部品の重なり
  for (const [mode, url] of MODES)
  for (const [w0, h] of [[1440, 900], [390, 844]]) {
    const w = `${mode} ${w0}`;
    const p = await browser.newPage();
    await p.setViewport({ width: w0, height: h, isMobile: w0 < 600 });
    await p.goto(url, { waitUntil: 'load' });
    await sleep(2000);
    const f = () => (mode === '枠の中' ? p.frames()[1] : p.mainFrame());
    const boxes = (sels) => f().evaluate((sels) => sels.flatMap((s) => [...document.querySelectorAll(s)].map((e) => ({ s, ...e.getBoundingClientRect().toJSON() }))), sels);
    const overflow = async (label) => {
      const sw = await f().evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      if (sw > 0) ng.push(`${w}px ${label}: 横に ${sw}px はみ出す`);
    };
    const view = () => f().evaluate(() => new URLSearchParams(location.search).get('view'));
    if ((await view()) !== 'overview') ng.push(`${w}px 最初の画面が一覧になっていない（view=${await view()}）`);
    const n = await f().evaluate(() => document.querySelectorAll('.bespoke-marp-overview-header').length);
    if (n !== 1) ng.push(`${w}px 一覧の上の帯が ${n} 枚`);
    await overflow('一覧');
    // スクロールして上の帯の下へ潜ったページ番号が、帯を突き抜けて見えない
    const through = await f().evaluate(async () => {
      const bar = document.getElementById('pv-ov');
      const nums = [...document.querySelectorAll('.pv-num')];
      const t = nums[Math.min(nums.length - 1, 3)];
      if (!bar || !t) return 'ページ番号か帯が無い';
      const b = bar.getBoundingClientRect();
      const dy = t.getBoundingClientRect().top - (b.top + b.height / 2);
      const scrollers = [document.scrollingElement, document.querySelector('.bespoke-marp-parent')];
      for (const s of scrollers) s.scrollTop += dy;
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const r = t.getBoundingClientRect();
      t.style.pointerEvents = 'auto'; // 札は押せない作りなので、当たり判定を一時的に戻して重なり順を見る
      const top = document.elementFromPoint(r.left + r.width / 2, Math.max(r.top, b.top) + 1);
      t.style.pointerEvents = '';
      for (const s of scrollers) s.scrollTop = 0;
      if (r.bottom <= b.top || r.top >= b.bottom) return '番号を帯の下へ動かせなかった';
      return bar.contains(top) ? '' : `帯の下のページ番号「${t.textContent}」が帯の上に出る`;
    });
    if (through) ng.push(`${w}px 一覧: ${through}`);
    await f().evaluate(() => document.querySelector('.pv-ov-one')?.click());
    await sleep(2000);
    if ((await view()) !== 'presenter') ng.push(`${w}px 「1枚ずつ見る」で操作画面に移らない`);
    else {
      // 上のパネルの部品どうしが重ならず、横にはみ出さない
      const head = (await boxes(['.pv-clock', '#pv-head button', '.pv-wall'])).filter((b) => b.width > 0);
      for (let i = 0; i < head.length; i++) for (let j = i + 1; j < head.length; j++)
        if (hit(head[i], head[j])) ng.push(`${w}px 操作画面: ${head[i].s} と ${head[j].s} が重なる`);
      await overflow('操作画面');
      // ノート欄は、いまのスライドにノートがあるときだけ出る
      const nv = await f().evaluate((SLIDES) => {
        const box = document.querySelector('.bespoke-marp-presenter-note-container');
        const shown = !!box && getComputedStyle(box).display !== 'none';
        const i = [...document.querySelectorAll(SLIDES)].findIndex((s) => s.classList.contains('bespoke-marp-active'));
        const has = !!document.querySelector(`.bespoke-marp-note[data-index="${i}"]`)?.textContent.trim();
        return { shown, has, i };
      }, SLIDES);
      if (nv.shown !== nv.has) ng.push(`${w}px 操作画面: ${nv.i + 1}枚目はノートが${nv.has ? 'あるのに欄が出ない' : '無いのに空の欄が出る'}`);
      // 下の帯は横のあふれを隠すので、サムネイルの下に、いまのページの枠（3px）と影の逃げが要る
      const room = await f().evaluate(() => {
        const s = document.getElementById('pv-strip'), pic = s?.querySelector('.pv-pic');
        return s && pic ? s.getBoundingClientRect().bottom - pic.getBoundingClientRect().bottom : null;
      });
      if (room !== null && room < 12) ng.push(`${w}px 操作画面: 下の帯のサムネイルの下の逃げが ${room.toFixed(1)}px（12px 未満で枠と影が切れる）`);
      await f().evaluate(() => document.querySelector('.pv-list')?.click());
      await sleep(2000);
      if ((await view()) !== 'overview') ng.push(`${w}px 「一覧」で一覧に戻らない`);
    }
    await p.close();
  }

  // 投影画面は「投影」ボタンが窓の名前 pv-audience で開く（名前が無いと一覧へ飛ぶ）。同じ名前の窓で開いて確かめる
  {
    const p = await browser.newPage();
    await p.evaluateOnNewDocument(() => { window.name = 'pv-audience'; });
    await p.goto(pathToFileURL(file).href, { waitUntil: 'load' });
    await sleep(1000);
    if (await p.evaluate(() => new URLSearchParams(location.search).has('view'))) ng.push('投影画面: 窓の名前 pv-audience でも一覧へ飛んだ');
    await p.close();
  }

  /* 1画面の発表：「投影」1回で、押した窓そのものが全画面のスライドになる。窓を増やさず、← → で送れて、終えたら元の画面に戻る。
     部品ごとの動きではなく、始める→送る→終えるの通しを見る。全画面にスライド以外（残り時間・番号の札・矢印）が出ないことも見る */
  for (const [mode, url] of MODES)
  for (const from of ['overview', 'presenter']) {
    const p = await browser.newPage();
    await p.setViewport({ width: 1440, height: 900 });
    await p.goto(url, { waitUntil: 'load' });
    await sleep(1500);
    const f = () => (mode === '枠の中' ? p.frames()[1] : p.mainFrame());
    const tag = `1画面の発表（${mode}・${from === 'overview' ? '一覧' : '操作画面'}から）`;
    if (from === 'presenter') { await f().evaluate(() => document.querySelector('.pv-ov-one')?.click()); await sleep(2000); }
    const state = () => f().evaluate((SLIDES) => ({
      fs: !!document.fullscreenElement && document.fullscreenElement === document.querySelector('.bespoke-marp-parent'),
      page: Math.max(0, [...document.querySelectorAll(SLIDES)].findIndex((s) => s.classList.contains('bespoke-marp-active'))) + 1,
      shown: [...document.querySelectorAll(SLIDES)].filter((s) => getComputedStyle(s).display !== 'none' && !s.classList.contains('pv-near')).length,
      // 前後のページは、いまのページの真後ろで描き終えて待たせる（送ったときの切り替わりの遅れを抑えるため）。
      // 全画面の間は、いまのページの両隣だけが後ろ（z-index が小さい）にいること。全画面を出たら1枚も残さない
      near: (() => {
        const all = [...document.querySelectorAll(SLIDES)];
        const cur = all.findIndex((s) => s.classList.contains('bespoke-marp-active'));
        const z = (s) => Number(getComputedStyle(s).zIndex) || 0;
        const nb = all.map((s, i) => (s.classList.contains('pv-near') ? i : -1)).filter((i) => i >= 0);
        const want = [cur - 1, cur + 1].filter((i) => i >= 0 && i < all.length);
        const behind = nb.every((i) => getComputedStyle(all[i]).display !== 'none' && z(all[i]) < z(all[cur]));
        return { ok: nb.join() === want.join() && behind, got: nb.join(), want: want.join() };
      })(),
      fill: (() => { const r = document.querySelector('.bespoke-marp-parent > svg.bespoke-marp-active').getBoundingClientRect(); return r.width >= innerWidth - 1 || r.height >= innerHeight - 1; })(),
      view: new URLSearchParams(location.search).get('view'),
    }), SLIDES);
    const wins = (await browser.pages()).length;
    const btn = await f().$(from === 'overview' ? '#pv-ov .pv-ov-aud' : '#pv-head .pv-aud');
    if (!btn) { ng.push(`${tag}: 「投影」ボタンが無い`); await p.close(); continue; }
    await btn.click(); // 全画面は本物のクリックの直後にしか許されないので、evaluate の click() では試せない
    await sleep(900);
    const a = await state();
    if (!a.fs) ng.push(`${tag}: 「投影」1回で全画面にならない`);
    else {
      if ((await browser.pages()).length !== wins) ng.push(`${tag}: 窓が増えた`);
      if (a.shown !== 1 || !a.fill) ng.push(`${tag}: いまのページ1枚が画面いっぱいになっていない（表示 ${a.shown} 枚）`);
      if (!a.near.ok) ng.push(`${tag}: 前後のページが裏で待っていない（裏 ${a.near.got || 'なし'}、ほしいのは ${a.near.want}）`);
      // 全画面にはスライド以外を何も出さない。四隅・四辺・中央の9点が、いまのページか黒い地だけであること
      const extra = await f().evaluate(() => {
        const name = (n) => n.id || n.getAttribute('class') || n.tagName;
        const el = document.fullscreenElement, act = el.querySelector(':scope > svg.bespoke-marp-active'), bad = new Set();
        for (const x of [2, innerWidth / 2, innerWidth - 3]) for (const y of [2, innerHeight / 2, innerHeight - 3]) {
          const t = document.elementFromPoint(x, y);
          if (t && t !== el && !act.contains(t)) bad.add(name(t));
        }
        const others = [...el.children].filter((c) => c !== act && !c.classList.contains('pv-near') && getComputedStyle(c).display !== 'none').map(name);
        return [...bad, ...others];
      });
      if (extra.length) ng.push(`${tag}: 全画面にスライド以外が出ている（${extra.join('・')}）`);
      // マウスの矢印は、動かさなければ2秒で消える
      await sleep(2300);
      const cur = await f().evaluate(() => getComputedStyle(document.fullscreenElement).cursor);
      if (cur !== 'none') ng.push(`${tag}: 2秒たってもマウスの矢印が消えない（cursor=${cur}）`);
      await p.keyboard.press('ArrowRight'); await sleep(400);
      await p.keyboard.press('ArrowDown'); await sleep(400);
      const b = await state();
      if (b.page !== a.page + 2) ng.push(`${tag}: → と ↓ で2枚進まない（${a.page} → ${b.page}）`);
      if (!b.fs) ng.push(`${tag}: 送ったら全画面が解けた`);
      if (b.fs && !b.near.ok) ng.push(`${tag}: 送ったあと、前後のページが裏で待っていない（裏 ${b.near.got || 'なし'}、ほしいのは ${b.near.want}）`);
      await f().evaluate(() => document.exitFullscreen()); await sleep(600);
      const c = await state();
      if (c.fs || c.view !== from || c.page !== b.page) ng.push(`${tag}: 終えたあと元の画面の同じページに戻らない（view=${c.view} ${c.page}枚目）`);
      if (c.near.got) ng.push(`${tag}: 全画面を出たのに、裏で待たせたページが残っている（${c.near.got}）`);
    }
    await p.close();
  }

  await browser.close();
  fs.rmSync(dir, { recursive: true, force: true });
  if (ng.length) { ng.forEach((l) => console.log('NG ' + l)); process.exit(1); }
  console.log('OK ' + path.basename(file));
})().catch((e) => { console.error(e); process.exit(1); });
