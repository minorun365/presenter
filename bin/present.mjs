#!/usr/bin/env node
/* Marp の原稿から発表用HTMLを書き出す。

   node bin/present.mjs path/to/slides.md --minutes 30 --open */
import { spawn } from 'node:child_process';
import { parseArgs } from 'node:util';
import { write, Stop } from '../lib/write.mjs';

const HELP = `使い方: present <原稿.md> [オプション]

  --minutes <分>          持ち時間の初期値（既定 30）。操作画面でも変えられる
  --start <日時>          開始時刻（例 2026-12-19T17:30）。その時刻に自動でタイマーが始まり、終了は開始＋持ち時間
  --theme <css>           テーマの CSS ファイル。省くと原稿の theme: から探す
  --chapter-class <名前>  章の切れ目として扱うスライドのクラス（空白区切り。既定 "lead top crosshead"）
  --heading <h1|first>    スライドの見出しの取り方。h1 を優先（既定）か、h1 と h2 の先に出るほうか
  --subtitle <文>         一覧の上の帯の2行目に出す1行説明
  --no-notes              発表者ノートを出さない
  --host <js>             置き場ごとの事情を差し込むスクリプト（決まりは src/host.js）
  --engine <bespoke|own>  送りの部品。Marp CLI の標準（既定）か、自前か
  --open                  書き出したあと既定のブラウザで操作画面を開く

原稿の隣の <原稿名>.present.json（無ければ present.json）にも同じ項目を書けます。`;

let a;
try {
  a = parseArgs({ allowPositionals: true, options: {
    minutes: { type: 'string' }, start: { type: 'string' }, theme: { type: 'string' }, 'chapter-class': { type: 'string' }, heading: { type: 'string' },
    subtitle: { type: 'string' }, 'no-notes': { type: 'boolean' }, host: { type: 'string' }, engine: { type: 'string' },
    open: { type: 'boolean' }, help: { type: 'boolean', short: 'h' },
  } });
} catch (e) { console.error(`NG ${e.message}\n\n${HELP}`); process.exit(2); }
if (a.values.help || a.positionals.length !== 1) { console.log(HELP); process.exit(a.values.help ? 0 : 2); }

const v = a.values, cli = {};
if (v.minutes !== undefined) cli.minutes = Number(v.minutes);
if (v.start !== undefined) cli.start = v.start;
if (v.theme) cli.theme = v.theme;
if (v['chapter-class'] !== undefined) cli.chapterClass = v['chapter-class'];
if (v.heading) cli.heading = v.heading;
if (v.subtitle !== undefined) cli.subtitle = v.subtitle;
if (v['no-notes']) cli.notes = false;
if (v.host) cli.host = v.host;
if (v.engine) cli.engine = v.engine;

try {
  const r = await write(a.positionals[0], cli);
  console.log(`OK ${r.out}（${r.pages}ページ、持ち時間 ${r.minutes}分${r.start ? `、開始 ${r.start.replace('T', ' ')}` : ''}、テーマ ${r.theme}）`);
  console.log(`   操作画面：${r.url} を Chrome で開く。投影画面は操作画面の「投影」ボタンから`);
  if (v.open) {
    const [cmd, args] = process.platform === 'darwin' ? ['open', [r.url]] : process.platform === 'win32' ? ['cmd', ['/c', 'start', '', r.url]] : ['xdg-open', [r.url]];
    spawn(cmd, args, { stdio: 'ignore', detached: true }).unref();
  }
} catch (e) {
  if (e instanceof Stop) { console.error(`NG ${e.message}`); process.exit(1); }
  throw e;
}
