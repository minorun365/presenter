#!/usr/bin/env node
/* 発表用HTML（present.py の書き出し）をヘッドレスの Chrome で開き、画面の通しの動きを検査する。
   NG の行だけを出し、無ければ OK を出す。

   見るもの
   - 一覧：最初に一覧が開く、上の帯が1枚だけ、横にはみ出さない
   - 操作画面：「1枚ずつ見る」「一覧」で行き来できる、上のパネルの部品どうしが重ならない、
     ノートの無いページでノート欄が出ない、下の帯のサムネイルの枠が切れない
   - 投影画面：窓の名前 pv-audience で開くと一覧へ飛ばない
   - 1画面の発表：「投影」でスライドだけの窓が開き、その窓の Enter で全画面を頼む。押した窓は全画面にしない
   - 窓が開けないとき：押した窓が全画面のスライドになり、← → で送れて、終えたら元の画面に戻る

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
    /* 列数の切り替え（2列｜3列）：広い画面では押すと列数が変わり、番号の札がページに付いていき、開き直しても覚えている。
       狭い画面（900px以下）では切り替えごと隠れる */
    const colState = () => f().evaluate((S) => {
      const slides = [...document.querySelectorAll(S)];
      const top = slides[0].getBoundingClientRect().top;
      const box = document.querySelector('#pv-ov .pv-ov-cols');
      const tag = document.querySelectorAll('.pv-num')[1]?.getBoundingClientRect();
      const s1 = slides[1].getBoundingClientRect();
      return { shown: !!box && getComputedStyle(box).display !== 'none', cols: slides.filter((s) => Math.abs(s.getBoundingClientRect().top - top) < 2).length,
        on: box ? [...box.querySelectorAll('button.on')].map((b) => b.dataset.cols).join() : '', tagGap: tag ? Math.round(Math.abs(tag.left - s1.left)) : -1 };
    }, SLIDES);
    const c0 = await colState();
    if (w0 > 900) {
      if (!c0.shown) ng.push(`${w}px 一覧: 列数の切り替えが出ない`);
      else if (c0.cols !== 3 || c0.on !== '3') ng.push(`${w}px 一覧: 最初が3列になっていない（${c0.cols}列・押された印 ${c0.on || 'なし'}）`);
      else {
        await f().evaluate(() => document.querySelector('#pv-ov .pv-ov-cols button[data-cols="2"]').click());
        await sleep(400);
        const c2 = await colState();
        if (c2.cols !== 2 || c2.on !== '2') ng.push(`${w}px 一覧: 「2列」を押しても2列にならない（${c2.cols}列・押された印 ${c2.on || 'なし'}）`);
        if (c2.tagGap > 2) ng.push(`${w}px 一覧: 2列にしたあと、ページ番号の札がページから ${c2.tagGap}px ずれる`);
        await p.reload({ waitUntil: 'load' });
        await sleep(2000);
        const cr = await colState();
        if (cr.cols !== 2) ng.push(`${w}px 一覧: 開き直すと2列を覚えていない（${cr.cols}列）`);
        await f().evaluate(() => document.querySelector('#pv-ov .pv-ov-cols button[data-cols="3"]').click());
        await sleep(400);
        const c3 = await colState();
        if (c3.cols !== 3 || c3.on !== '3') ng.push(`${w}px 一覧: 「3列」を押しても3列に戻らない（${c3.cols}列）`);
      }
    } else if (c0.shown) ng.push(`${w}px 一覧: 狭い画面なのに列数の切り替えが出る`);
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

  /* 1画面の発表：「投影」で、スライドだけの窓が画面いっぱいに開く。その窓で Enter（どのキーでも）を押すと、その窓だけが
     全画面になる。押した窓は全画面にせず、ほかのタブ（配信ツール・別のデモ）を持ったまま残す。
     押した窓そのものを全画面にしていた版は、配信ツールや別のデモのタブへ戻れなくなり、タブへ戻ると全画面のスライドが
     見えなくなった。その前の、別窓の投影画面＋手元の小窓の版は「どの窓で何を押すのか
     分からない」となったので、増やす窓はスライドの窓1枚だけにする。
     始める→送る→終えるの通しを見る。全画面にスライド以外（残り時間・番号の札・矢印・案内の帯）が出ないことも見る */
  for (const [mode, url] of MODES)
  for (const from of ['overview', 'presenter']) {
    const p = await browser.newPage();
    await p.setViewport({ width: 1440, height: 900 });
    await p.goto(url, { waitUntil: 'load' });
    await sleep(1500);
    const f = () => (mode === '枠の中' ? p.frames()[1] : p.mainFrame());
    const tag = `1画面の発表（${mode}・${from === 'overview' ? '一覧' : '操作画面'}から）`;
    if (from === 'presenter') { await f().evaluate(() => document.querySelector('.pv-ov-one')?.click()); await sleep(2000); }
    const state = (fr) => fr.evaluate(() => ({
      fs: !!document.fullscreenElement,
      stage: !!document.fullscreenElement && document.fullscreenElement === document.querySelector('.bespoke-marp-parent'),
      page: Math.max(0, [...document.querySelectorAll('.bespoke-marp-parent > svg.bespoke-marp-slide')].findIndex((s) => s.classList.contains('bespoke-marp-active'))) + 1,
      shown: [...document.querySelectorAll('.bespoke-marp-parent > svg.bespoke-marp-slide')].filter((s) => getComputedStyle(s).display !== 'none' && !s.classList.contains('pv-near')).length,
      near: (() => {
        const all = [...document.querySelectorAll('.bespoke-marp-parent > svg.bespoke-marp-slide')];
        const cur = all.findIndex((s) => s.classList.contains('bespoke-marp-active'));
        const z = (s) => Number(getComputedStyle(s).zIndex) || 0;
        const nb = all.map((s, i) => (s.classList.contains('pv-near') ? i : -1)).filter((i) => i >= 0);
        const want = [cur - 1, cur + 1].filter((i) => i >= 0 && i < all.length);
        const behind = nb.every((i) => getComputedStyle(all[i]).display !== 'none' && z(all[i]) < z(all[cur]));
        return { ok: nb.join() === want.join() && behind, got: nb.join(), want: want.join() };
      })(),
      fill: (() => { const r = document.querySelector('.bespoke-marp-parent > svg.bespoke-marp-active')?.getBoundingClientRect(); return !!r && (r.width >= innerWidth - 1 || r.height >= innerHeight - 1); })(),
      view: new URLSearchParams(location.search).get('view'),
      name: window.name,
    }));
    const opened = new Promise((res) => {
      const on = (t) => { if (t.type() === 'page') { browser.off('targetcreated', on); res(t); } };
      browser.on('targetcreated', on);
      setTimeout(() => { browser.off('targetcreated', on); res(null); }, 4000);
    });
    const btn = await f().$(from === 'overview' ? '#pv-ov .pv-ov-aud' : '#pv-head .pv-aud');
    await btn.click(); // 全画面は本物のクリック・キーの直後にしか許されないので、evaluate の click() では試せない
    const t = await opened;
    await sleep(1500);
    const own = await state(f());
    if (own.fs) ng.push(`${tag}: 押した窓が全画面になった（ほかのタブへ戻れなくなる）`);
    if (!t) { ng.push(`${tag}: 「投影」でスライドの窓が開かない`); await p.close(); continue; }
    const w = await t.page();
    await sleep(1200);
    const a0 = await state(w.mainFrame());
    if (a0.name !== 'pv-audience' || a0.view) ng.push(`${tag}: 開いた窓が投影画面になっていない（name=${a0.name} view=${a0.view}）`);
    // ヘッドレスの Chrome は別の窓を全画面にさせない（not granted）。ここでは、Enter でスライドの入れ物に全画面を頼むこと
    // （キー操作の直後＝全画面が許される瞬間に呼ぶこと）までを見る。全画面になってからの見え方は、下の「窓が開けないとき」で見る
    await w.evaluate(() => {
      window.__rfs = [];
      const o = Element.prototype.requestFullscreen;
      Element.prototype.requestFullscreen = function (...x) { window.__rfs.push({ el: this.className || this.tagName, act: navigator.userActivation.isActive }); return o.apply(this, x); };
    });
    await w.bringToFront();
    await w.keyboard.press('Enter');
    await sleep(600);
    const rfs = await w.evaluate(() => window.__rfs);
    if (!rfs.some((r) => String(r.el).split(' ').includes('bespoke-marp-parent') && r.act)) ng.push(`${tag}: スライドの窓で Enter を押しても、スライドの入れ物の全画面を頼まない（${JSON.stringify(rfs)}）`);
    const a1 = await state(w.mainFrame());
    await w.keyboard.press('ArrowRight'); await sleep(500);
    const a2 = await state(w.mainFrame());
    if (a2.page !== a1.page + 1) ng.push(`${tag}: スライドの窓で → を押しても送れない（${a1.page} → ${a2.page}）`);
    const after = await state(f());
    if (after.fs || after.view !== from) ng.push(`${tag}: 押した窓が元の画面のままでない（view=${after.view}）`);
    await w.close();
    await p.close();
  }
  /* 窓が開けないとき（ポップアップを止めている）：押した窓そのものを全画面のスライドにする。前後のページを裏で待たせる・
     スライド以外を出さない・マウスの矢印を消す、の作りは、スライドの窓で全画面にしたときも同じ present() を使う */
  for (const [mode, url] of MODES) {
    const p = await browser.newPage();
    await p.setViewport({ width: 1440, height: 900 });
    await p.goto(url, { waitUntil: 'load' });
    await sleep(1500);
    const f = () => (mode === '枠の中' ? p.frames()[1] : p.mainFrame());
    const tag = `窓が開けないときの投影（${mode}）`;
    await f().evaluate(() => { window.open = () => null; });
    const state = () => f().evaluate(() => ({
      fs: !!document.fullscreenElement && document.fullscreenElement === document.querySelector('.bespoke-marp-parent'),
      page: Math.max(0, [...document.querySelectorAll('.bespoke-marp-parent > svg.bespoke-marp-slide')].findIndex((s) => s.classList.contains('bespoke-marp-active'))) + 1,
      shown: [...document.querySelectorAll('.bespoke-marp-parent > svg.bespoke-marp-slide')].filter((s) => getComputedStyle(s).display !== 'none' && !s.classList.contains('pv-near')).length,
      near: (() => {
        const all = [...document.querySelectorAll('.bespoke-marp-parent > svg.bespoke-marp-slide')];
        const cur = all.findIndex((s) => s.classList.contains('bespoke-marp-active'));
        const z = (s) => Number(getComputedStyle(s).zIndex) || 0;
        const nb = all.map((s, i) => (s.classList.contains('pv-near') ? i : -1)).filter((i) => i >= 0);
        const want = [cur - 1, cur + 1].filter((i) => i >= 0 && i < all.length);
        const behind = nb.every((i) => getComputedStyle(all[i]).display !== 'none' && z(all[i]) < z(all[cur]));
        return { ok: nb.join() === want.join() && behind, got: nb.join(), want: want.join() };
      })(),
      fill: (() => { const r = document.querySelector('.bespoke-marp-parent > svg.bespoke-marp-active').getBoundingClientRect(); return r.width >= innerWidth - 1 || r.height >= innerHeight - 1; })(),
      view: new URLSearchParams(location.search).get('view'),
    }));
    await (await f().$('#pv-ov .pv-ov-aud')).click();
    await sleep(900);
    const a = await state();
    if (!a.fs) ng.push(`${tag}: 「投影」1回で全画面にならない`);
    else {
      if (a.shown !== 1 || !a.fill) ng.push(`${tag}: いまのページ1枚が画面いっぱいになっていない（表示 ${a.shown} 枚）`);
      if (!a.near.ok) ng.push(`${tag}: 前後のページが裏で待っていない（裏 ${a.near.got || 'なし'}、ほしいのは ${a.near.want}）`);
      const extra = await f().evaluate(() => {
        const el = document.fullscreenElement, act = el.querySelector(':scope > svg.bespoke-marp-active'), bad = new Set();
        for (const x of [2, innerWidth / 2, innerWidth - 3]) for (const y of [2, innerHeight / 2, innerHeight - 3]) {
          const t = document.elementFromPoint(x, y);
          if (t && t !== el && !act.contains(t)) bad.add(t.id || t.className || t.tagName);
        }
        const others = [...el.children].filter((c) => c !== act && !c.classList.contains('pv-near') && getComputedStyle(c).display !== 'none').map((c) => c.id || c.className || c.tagName);
        return [...bad, ...others];
      });
      if (extra.length) ng.push(`${tag}: 全画面にスライド以外が出ている（${extra.join('・')}）`);
      await sleep(2300);
      const cur = await f().evaluate(() => getComputedStyle(document.fullscreenElement).cursor);
      if (cur !== 'none') ng.push(`${tag}: 2秒たってもマウスの矢印が消えない（cursor=${cur}）`);
      await p.keyboard.press('ArrowRight'); await sleep(400);
      await p.keyboard.press('ArrowDown'); await sleep(400);
      const b = await state();
      if (b.page !== a.page + 2) ng.push(`${tag}: → と ↓ で2枚進まない（${a.page} → ${b.page}）`);
      if (!b.fs) ng.push(`${tag}: 送ったら全画面が解けた`);
      await f().evaluate(() => document.exitFullscreen()); await sleep(600);
      const c = await state();
      if (c.fs || c.view !== 'overview' || c.page !== b.page) ng.push(`${tag}: 終えたあと元の画面の同じページに戻らない（view=${c.view} ${c.page}枚目）`);
      if (c.near.got) ng.push(`${tag}: 全画面を出たのに、裏で待たせたページが残っている（${c.near.got}）`);
    }
    await p.close();
  }

  await browser.close();
  fs.rmSync(dir, { recursive: true, force: true });
  if (ng.length) { ng.forEach((l) => console.log('NG ' + l)); process.exit(1); }
  console.log('OK ' + path.basename(file));
})().catch((e) => { console.error(e); process.exit(1); });
