#!/usr/bin/env node
/* 別のサイトの枠（iframe）の中で開かれたときの「投影」を、仮想の2枚目（CDP の Emulation.addScreen）で確かめる。
   発表用HTMLを置き場のトップページが別ホストの枠に入れて見せる形（例：一覧は a.example、ページは b.example）では、
   枠に allow="window-management" が無いと Chrome が枠の中の screen.isExtended を false にし、getScreenDetails() も断る。
   そのまま信じると、ディスプレイが2枚あっても「1枚」と判断して、投影画面を手元の画面に開いてしまう。

   見るのは次の2つ。
   1. 枠に window-management の許可があるとき（allow にページを配る側のホストが書いてある）：枠の中の「投影」1回で、投影画面がもう1枚のディスプレイいっぱいに開き、
      枠の中が操作画面へ移る
   2. 枠に許可が無い、または機能名だけで許可がページへ渡っていないとき：投影画面を手元の画面に開かない。枠を出てページそのものを開き直し、
      開き直した先の「投影」で、投影画面がもう1枚のディスプレイいっぱいに開く

   使い方: node test/check-framed.cjs <present.html> */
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
  // ページを配る側（枠の中身）
  const deckServer = http.createServer((req, res) => {
    const f = path.join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname));
    if (!f.startsWith(root) || !fs.existsSync(f) || !fs.statSync(f).isFile()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' });
    fs.createReadStream(f).pipe(res);
  });
  await new Promise((r) => deckServer.listen(0, '127.0.0.1', r));
  const deckOrigin = `http://127.0.0.1:${deckServer.address().port}`;
  const deck = `${deckOrigin}/${encodeURIComponent(path.basename(file))}`;
  // 枠を持つ側（別の生成元。ポートが違えば別の生成元になる）
  const shellServer = http.createServer((req, res) => {
    const allow = new URL(req.url, 'http://x').searchParams.get('allow') || '';
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    /* 枠には src を書かず、枠の中の窓の location で開く（一覧のページが、選んだページを枠へ差し替えて見せる置き場の形）。
       この形では、allow に機能名だけを書いても別ホストのページには許可が渡らない（機能名だけの許可は「src 属性のホスト」に
       渡るが、src が無いので枠を持つ側のホストになる）。ページを配る側のホストを allow に書いたときだけ渡る */
    res.end(`<!doctype html><meta charset="utf-8"><title>枠</title><style>html,body{margin:0;height:100%}iframe{border:0;width:100%;height:100%}</style><iframe id="f" allow="${allow.replaceAll('DECK', deckOrigin)}"></iframe><script>document.getElementById('f').contentWindow.location.replace(${JSON.stringify(deck + '?view=overview#2')})</script>`);
  });
  await new Promise((r) => shellServer.listen(0, '127.0.0.1', r));
  const shellOrigin = `http://127.0.0.1:${shellServer.address().port}`;

  const browser = await puppeteer.launch({ executablePath: chrome, headless: 'new', args: ['--no-sandbox', '--window-size=1440,900'] });
  const ng = [];
  const bc = await browser.target().createCDPSession();
  /* 「ウィンドウの管理」の許可は、まず枠を持つ側にだけ付ける。枠の中のページは、枠の allow を通して枠を持つ側の許可を使う
     （ページを配る側のホストでは一度も許可していなくても、1回で出ることを見る）。ページを配る側には 2 の前で付ける */
  await bc.send('Browser.grantPermissions', { origin: shellOrigin, permissions: ['windowManagement'] });
  const open = async (allow) => {
    const p = await browser.newPage();
    const cdp = await p.createCDPSession();
    await cdp.send('Emulation.addScreen', { left: SECOND.left, top: SECOND.top, width: SECOND.width, height: SECOND.height, workAreaInsets: { top: 0, left: 0, bottom: 0, right: 0 }, devicePixelRatio: 1, colorDepth: 24, isExtended: true, label: '2枚目' });
    await p.goto(`${shellOrigin}/?allow=${encodeURIComponent(allow)}`, { waitUntil: 'load' });
    await sleep(2000);
    return p;
  };
  const inner = (p) => p.frames().find((f) => f.url().startsWith(deckOrigin));
  const popupOf = async (click) => {
    const got = new Promise((res) => browser.once('targetcreated', (t) => res(t)));
    await click();
    const t = await Promise.race([got, sleep(5000).then(() => null)]);
    const w = t && await t.page();
    if (w) await sleep(1800);
    return w;
  };
  const place = (a) => a.evaluate(() => ({ x: screenX, y: screenY, w: outerWidth, h: outerHeight, view: new URLSearchParams(location.search).get('view') }));
  const onSecond = (w) => w.x >= SECOND.left && (SHELL || (w.w >= SECOND.width - 2 && w.h >= SECOND.height - 2));

  // 1. 枠に許可がある：1回で2枚目へ出て、枠の中が操作画面になる
  {
    const p = await open("clipboard-write 'self' DECK; window-management 'self' DECK; fullscreen 'self' DECK");
    const f = inner(p);
    if (!f) ng.push('（許可あり）枠の中にページが開かない');
    else {
      const ext = await f.evaluate(() => window.screen.isExtended);
      if (ext !== true) ng.push(`（許可あり）枠の中で2枚目が見えていない（screen.isExtended=${ext}）`);
      const a = await popupOf(() => f.click('#pv-ov .pv-ov-aud'));
      if (!a) ng.push('（許可あり）枠の中の「投影」で投影画面の窓が開かない');
      else {
        const w = await place(a);
        if (!onSecond(w)) ng.push(`（許可あり）投影画面の窓が2枚目いっぱいに開いていない（${JSON.stringify(w)}）`);
        for (let i = 0; i < 24 && !(inner(p)?.url() || '').includes('view=presenter'); i++) await sleep(1000);
        if (!(inner(p)?.url() || '').includes('view=presenter')) ng.push('（許可あり）投影したあと、枠の中が操作画面へ移らない');
        if (!a.isClosed()) await a.close();
      }
    }
    await p.close();
  }
  // 2. 枠に許可が無い：手元の画面に投影画面を開かず、枠を出て開き直す。開き直した先では1回で2枚目へ出る
  await bc.send('Browser.grantPermissions', { origin: deckOrigin, permissions: ['windowManagement'] });
  {
    // 機能名だけの allow は、この開き方では別ホストのページに渡らない（上の説明）。許可が無いのと同じ動きになること
    const p = await open('clipboard-write; window-management; fullscreen');
    const f = inner(p);
    if (!f) ng.push('（許可なし）枠の中にページが開かない');
    else {
      let popped = null;
      const onTarget = (t) => { if (t.type() === 'page') popped = t; };
      browser.on('targetcreated', onTarget);
      await f.click('#pv-ov .pv-ov-aud');
      for (let i = 0; i < 10 && !p.url().startsWith(deckOrigin); i++) await sleep(500);
      await sleep(1500);
      browser.off('targetcreated', onTarget);
      if (popped) {
        const a = await popped.page();
        const w = a ? await place(a) : null;
        ng.push(`（許可なし）ディスプレイが2枚あるのに、投影画面を手元の画面へ開いた（${JSON.stringify(w)}）`);
        if (a && !a.isClosed()) await a.close();
      }
      if (!p.url().startsWith(deckOrigin)) ng.push(`（許可なし）枠を出てページを開き直していない（いまのURL ${p.url()}）`);
      else {
        if (new URL(p.url()).searchParams.get('view') !== 'overview' || new URL(p.url()).hash !== '#2') ng.push(`（許可なし）開き直した先が同じ画面・同じページでない（${p.url()}）`);
        const said = await p.evaluate(() => [...document.querySelectorAll('body > div')].some((d) => /もう一度「投影」/.test(d.textContent || '')));
        if (!said) ng.push('（許可なし）開き直した先に「もう一度投影を押す」案内が出ていない');
        const a = await popupOf(() => p.click('#pv-ov .pv-ov-aud'));
        if (!a) ng.push('（許可なし）開き直した先の「投影」で投影画面の窓が開かない');
        else {
          const w = await place(a);
          if (!onSecond(w)) ng.push(`（許可なし）開き直した先の投影画面が2枚目いっぱいに開いていない（${JSON.stringify(w)}）`);
          if (!a.isClosed()) await a.close();
        }
      }
    }
    await p.close();
  }
  await browser.close();
  deckServer.close();
  shellServer.close();
  if (ng.length) { ng.forEach((l) => console.log('NG ' + l)); process.exit(1); }
  console.log('OK ' + path.basename(file));
})().catch((e) => { console.error(e); process.exit(1); });
