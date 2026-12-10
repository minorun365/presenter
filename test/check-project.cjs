#!/usr/bin/env node
/* ディスプレイが2枚あるときの「投影」を、仮想の2枚目（CDP の Emulation.addScreen）で確かめる。
   見るのは、操作画面の「投影」で投影画面の窓がもう1枚のディスプレイいっぱいに開くか、同じページを指しているか、
   どちらの窓で送っても両方が動くか、ボタンが「投影を終える」に替わって押すと窓が閉じるか、
   一覧の「投影」では投影画面を出したあと操作画面へ移るか。

   ヘッドレスの Chrome では、開いた窓を全画面にすることと、キー入力がどの窓へ向くかは確かめられない。
   その2つは本物のディスプレイ2枚で見る。

   使い方: node test/check-project.cjs <present.html> */
const fs = require('fs');
const http = require('http');
const path = require('path');
const puppeteer = require('puppeteer-core');

const file = path.resolve(process.argv[2] || '');
if (!process.argv[2] || !fs.existsSync(file)) { console.error('NG 発表用HTMLが見つかりません: ' + file); process.exit(1); }
const chrome = [process.env.CHROME_PATH, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find((p) => p && fs.existsSync(p));
if (!chrome) { console.error('NG Chrome が見つかりません。CHROME_PATH で場所を指定してください'); process.exit(1); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const SECOND = { left: 1440, top: 0, width: 1920, height: 1080 };
// 検査専用の chrome-headless-shell は、開いた窓の大きさを指定どおりにしない（800x600 のまま）。そのときは開いた位置だけを見る
const SHELL = /chrome-headless-shell/.test(chrome);

(async () => {
  const root = path.dirname(file);
  const TYPES = { '.html': 'text/html; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.css': 'text/css', '.js': 'text/javascript' };
  const server = http.createServer((req, res) => {
    const f = path.join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname));
    if (!f.startsWith(root) || !fs.existsSync(f) || !fs.statSync(f).isFile()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' });
    fs.createReadStream(f).pipe(res);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const base = `${origin}/${encodeURIComponent(path.basename(file))}`;
  const browser = await puppeteer.launch({ executablePath: chrome, headless: 'new', args: ['--no-sandbox', '--window-size=1440,900'] });
  const ng = [];
  const bc = await browser.target().createCDPSession();
  await bc.send('Browser.grantPermissions', { origin, permissions: ['windowManagement'] });
  const page = (p) => p.evaluate(() => Math.max(0, [...document.querySelectorAll('.bespoke-marp-parent > svg.bespoke-marp-slide')].findIndex((s) => s.classList.contains('bespoke-marp-active'))) + 1);
  const open = async (q) => {
    const p = await browser.newPage();
    const cdp = await p.createCDPSession();
    await cdp.send('Emulation.addScreen', { left: SECOND.left, top: SECOND.top, width: SECOND.width, height: SECOND.height, workAreaInsets: { top: 0, left: 0, bottom: 0, right: 0 }, devicePixelRatio: 1, colorDepth: 24, isExtended: true, label: '2枚目' });
    await p.goto(base + q, { waitUntil: 'load' });
    await sleep(1500);
    return p;
  };
  const popupOf = async (click) => {
    const got = new Promise((res) => browser.once('targetcreated', (t) => res(t)));
    await click();
    const t = await Promise.race([got, sleep(5000).then(() => null)]);
    const w = t && await t.page();
    if (w) await sleep(1800);
    return w;
  };

  // 操作画面から投影する
  {
    const p = await open('?view=presenter#3');
    const ext = await p.evaluate(() => window.screen.isExtended);
    if (ext !== true) ng.push(`仮想の2枚目が足せていない（screen.isExtended=${ext}）`);
    const a = await popupOf(() => p.click('#pv-head .pv-aud'));
    if (!a) ng.push('操作画面の「投影」で投影画面の窓が開かない');
    else {
      const w = await a.evaluate(() => ({ name: window.name, view: document.body.dataset.bespokeView, hasView: new URLSearchParams(location.search).has('view'), x: screenX, y: screenY, w: outerWidth, h: outerHeight, bar: !!document.getElementById('pv-aud') }));
      if (w.name !== 'pv-audience' || w.view !== '' || w.hasView) ng.push(`投影画面の窓が1枚表示になっていない（${JSON.stringify(w)}）`);
      if (w.x < SECOND.left || (!SHELL && (w.w < SECOND.width - 2 || w.h < SECOND.height - 2))) ng.push(`投影画面の窓が2枚目いっぱいに開いていない（${JSON.stringify(w)}）`);
      if (!w.bar) ng.push('投影画面の窓に「全画面にする」の案内が出ていない');
      if ((await page(a)) !== 3) ng.push(`投影画面が操作画面と同じページで開かない（${await page(a)}枚目）`);
      await sleep(1800);
      const label = () => p.evaluate(() => document.querySelector('#pv-head .pv-aud').textContent);
      if ((await label()) !== '投影を終える') ng.push(`投影中なのにボタンが「${await label()}」`);
      await p.bringToFront();
      await p.keyboard.press('ArrowRight'); await sleep(600);
      if ((await page(p)) !== 4 || (await page(a)) !== 4) ng.push(`操作画面で送っても投影画面が動かない（操作 ${await page(p)}・投影 ${await page(a)}）`);
      await p.click('#pv-strip .pv-th:last-child'); await sleep(700);
      const jumped = await page(p);
      if (jumped === 4 || (await page(a)) !== jumped) ng.push(`下の帯で飛んでも投影画面が動かない（操作 ${jumped}・投影 ${await page(a)}）`);
      await a.bringToFront();
      await a.keyboard.press('ArrowLeft'); await sleep(600);
      if ((await page(p)) !== jumped - 1) ng.push(`投影画面で戻しても操作画面が動かない（操作 ${await page(p)}）`);
      await p.bringToFront();
      await p.click('#pv-head .pv-aud'); await sleep(1500);
      if (!a.isClosed()) ng.push('「投影を終える」で投影画面の窓が閉じない');
      if ((await label()) !== '投影') ng.push(`投影を終えたのにボタンが「${await label()}」`);
      if (!a.isClosed()) await a.close();
    }
    await p.close();
  }
  // 一覧から投影する：投影画面を出し、20秒以内に操作画面へ移る（全画面になったらすぐ移る。ヘッドレスでは全画面にできないので待つ）
  {
    const p = await open('?view=overview#2');
    const a = await popupOf(() => p.click('#pv-ov .pv-ov-aud'));
    if (!a) ng.push('一覧の「投影」で投影画面の窓が開かない');
    else {
      if ((await page(a)) !== 2) ng.push(`一覧からの投影画面が同じページで開かない（${await page(a)}枚目）`);
      for (let i = 0; i < 24 && new URL(p.url()).searchParams.get('view') !== 'presenter'; i++) await sleep(1000);
      await sleep(1500);
      if (new URL(p.url()).searchParams.get('view') !== 'presenter') ng.push('一覧から投影したあと、操作画面へ移らない');
      else {
        if ((await page(p)) !== 2) ng.push(`移った操作画面が同じページでない（${await page(p)}枚目）`);
        await p.bringToFront();
        await p.keyboard.press('ArrowRight'); await sleep(700);
        if ((await page(a)) !== 3) ng.push(`移った操作画面で送っても投影画面が動かない（投影 ${await page(a)}）`);
      }
      if (!a.isClosed()) await a.close();
    }
    await p.close();
  }
  await browser.close();
  server.close();
  if (ng.length) { ng.forEach((l) => console.log('NG ' + l)); process.exit(1); }
  console.log('OK ' + path.basename(file));
})().catch((e) => { console.error(e); process.exit(1); });
