#!/usr/bin/env node
/* README の画像（docs/images/presenter.png・overview.png）を撮り直す。
   見本の原稿 example/deck.md を持ち時間10分で書き出し、操作画面の6ページ目と一覧を 1800×1125 で撮る。

   使い方: node scripts/readme-image.cjs
   Chrome の場所は CHROME_PATH で上書きできる。 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { pathToFileURL } = require('url');
const puppeteer = require('puppeteer-core');

const root = path.resolve(__dirname, '..');
const deck = path.join(root, 'example', 'deck.md');
const html = path.join(root, 'example', 'deck.present.html');
const out = path.join(root, 'docs', 'images');
const chrome = [process.env.CHROME_PATH, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium'].find((p) => p && fs.existsSync(p));
if (!chrome) { console.error('NG Chrome が見つかりません。CHROME_PATH で場所を指定してください'); process.exit(1); }

const built = spawnSync(process.execPath, [path.join(root, 'bin', 'present.mjs'), deck, '--engine', 'own', '--minutes', '10'], { cwd: root, stdio: 'inherit' });
if (built.status !== 0) process.exit(built.status || 1);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const SHOTS = [
  ['presenter.png', '?view=presenter#6'],
  ['overview.png', '?view=overview'],
];

(async () => {
  const browser = await puppeteer.launch({ executablePath: chrome, headless: 'new', args: ['--allow-file-access-from-files', '--no-sandbox'] });
  try {
    for (const [name, suffix] of SHOTS) {
      const page = await browser.newPage();
      // 1440×900 を 1.25 倍で撮ると 1800×1125 になる
      await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1.25 });
      // 右上の現在時刻に撮った時刻が出ないよう、時計を 19:00 に合わせる
      await page.evaluateOnNewDocument(() => {
        const Real = Date;
        const base = new Real(); base.setHours(19, 0, 0, 0);
        const shift = base.getTime() - Real.now();
        class Fixed extends Real {
          constructor(...a) { super(...(a.length ? a : [Real.now() + shift])); }
          static now() { return Real.now() + shift; }
        }
        window.Date = Fixed;
      });
      await page.goto(pathToFileURL(html).href + suffix, { waitUntil: 'networkidle0' });
      await page.evaluate(() => document.fonts.ready);
      await sleep(1500);
      await page.screenshot({ path: path.join(out, name) });
      console.log('OK ' + path.join('docs', 'images', name));
      await page.close();
    }
  } finally {
    await browser.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });
