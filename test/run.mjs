#!/usr/bin/env node
/* 検査をまとめて流す（npm test）。
   1. dist/presenter-view.js が src/ の最新と一致しているか
   2. 設定ファイルと引数の受け取り方、止めるべき入力で止まるか
   3. 見本を送りの部品2種（Marp CLI の標準・自前）で書き出し、画面の通しの動きを見る（check-present.cjs）
   4. 検査用のデッキを同じ2種で書き出し、送りの決まりを見る（check-engine.cjs）
   5. ディスプレイが2枚のときの投影を、仮想の2枚目で見る（check-project.cjs）
   6. 別のサイトの枠（iframe）に入れられたときの投影を見る（check-framed.cjs）
   7. 開始時刻を書いたときに、時刻どおりに数え始めるかを見る（check-schedule.cjs）
   8. スマホでの並び・投影・送りを見る（check-phone.cjs）
   9. 投影画面のページの切り替えアニメを見る（check-transition.cjs。自前の送りの部品だけで動く） */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const node = process.execPath;
const present = path.join(root, 'bin', 'present.mjs');
let failed = 0;
const run = (label, args, { expect = 0, show = true } = {}) => {
  const r = spawnSync(node, args, { cwd: root, encoding: 'utf8' });
  const out = (r.stdout || '') + (r.stderr || '');
  const ok = r.status === expect;
  if (!ok) failed++;
  console.log(`${ok ? 'OK' : 'NG'} ${label}`);
  if (!ok && show) console.log(out.trim().split('\n').map((l) => '   ' + l).join('\n'));
  return out;
};
const must = (label, cond) => { if (!cond) failed++; console.log(`${cond ? 'OK' : 'NG'} ${label}`); };

run('dist が src の最新と一致している', ['build.mjs', '--check']);

// 設定：原稿の隣の JSON と引数。引数が優先
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'presenter-test-'));
const deck = path.join(tmp, 'deck.md');
fs.writeFileSync(deck, '---\nmarp: true\n---\n\n# 表紙\n\n---\n\n## 本題の見出し\n\n<!-- ノート -->\n\n---\n\n## まとめ\n');
const html = () => fs.readFileSync(path.join(tmp, 'deck.present.html'), 'utf8');
fs.writeFileSync(path.join(tmp, 'deck.present.json'), JSON.stringify({ minutes: 12, subtitle: '説明の1行', notes: false, engine: 'own', parts: [{ name: '前半', head: '表紙' }, { name: '後半', head: '本題' }] }));
run('設定ファイルを読んで書き出す', [present, deck]);
must('設定ファイルの minutes・subtitle・parts が入る', html().includes('pvMinutes="12"') && html().includes('説明の1行') && html().includes('後半'));
must('notes: false でノートが空になる', !html().includes('ノート</div>') && /class="bespoke-marp-note"[^>]*><\/div>/.test(html()));
run('引数が設定ファイルより優先される', [present, deck, '--minutes', '7']);
must('引数の minutes が入る', html().includes('pvMinutes="7"'));
fs.writeFileSync(path.join(tmp, 'deck.present.json'), JSON.stringify({ minites: 12 }));
must('知らない項目で止まる', run('（知らない項目）', [present, deck], { expect: 1, show: false }).includes('知らない項目'));
fs.writeFileSync(path.join(tmp, 'deck.present.json'), JSON.stringify({ parts: [{ name: '前半', head: '原稿に無い見出し' }] }));
must('見出しの見つからないパートで止まる', run('（見つからないパート）', [present, deck], { expect: 1, show: false }).includes('見つかりません'));
fs.rmSync(path.join(tmp, 'deck.present.json'));
fs.writeFileSync(path.join(tmp, 'present-parts.txt'), '# 区切り\n前半: 表紙\n後半：本題\n');
run('present-parts.txt を読んで書き出す（半角・全角のコロン）', [present, deck, '--engine', 'own']);
must('present-parts.txt のパートが入る', html().includes('後半'));
run('開始時刻を書き出す', [present, deck, '--start', '2026-12-19T17:30']);
must('開始時刻が入る', html().includes('pvStart="2026-12-19T17:30"'));
must('開始時刻の形が違えば止まる', run('（開始時刻の形）', [present, deck, '--start', '12/19 17:30'], { expect: 1, show: false }).includes('2026-12-19T17:30 の形'));
run('原稿が無ければ止まる', [present, path.join(tmp, 'none.md')], { expect: 1, show: false });
fs.rmSync(tmp, { recursive: true, force: true });

// 画面の通しと、送りの決まり。送りの部品2種で同じ検査を通す
for (const engine of ['bespoke', 'own']) {
  for (const [md, check] of [['example/deck.md', 'test/check-present.cjs'], ['test/fixtures/engine.md', 'test/check-engine.cjs']]) {
    const out = md.replace(/\.md$/, '.present.html');
    run(`${md} を書き出す（${engine}）`, [present, md, '--engine', engine, '--minutes', '20']);
    run(`${check}（${engine}）`, [check, out]);
  }
  // 見本を書き出した状態のまま、ディスプレイ2枚のときの投影を仮想の2枚目で見る
  run(`test/check-project.cjs（${engine}）`, ['test/check-project.cjs', 'example/deck.present.html']);
  // 別のサイトの枠に入れられたときの投影（枠に許可がある・無い）
  run(`test/check-framed.cjs（${engine}）`, ['test/check-framed.cjs', 'example/deck.present.html']);
  // スマホ：1枚ずつ見る画面の縦持ち・横持ちの並びと、横向き全画面の投影
  run(`test/check-phone.cjs（${engine}）`, ['test/check-phone.cjs', 'example/deck.present.html']);
  // 開始時刻を書いたとき：時刻どおりに数え始め、押しでずれたら手動に切り替わる
  run(`example/deck.md を開始時刻つきで書き出す（${engine}）`, [present, 'example/deck.md', '--engine', engine, '--minutes', '20', '--start', '2026-12-19T17:30']);
  run(`test/check-schedule.cjs（${engine}）`, ['test/check-schedule.cjs', 'example/deck.present.html']);
}
// 切り替えアニメは自前の送りの部品だけで動く。名前だけ本物にそろえた検査用のテーマで書き出して見る
run('test/fixtures/transition.md を書き出す（own）', [present, 'test/fixtures/transition.md', '--engine', 'own']);
run('test/check-transition.cjs（own）', ['test/check-transition.cjs', 'test/fixtures/transition.present.html']);
console.log(failed ? `\nNG ${failed} 件` : '\nOK すべて通りました');
process.exit(failed ? 1 : 0);
