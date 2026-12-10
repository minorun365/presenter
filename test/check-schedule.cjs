#!/usr/bin/env node
/* 開始時刻（--start）を書いた発表用HTMLを、時計を差し替えたヘッドレスの Chrome で開き、時刻どおりに数える動きを検査する。
   NG の行だけを出し、無ければ OK を出す。書き出しは 2026-12-19T17:30・持ち時間20分の前提。

   見るもの
   - 開始前：大きい数字が開始までの残り、「今すぐ開始」、両端の開始・終了は出て、針と今の時刻の吹き出しは出ない
   - 開始後：押さなくても残り時間が減り、針と吹き出しが時刻どおりの位置に出る。吹き出しがパネルの外へはみ出さない
   - 押しでずれたとき：開始前に「今すぐ開始」で手動に切り替わり、リセットで時刻どおりに戻る
   - リハーサル：開始15分前より前に押した手動は、本番の時刻になったら捨てて時刻どおりに戻る
   - 前日：時刻どおりには数えず、今までどおり持ち時間の入力から始める

   使い方: node test/check-schedule.cjs <present.html>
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

const START = new Date(2026, 11, 19, 17, 30).getTime();
const MIN = 60000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const browser = await puppeteer.launch({ executablePath: chrome, headless: 'new', args: ['--allow-file-access-from-files', '--no-sandbox'] });
  const ng = [];
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 900 });
  // 時計：Date.now と new Date() を、localStorage の __now（検査が書き換える）に止める
  await page.evaluateOnNewDocument(() => {
    const R = Date;
    const now = () => Number(sessionStorage.getItem('__now'));
    class D extends R { constructor(...a) { if (a.length) super(...a); else super(now()); } static now() { return now(); } }
    window.Date = D;
  });
  const url = pathToFileURL(file).href + '?view=presenter#3';
  const open = async (t, state) => {
    await page.goto(url, { waitUntil: 'load' });
    await page.evaluate((t, s) => {
      sessionStorage.setItem('__now', String(t));
      localStorage.clear();
      if (s) localStorage.setItem('presenter-view:' + location.pathname, JSON.stringify(s));
    }, t, state);
    await page.reload({ waitUntil: 'load' });
    await sleep(600);
  };
  const setNow = async (t) => { await page.evaluate((t) => sessionStorage.setItem('__now', String(t)), t); await sleep(400); };
  const look = () => page.evaluate(() => {
    const q = (s) => document.querySelector(s);
    const shown = (s) => { const e = q(s); return !!e && !e.hidden && getComputedStyle(e).display !== 'none'; };
    const head = q('#pv-head').getBoundingClientRect(), tip = q('.pv-tip').getBoundingClientRect();
    return {
      count: q('.pv-count').textContent, state: q('.pv-state span').textContent, go: q('.pv-go').textContent,
      input: shown('.pv-edit'), ends: shown('.pv-ends'), ends_text: q('.pv-ends').textContent.replace(/\s+/g, ' ').trim(),
      needle: shown('.pv-needle'), needle_left: parseFloat(q('.pv-needle').style.left), tip: shown('.pv-tip'), tip_text: q('.pv-tip').textContent,
      tip_out: shown('.pv-tip') && (tip.left < head.left || tip.right > head.right), reset: shown('.pv-reset'),
    };
  });
  const expect = (label, got, want) => { for (const [k, v] of Object.entries(want)) if (got[k] !== v) ng.push(`${label}: ${k} が ${JSON.stringify(got[k])}（期待 ${JSON.stringify(v)}）`); };

  // 開始前
  await open(START - 8 * MIN, null);
  expect('開始8分前', await look(), { count: '08:00', state: '17:30 に自動で開始', go: '今すぐ開始', input: false, ends: true, ends_text: '17:30 開始終了 17:50', needle: false, tip: false, reset: false });
  // 押さずに開始時刻を過ぎる
  await setNow(START + 9 * MIN + 20000);
  const s = await look();
  expect('開始9分20秒後', s, { count: '10:40', state: '残り時間', go: '一時停止', needle: true, tip: true, tip_text: '17:39', ends: true });
  if (Math.abs(s.needle_left - (560 / 1200) * 100) > 0.2) ng.push(`開始9分20秒後: 針の位置が ${s.needle_left}%`);
  // 吹き出しが両端でパネルの外へ出ない
  for (const t of [START + 5000, START + 19 * MIN + 55000]) { await setNow(t); if ((await look()).tip_out) ng.push(`吹き出しがパネルの外へはみ出す（開始から${Math.round((t - START) / 1000)}秒）`); }
  // 終了後
  await setNow(START + 21 * MIN);
  expect('終了1分後', await look(), { count: '+01:00', state: '時間を超えています', tip: true });

  // 押しでずれた：開始前に「今すぐ開始」→ 手動で20分から数える。一時停止→リセットで時刻どおりに戻る
  await open(START - 2 * MIN, null);
  await page.click('.pv-go'); await sleep(400);
  expect('開始2分前に今すぐ開始', await look(), { count: '20:00', state: '残り時間', go: '一時停止', ends: false, tip: false });
  await setNow(START + 3 * MIN);
  expect('手動で5分経過', await look(), { count: '15:00' });
  await page.click('.pv-go'); await sleep(400);
  expect('一時停止', await look(), { state: '一時停止中', reset: true });
  await page.click('.pv-reset'); await sleep(400);
  expect('リセットで時刻どおりに戻る', await look(), { count: '17:00', state: '残り時間', tip: true, ends: true });

  // リハーサル：開始3時間前に押した手動は、開始時刻には捨てる。リハーサル中の時刻では手動のまま
  await open(START, { dur: 1200, startedAt: null, pausedElapsed: 300, manual: true, manualAt: START - 180 * MIN });
  expect('リハーサルの手動が残っていても本番は時刻どおり', await look(), { count: '20:00', state: '残り時間', ends: true });
  await setNow(START - 179 * MIN);
  expect('リハーサル中は手動のまま', await look(), { state: '一時停止中', count: '15:00' });

  // 前日：時刻どおりには数えない
  await open(START - 24 * 60 * MIN, null);
  expect('前日', await look(), { input: true, ends: false, go: '開始', tip: false });

  await browser.close();
  if (ng.length) { ng.forEach((l) => console.log('NG ' + l)); process.exit(1); }
  console.log('OK 開始時刻どおりに数える動き');
})().catch((e) => { console.error('NG ' + e.message); process.exit(1); });
