#!/usr/bin/env node
/* スマホ（指で操作する小さい画面）での見え方と動きを、ヘッドレスの Chrome で端末の大きさを真似て検査する。
   NG の行だけを出し、無ければ OK を出す。

   見るもの
   - 1枚ずつ見る画面（縦持ち）：上のパネルの部品が互いに重ならず、パネルの外へ出ない（開始前・話している最中・一時停止中）。
     今のページが画面の幅の9割以上で、パネル・送りボタンと重ならない。前後のページの帯が画面の横にはみ出さない
   - 1枚ずつ見る画面（横持ち）：今のページが画面の高さの7割以上で、送りボタンと重ならない。帯は出さない
   - 投影：押すとスライドだけが画面いっぱいに出る（縦持ちは90度回して出す）。タップ（左3割で前へ、それ以外で次へ）と
     横スワイプで送れ、隠れた「投影を終える」の位置を押すと送らずにボタンだけが出て、それで元の画面へ戻る。一覧から投影したときは、2回続けて押しても1枚ずつの画面へ移らない
   - PC の細い窓（指で操作しない）：スマホの並びにしない

   使い方: node test/check-phone.cjs <present.html>
   Chrome の場所は環境変数 CHROME_PATH で指定できる。省くと macOS と Linux の定位置から探す。 */
const fs = require('fs');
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
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const url = (view, page) => pathToFileURL(file).href + (view ? '?view=' + view : '') + '#' + page;

(async () => {
  const browser = await puppeteer.launch({ executablePath: chrome, headless: 'new', args: ['--allow-file-access-from-files', '--no-sandbox'] });
  const ng = [];
  const open = async (w, h, view, { touch = true } = {}) => {
    const page = await browser.newPage();
    page.on('pageerror', (e) => ng.push(`${w}x${h} ${view}: スクリプトのエラー ${e.message}`));
    await page.setViewport({ width: w, height: h, deviceScaleFactor: 1, isMobile: touch, hasTouch: touch });
    await page.goto(url(view, 3));
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await sleep(900);
    return page;
  };
  const cur = (page) => page.evaluate(() => [...document.querySelectorAll('.bespoke-marp-parent > svg.bespoke-marp-slide')].findIndex((s) => s.classList.contains('bespoke-marp-active')) + 1);

  // パネルの部品：見えているものどうしが重ならず、パネルの内側に収まる
  const headLayout = (page) => page.evaluate(() => {
    const head = document.getElementById('pv-head').getBoundingClientRect();
    const sel = ['.pv-clock', '.pv-go', '.pv-reset', '.pv-aud', '.pv-list', '.pv-map'];
    const rs = sel.map((s) => [s, document.querySelector('#pv-head ' + s)]).filter(([, el]) => el && el.offsetParent).map(([s, el]) => [s, el.getBoundingClientRect()]);
    const bad = [];
    for (const [s, r] of rs) if (r.left < head.left - 0.5 || r.right > head.right + 0.5) bad.push(`${s} がパネルの外へ出ている`);
    for (let i = 0; i < rs.length; i++) for (let j = i + 1; j < rs.length; j++) {
      const [a, ra] = rs[i], [b, rb] = rs[j];
      if (ra.left < rb.right - 0.5 && rb.left < ra.right - 0.5 && ra.top < rb.bottom - 0.5 && rb.top < ra.bottom - 0.5) bad.push(`${a} と ${b} が重なる`);
    }
    if (head.right > innerWidth + 0.5 || head.left < -0.5) bad.push('パネルが画面の横にはみ出す');
    return bad;
  });
  const overlap = (a, b) => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;

  // ── 1枚ずつ見る画面（縦持ち） ──
  for (const [w, h] of [[390, 844], [375, 667]]) {
    const page = await open(w, h, 'presenter');
    const tag = `縦持ち ${w}x${h}`;
    if (!(await page.evaluate(() => document.body.classList.contains('pv-phone')))) ng.push(`${tag}: スマホの並びになっていない`);
    for (const b of await headLayout(page)) ng.push(`${tag} 開始前: ${b}`);
    await page.click('.pv-go'); await sleep(300);
    for (const b of await headLayout(page)) ng.push(`${tag} 話している最中: ${b}`);
    await page.click('.pv-go'); await sleep(300);
    if (await page.$eval('.pv-reset', (el) => el.hidden)) ng.push(`${tag}: 一時停止してもリセットが出ない`);
    for (const b of await headLayout(page)) ng.push(`${tag} 一時停止中: ${b}`);
    const L = await page.evaluate(() => {
      const r = (el) => el.getBoundingClientRect().toJSON();
      const slide = document.querySelector('.bespoke-marp-parent > svg.bespoke-marp-active');
      const box = slide.getBoundingClientRect();
      const vb = slide.viewBox.baseVal;
      // svg の中で実際にスライドが描かれる範囲（縦横比を保って収まった部分）
      const s = Math.min(box.width / vb.width, box.height / vb.height);
      const sw = vb.width * s, sh = vb.height * s;
      const ink = { left: box.left + (box.width - sw) / 2, right: box.left + (box.width + sw) / 2, top: box.top + (box.height - sh) / 2, bottom: box.top + (box.height + sh) / 2, width: sw };
      const thumbs = [...document.querySelectorAll('#pv-strip .pv-th')].map(r);
      return { ink, head: r(document.getElementById('pv-head')), prev: r(document.querySelector('.pv-prev')), next: r(document.querySelector('.pv-next')), strip: r(document.getElementById('pv-strip')), thumbs, W: innerWidth, H: innerHeight };
    });
    if (L.ink.width < L.W * 0.9) ng.push(`${tag}: 今のページの幅が画面の9割に足りない（${Math.round(L.ink.width)}px / ${L.W}px）`);
    for (const [n, r] of [['パネル', L.head], ['前へ', L.prev], ['次へ', L.next]]) if (overlap(L.ink, r)) ng.push(`${tag}: 今のページが${n}と重なる`);
    if (L.prev.top < L.ink.bottom || L.next.top < L.ink.bottom) ng.push(`${tag}: 送りボタンが今のページの下に無い`);
    if (L.thumbs.length < 3) ng.push(`${tag}: 前後のページの帯が3枚に足りない（${L.thumbs.length}枚）`);
    for (const t of L.thumbs) if (t.left < -0.5 || t.right > L.W + 0.5) { ng.push(`${tag}: 前後のページの帯が画面の横にはみ出す`); break; }
    if (L.strip.bottom > L.H + 0.5) ng.push(`${tag}: 前後のページの帯が画面の下にはみ出す`);
    // いまのページを横になぞると送れる
    const c = L.ink, y = (c.top + c.bottom) / 2;
    await page.touchscreen.touchStart(c.right - 30, y); await page.touchscreen.touchMove(c.left + 30, y); await page.touchscreen.touchEnd(); await sleep(300);
    if ((await cur(page)) !== 4) ng.push(`${tag}: 今のページを左へなぞっても次へ進まない（${await cur(page)}枚目）`);
    await page.close();
  }

  // ── 1枚ずつ見る画面（横持ち） ──
  {
    const page = await open(844, 390, 'presenter');
    const tag = '横持ち 844x390';
    if (!(await page.evaluate(() => document.body.classList.contains('pv-land')))) ng.push(`${tag}: 横持ちの並びになっていない`);
    for (const b of await headLayout(page)) ng.push(`${tag}: ${b}`);
    const L = await page.evaluate(() => {
      const r = (el) => el.getBoundingClientRect().toJSON();
      const slide = document.querySelector('.bespoke-marp-parent > svg.bespoke-marp-active');
      const box = slide.getBoundingClientRect(), vb = slide.viewBox.baseVal;
      const s = Math.min(box.width / vb.width, box.height / vb.height), sw = vb.width * s, sh = vb.height * s;
      const ink = { left: box.left + (box.width - sw) / 2, right: box.left + (box.width + sw) / 2, top: box.top + (box.height - sh) / 2, bottom: box.top + (box.height + sh) / 2, height: sh };
      return { ink, head: r(document.getElementById('pv-head')), prev: r(document.querySelector('.pv-prev')), next: r(document.querySelector('.pv-next')), strip: !!document.getElementById('pv-strip').offsetParent, H: innerHeight };
    });
    if (L.ink.height < L.H * 0.7) ng.push(`${tag}: 今のページの高さが画面の7割に足りない（${Math.round(L.ink.height)}px / ${L.H}px）`);
    for (const [n, r] of [['パネル', L.head], ['前へ', L.prev], ['次へ', L.next]]) if (overlap(L.ink, r)) ng.push(`${tag}: 今のページが${n}と重なる`);
    if (L.strip) ng.push(`${tag}: 前後のページの帯が出ている`);
    await page.close();
  }

  // ── 投影（1枚ずつ見る画面の縦持ち・横持ち、一覧） ──
  const stageRect = (page) => page.evaluate(() => {
    const p = document.querySelector('.bespoke-marp-parent');
    const r = p.getBoundingClientRect();
    return { on: p.classList.contains('pv-pstage'), left: r.left, top: r.top, right: r.right, bottom: r.bottom, W: innerWidth, H: innerHeight };
  });
  for (const [w, h, view, btn] of [[390, 844, 'presenter', '.pv-aud'], [844, 390, 'presenter', '.pv-aud'], [390, 844, 'overview', '.pv-ov-aud']]) {
    const page = await open(w, h, view);
    const tag = `投影 ${view} ${w}x${h}`;
    await page.click(btn); await sleep(400);
    const R = await stageRect(page);
    if (!R.on) { ng.push(`${tag}: 押してもスライドが画面いっぱいに出ない`); await page.close(); continue; }
    if (Math.abs(R.left) > 1 || Math.abs(R.top) > 1 || Math.abs(R.right - R.W) > 1 || Math.abs(R.bottom - R.H) > 1) ng.push(`${tag}: 画面いっぱいになっていない（${JSON.stringify(R)}）`);
    const turned = h > w;
    // スライドの向きで右寄り（縦持ちで回しているときは画面の下寄り）をタップ → 次へ。左寄り（画面の上寄り）→ 前へ
    const at = (f) => (turned ? [w / 2, h * f] : [w * f, h / 2]);
    const start = await cur(page);
    await page.touchscreen.tap(...at(0.8)); await sleep(300);
    if ((await cur(page)) !== start + 1) ng.push(`${tag}: 右寄りをタップしても次へ進まない`);
    await page.touchscreen.tap(...at(0.1)); await sleep(300);
    if ((await cur(page)) !== start) ng.push(`${tag}: 左寄りをタップしても前へ戻らない`);
    // 2回続けて押しても、一覧から1枚ずつの画面へ移らない
    await page.touchscreen.tap(...at(0.8)); await page.touchscreen.tap(...at(0.8)); await sleep(500);
    if (!page.url().includes('view=' + view)) ng.push(`${tag}: 続けてタップしたら別の画面へ移った（${page.url()}）`);
    const before = await cur(page);
    const [x0, y0] = at(0.8), [x1, y1] = at(0.2);
    await page.touchscreen.touchStart(x0, y0); await page.touchscreen.touchMove((x0 + x1) / 2, (y0 + y1) / 2); await page.touchscreen.touchMove(x1, y1); await page.touchscreen.touchEnd(); await sleep(300);
    if ((await cur(page)) !== before + 1) ng.push(`${tag}: スライドの向きで左へスワイプしても次へ進まない（${before}→${await cur(page)}）`);
    // 「投影を終える」が隠れてから右上を押すと、送らずにボタンだけが出る
    await sleep(3300);
    const keep = await cur(page);
    await page.touchscreen.tap(...(turned ? [w * 0.9, h * 0.9] : [w * 0.9, h * 0.1])); await sleep(300);
    if ((await cur(page)) !== keep) ng.push(`${tag}: 隠れた「投影を終える」の位置を押したらページが送られた`);
    if (!(await page.$eval('.bespoke-marp-parent', (p) => p.classList.contains('pv-pshow')))) ng.push(`${tag}: 右上を押しても「投影を終える」が出ない`);
    await page.click('.pv-pclose'); await sleep(300);
    if ((await stageRect(page)).on) ng.push(`${tag}: 「投影を終える」で元の画面へ戻らない`);
    await page.close();
  }

  // ── PC の細い窓：スマホの並びにしない ──
  {
    const page = await open(390, 844, 'presenter', { touch: false });
    if (await page.evaluate(() => document.body.classList.contains('pv-phone'))) ng.push('PC の細い窓: スマホの並びになっている');
    await page.close();
  }

  await browser.close();
  if (ng.length) { for (const l of ng) console.log('NG ' + l); process.exit(1); }
  console.log('OK スマホの並び・投影・送りの検査を通りました');
})().catch((e) => { console.error('NG ' + e.message); process.exit(1); });
