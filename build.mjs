#!/usr/bin/env node
/* src/ のモジュールを dist/presenter-view.js の1本にまとめる。present.py が埋め込むのは dist のほう。
   dist もコミットする（書き出すだけの人が Node のビルドをしなくて済むように）。

   node build.mjs          まとめる
   node build.mjs --check  dist が src の最新と一致しているかだけを見る（ずれていたら exit 1） */
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(here, 'dist', 'presenter-view.js');
const r = await build({
  entryPoints: [path.join(here, 'src', 'index.js')],
  bundle: true,
  format: 'iife',
  minify: true,
  charset: 'utf8',          // 日本語を \uXXXX にしない（そのほうが小さい）
  legalComments: 'none',
  loader: { '.css': 'text' },
  write: false,
});
const code = r.outputFiles[0].text;
if (process.argv.includes('--check')) {
  const cur = fs.existsSync(out) ? fs.readFileSync(out, 'utf8') : '';
  if (cur !== code) { console.error('NG dist/presenter-view.js が src と一致しません。node build.mjs を実行してください'); process.exit(1); }
  console.log('OK dist は最新です');
} else {
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, code);
  console.log(`OK ${path.relative(process.cwd(), out)}（${Buffer.byteLength(code)} バイト）`);
}
