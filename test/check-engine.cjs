#!/usr/bin/env node
/* 送りの部品の決まり（src/engine.js の冒頭）を、書き出した発表用HTMLで確かめる。
   Marp CLI の標準の部品（--engine bespoke）でも自前の部品（--engine own）でも、同じ手順が同じ結果になることを見る。
   見るのは、キーでの送り・1つずつ出す箇条書き・URL の #N・一覧での選び方と段の移動・発表者ノート・窓どうしの同期。

   使い方: node test/check-engine.js <test/fixtures/engine.md から書き出した present.html> */
const fs = require('fs');
const http = require('http');
const path = require('path');
const puppeteer = require('puppeteer-core');

const file = path.resolve(process.argv[2] || '');
if (!process.argv[2] || !fs.existsSync(file)) { console.error('NG 発表用HTMLが見つかりません: ' + file); process.exit(1); }
const chrome = [process.env.CHROME_PATH, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find((p) => p && fs.existsSync(p));
if (!chrome) { console.error('NG Chrome が見つかりません。CHROME_PATH で場所を指定してください'); process.exit(1); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const SLIDES = '.bespoke-marp-parent > svg.bespoke-marp-slide';

(async () => {
  // 窓どうしの同期は同じ出どころ（origin）どうしでしか届かないので、手元のサーバーから配って確かめる
  const root = path.dirname(file);
  const TYPES = { '.html': 'text/html; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.css': 'text/css', '.js': 'text/javascript' };
  const server = http.createServer((req, res) => {
    const f = path.join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname));
    if (!f.startsWith(root) || !fs.existsSync(f) || !fs.statSync(f).isFile()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' });
    fs.createReadStream(f).pipe(res);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}/${encodeURIComponent(path.basename(file))}`;
  const browser = await puppeteer.launch({ executablePath: chrome, headless: 'new', args: ['--no-sandbox'] });
  const ng = [];
  const open = async (q, name) => {
    const p = await browser.newPage();
    if (name) await p.evaluateOnNewDocument((n) => { window.name = n; }, name);
    await p.setViewport({ width: 1440, height: 900 });
    await p.goto(base + q, { waitUntil: 'load' });
    await sleep(1200);
    return p;
  };
  const state = (p) => p.evaluate((SLIDES) => {
    const all = [...document.querySelectorAll(SLIDES)];
    const i = all.findIndex((s) => s.classList.contains('bespoke-marp-active'));
    const fr = i < 0 ? [] : [...all[i].querySelectorAll('[data-bespoke-marp-fragment]')];
    return {
      page: i + 1, count: all.length, hash: location.hash, view: document.body.dataset.bespokeView,
      shown: fr.filter((f) => f.dataset.bespokeMarpFragment === 'active').length, frags: fr.length,
      hidden: fr.filter((f) => getComputedStyle(f).visibility === 'hidden').length,
    };
  }, SLIDES);
  const key = async (p, k, n = 1) => { for (let i = 0; i < n; i++) { await p.keyboard.press(k); await sleep(250); } };
  const want = async (p, label, exp) => {
    const s = await state(p);
    for (const [k, v] of Object.entries(exp)) if (s[k] !== v) ng.push(`${label}: ${k} が ${JSON.stringify(s[k])}（ほしいのは ${JSON.stringify(v)}）`);
  };

  // 1枚表示（投影画面）：キーでの送りと、1つずつ出す箇条書き
  {
    const p = await open('', 'pv-audience');
    await want(p, '1枚表示 開いた直後', { view: '', page: 1, count: 7 });
    await key(p, 'ArrowRight');
    await want(p, '1枚表示 → 1回', { page: 2, frags: 3, shown: 0, hidden: 3 });
    await key(p, 'ArrowRight', 2);
    await want(p, '1枚表示 箇条書きを2つ出す', { page: 2, shown: 2, hidden: 1 });
    await key(p, 'ArrowLeft');
    await want(p, '1枚表示 ← で箇条書きを1つ戻す', { page: 2, shown: 1 });
    await key(p, ' ', 2);
    await want(p, '1枚表示 スペースで箇条書きを出し切る', { page: 2, shown: 3, hidden: 0 });
    await key(p, 'PageDown');
    await want(p, '1枚表示 出し切ったら次のページ', { page: 3, hash: '#3' });
    await key(p, 'ArrowUp');
    await want(p, '1枚表示 ↑ で戻ると箇条書きは全部出ている', { page: 2, shown: 3 });
    await key(p, 'End');
    await want(p, '1枚表示 End', { page: 7, hash: '#7' });
    await key(p, 'ArrowDown');
    await want(p, '1枚表示 最後のページで止まる', { page: 7 });
    await key(p, 'Home');
    await want(p, '1枚表示 Home', { page: 1 });
    await p.evaluate(() => { location.hash = '#5'; });
    await sleep(400);
    await want(p, '1枚表示 location.hash を書き換える', { page: 5 });
    await p.close();
  }
  // URL の #N で開く
  {
    const p = await open('#4', 'pv-audience');
    await want(p, '#4 で開く', { page: 4 });
    await p.close();
  }
  // 一覧：押して選ぶ、← → は1枚、↑ ↓ は1段（幅1440では3列）。箇条書きは全部見せる
  {
    const p = await open('?view=overview');
    await want(p, '一覧 開いた直後', { view: 'overview', page: 1 });
    await key(p, 'ArrowDown');
    await want(p, '一覧 ↓ で1段下', { page: 4 });
    await key(p, 'ArrowRight');
    await want(p, '一覧 → で1枚', { page: 5 });
    await key(p, 'ArrowUp');
    await want(p, '一覧 ↑ で1段上', { page: 2, hidden: 0 });
    await key(p, 'ArrowLeft');
    await want(p, '一覧 ← で1枚（箇条書きでは止まらない）', { page: 1 });
    await (await p.$$(SLIDES))[5].click();
    await sleep(400);
    await want(p, '一覧 6枚目を押す', { page: 6 });
    await p.close();
  }
  // 操作画面：ノートは、いまのページの分だけ出る
  {
    const p = await open('?view=presenter');
    const note = () => p.evaluate(() => {
      const box = document.querySelector('.bespoke-marp-presenter-note-container');
      const on = [...document.querySelectorAll('.bespoke-marp-note')].filter((n) => getComputedStyle(n).display !== 'none');
      return { shown: !!box && getComputedStyle(box).display !== 'none', text: on.map((n) => n.textContent.trim()).join('|') };
    });
    await want(p, '操作画面 開いた直後', { view: 'presenter', page: 1 });
    let n = await note();
    if (!n.shown || n.text !== '1枚目のノート') ng.push(`操作画面 1枚目のノートが出ない（${JSON.stringify(n)}）`);
    await p.click('.pv-next'); await sleep(600);
    n = await note();
    if (n.shown) ng.push(`操作画面 ノートの無い2枚目でノート欄が出ている（${JSON.stringify(n)}）`);
    await p.click('.pv-next'); await sleep(400);
    await want(p, '操作画面 「次へ」は箇条書きを1つ出す', { page: 2, shown: 1 });

    // 窓どうしの同期：操作画面で送ると、同じ発表用HTMLを開いている投影画面も同じページになる
    // 標準の部品は、同じ同期キー（?sync=）を持つ窓どうしだけをそろえる。操作画面の「投影」が引き継ぐのと同じキーで開く
    const sync = new URL(p.url()).searchParams.get('sync') || await p.evaluate(() => history.state?.marpBespokeSyncKey || '');
    const a = await open(sync ? `?sync=${encodeURIComponent(sync)}#2` : '#2', 'pv-audience');
    await p.bringToFront();
    await key(p, 'End');
    await sleep(500);
    await want(p, '同期 操作画面で最後のページへ', { page: 7 });
    await want(a, '同期 投影画面が追いつく', { page: 7 });
    await a.bringToFront();
    await key(a, 'ArrowLeft');
    await sleep(500);
    await want(p, '同期 投影画面で戻ると操作画面も動く', { page: 6 });
    // 同期キーの違う窓（別のタブで開いた同じ資料）は動かない
    const other = await open('?sync=another#1', 'pv-audience');
    await a.bringToFront();
    await key(a, 'ArrowLeft');
    await sleep(500);
    await want(other, '同期 キーの違う窓は動かない', { page: 1 });
    await want(p, '同期 キーの同じ窓は動く', { page: 5 });
    await other.close();
    await a.close();
    await p.close();
  }
  await browser.close();
  server.close();
  if (ng.length) { ng.forEach((l) => console.log('NG ' + l)); process.exit(1); }
  console.log('OK ' + path.basename(file));
})().catch((e) => { console.error(e); process.exit(1); });
