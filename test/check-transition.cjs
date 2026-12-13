#!/usr/bin/env node
/* ページの切り替えアニメ（src/transition.js）を、書き出した発表用HTMLで確かめる。
   見るのは、投影画面の窓での型ごとの割り当て・1枚ごとの指定（<!-- transition: ... -->）・戻るときの動き・連打・
   遷移のあとに前のページと光の部品が残らないこと、手元の一覧では動かないこと、1枚ごとの指定が発表者ノートに出ないこと。

   使い方: node test/check-transition.cjs <present.html> [テーマ名]
   present.html は test/fixtures/transition.md（minorun-glass）を --engine own で書き出したもの。
   置き場の差し込み口（src/host.js の transitions）で足したテーマは、3つ目の引数にテーマ名、4つ目に割り当ての JSON
   （{ "seq": [...], "any": [...] }）を渡して同じ検査にかける */
const fs = require('fs');
const http = require('http');
const path = require('path');
const puppeteer = require('puppeteer-core');

const file = path.resolve(process.argv[2] || '');
const themeName = process.argv[3] || 'minorun-glass';
/* テーマごとの割り当て。null はその回だけ乱数で決まる（WANT_ANY の候補のどれか） */
const WANT = {
  'minorun-glass': { seq: ['portal', 'dive', 'sweep', 'sweep', null, 'glass', null, 'portal'], any: ['sweep', 'fan', 'glass'] },
}[themeName] || (process.argv[4] && JSON.parse(fs.readFileSync(process.argv[4], 'utf8')));
if (!WANT) { console.error('NG 検査の割り当てが無いテーマ: ' + themeName); process.exit(1); }
if (!process.argv[2] || !fs.existsSync(file)) { console.error('NG 発表用HTMLが見つかりません: ' + file); process.exit(1); }
const chrome = [process.env.CHROME_PATH, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find((p) => p && fs.existsSync(p));
if (!chrome) { console.error('NG Chrome が見つかりません。CHROME_PATH で場所を指定してください'); process.exit(1); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const root = path.dirname(file);
  const server = http.createServer((req, res) => {
    const f = path.join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname));
    if (!f.startsWith(root) || !fs.existsSync(f) || !fs.statSync(f).isFile()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': f.endsWith('.html') ? 'text/html; charset=utf-8' : 'application/octet-stream' });
    fs.createReadStream(f).pipe(res);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}/${encodeURIComponent(path.basename(file))}`;
  const browser = await puppeteer.launch({ executablePath: chrome, headless: 'new', args: ['--no-sandbox'] });
  const ng = [];
  const must = (label, cond, detail = '') => { if (!cond) ng.push(label + (detail ? `（${detail}）` : '')); };
  const open = async (q, name) => {
    const p = await browser.newPage();
    if (name) await p.evaluateOnNewDocument((n) => { window.name = n; }, name);
    await p.setViewport({ width: 1280, height: 720 });
    await p.goto(base + q, { waitUntil: 'load' });
    await sleep(1000);
    return p;
  };
  // いまの動きの名前と、片付いたか（ページが1枚だけ見えていて、光の部品が無い）
  const tx = (p) => p.evaluate(() => document.querySelector('.bespoke-marp-parent').dataset.pvTx || '');
  const settled = (p) => p.evaluate(() => {
    const par = document.querySelector('.bespoke-marp-parent');
    const all = [...par.querySelectorAll(':scope > svg.bespoke-marp-slide')];
    return {
      page: all.findIndex((s) => s.classList.contains('bespoke-marp-active')) + 1,
      // 全画面の入れ物は前後のページ（.pv-near）を裏で描いておくので、それは数えない
      visible: all.filter((s) => !s.classList.contains('pv-near') && getComputedStyle(s).display !== 'none' && getComputedStyle(s).opacity !== '0' && getComputedStyle(s).contentVisibility !== 'hidden').length,
      fx: par.querySelectorAll(':scope > .pv-fx').length,
      marked: all.filter((s) => s.classList.contains('pv-tx-from') || s.classList.contains('pv-tx-to') || s.style.zIndex).length,
      tx: par.dataset.pvTx || '',
    };
  });

  try {
    // 投影画面の窓（名前 pv-audience・view なし）。1枚ずつ送り、流れた動きを記録する
    const a = await open('#1', 'pv-audience');
    const seq = [];
    for (let i = 0; i < 8; i++) {
      await a.keyboard.press('ArrowRight');
      await sleep(80);
      seq.push(await tx(a));
      await sleep(2000);
      const s = await settled(a);
      must(`${i + 2}枚目へ送ったあとに片付いている`, s.page === i + 2 && s.visible === 1 && s.fx === 0 && s.marked === 0 && !s.tx, JSON.stringify(s));
    }
    WANT.seq.forEach((w, i) => {
      if (w) must(`${i + 1}→${i + 2}枚目の動き`, seq[i] === w, `${seq[i]} ではなく ${w}`);
      else must(`${i + 1}→${i + 2}枚目は本文どうしの基本の動きか変化球`, WANT.any.includes(seq[i]), seq[i]);
    });
    // 戻るときは巻き戻し
    await a.keyboard.press('ArrowLeft');
    await sleep(60);
    must('戻るときは巻き戻し', (await tx(a)) === 'rewind');
    await sleep(800);
    // 連打：3回続けて送っても、最後のページで片付く
    await a.keyboard.press('Home');
    await sleep(600);
    for (let i = 0; i < 3; i++) { await a.keyboard.press('ArrowRight'); await sleep(120); }
    await sleep(2800);
    const r = await settled(a);
    must('連打しても最後のページで片付く', r.page === 4 && r.visible === 1 && r.fx === 0 && r.marked === 0, JSON.stringify(r));
    // 1枚ごとの指定は発表者ノートに出さない
    const note = await a.evaluate(() => ({
      attr: document.querySelectorAll('svg[data-pv-transition="glass"]').length,
      leak: [...document.querySelectorAll('.bespoke-marp-note')].some((n) => /transition\s*:/.test(n.textContent)),
      kept: [...document.querySelectorAll('.bespoke-marp-note')].some((n) => n.textContent.includes('本文4のノート')),
    }));
    must('1枚ごとの指定が svg に移る', note.attr === 1);
    must('1枚ごとの指定がノートに出ない', !note.leak);
    must('同じページのほかのノートは残る', note.kept);

    // 手元の一覧（全画面にしていない）では動かさない
    const o = await open('?view=overview#1');
    await o.keyboard.press('ArrowRight');
    await sleep(60);
    must('一覧では動かさない', (await tx(o)) === '');
  } catch (e) {
    ng.push('検査が途中で止まった: ' + e.message);
  }
  await browser.close();
  server.close();
  if (ng.length) { console.log(ng.map((l) => 'NG ' + l).join('\n')); process.exit(1); }
  console.log(`OK 切り替えアニメ（${themeName}）`);
})();
