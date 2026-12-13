/* Marp の原稿（.md）から、発表用HTML（<原稿名>.present.html）を書き出す。
   スライドを描く → 画像を運べる形にする → 画面の部品（dist/presenter-view.js）と起動用の断片を埋め込む、の順に進める。 */
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const ASSETS_DIR = 'present-assets';
const BUILTIN_THEMES = ['default', 'gaia', 'uncover'];
export const DEFAULTS = { minutes: 30, start: '', chapterClass: 'lead top crosshead', heading: 'h1', subtitle: '', notes: true, engine: 'bespoke', theme: '', host: '', parts: null };

class Stop extends Error {}
const stop = (msg) => { throw new Stop(msg); };
const sha = (buf, n) => crypto.createHash('sha256').update(buf).digest('hex').slice(0, n);
const isFile = (p) => { try { return fs.statSync(p).isFile(); } catch { return false; } };
const escapeHtml = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const unescapeHtml = (t) => t.replace(/&(#x?[0-9a-f]+|amp|lt|gt|quot|apos);/gi, (m, e) => {
  e = e.toLowerCase();
  if (e[0] === '#') return String.fromCodePoint(e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
  return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[e];
});
// <script> の中へ文字列を埋めるときの形（</script> で途切れないようにする）
const inScript = (v) => JSON.stringify(v).replace(/<\//g, '<\\/');

/* 設定：原稿の隣の <原稿名>.present.json（無ければ present.json）に書ける。コマンドの引数が優先。
   { "minutes": 30, "start": "2026-12-19T17:30", "theme": "themes/my.css", "chapterClass": "lead top", "heading": "h1", "subtitle": "…",
     "notes": true, "engine": "bespoke", "host": "host.js", "parts": [{ "name": "はじめに", "head": "見出しの頭" }] } */
export function loadConfig(md, cli) {
  const f = [md.replace(/\.md$/i, '') + '.present.json', path.join(path.dirname(md), 'present.json')].find(isFile);
  let file = {};
  if (f) {
    try { file = JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { stop(`${path.basename(f)} を読めません（JSON の書き方を確かめてください）: ${e.message}`); }
    const unknown = Object.keys(file).filter((k) => !(k in DEFAULTS));
    if (unknown.length) stop(`${path.basename(f)} に知らない項目があります: ${unknown.join('・')}`);
    for (const k of ['theme', 'host']) if (file[k]) file[k] = path.resolve(path.dirname(f), file[k]);
  }
  const c = { ...DEFAULTS, ...file, ...cli };
  c.minutes = Number(c.minutes);
  if (!Number.isInteger(c.minutes) || c.minutes < 1) stop('持ち時間（minutes）は1以上の整数で指定してください');
  /* 開始時刻（任意）。書けば、操作画面はその時刻に自動でタイマーを始め、進み具合のバーに開始・終了・今の時刻を出す。
     発表する場所の時計で読むので、タイムゾーンは書かない */
  c.start = String(c.start || '').trim();
  if (c.start && !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(c.start)) stop('開始時刻（start）は 2026-12-19T17:30 の形で指定してください');
  if (!['bespoke', 'own'].includes(c.engine)) stop('engine は bespoke か own を指定してください');
  if (!['h1', 'first'].includes(c.heading)) stop('heading は h1 か first を指定してください');
  return c;
}

const frontMatter = (text, key) => {
  const fm = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  const m = fm && new RegExp(`^${key}:\\s*(.+)$`, 'm').exec(fm[1]);
  return m ? m[1].trim().replace(/^(["'])(.*)\1$/, '$2') : '';
};

// 使うテーマの CSS を決める。返り値は { file, label }。組み込みテーマなら file は空
function findTheme(md, text, given) {
  if (given) {
    const p = path.resolve(given);
    if (!isFile(p)) stop(`テーマの CSS が見つかりません: ${p}`);
    return { file: p, label: p };
  }
  const name = (/^theme:\s*([\w-]+)/m.exec(text) || [])[1] || 'default';
  const dir = path.dirname(md);
  for (const d of [dir, path.join(dir, 'themes'), path.join(HERE, 'themes')]) {
    const p = path.join(d, `${name}.css`);
    if (isFile(p)) return { file: p, label: p };
  }
  if (BUILTIN_THEMES.includes(name)) return { file: '', label: `${name}（Marp の組み込みテーマ）` };
  return stop('テーマの CSS が見つかりません。--theme で渡すか、原稿の隣か themes/ に <名前>.css を置いてください');
}

/* ── スライドを描く ── */
// Marp CLI の標準の部品（bespoke）で書き出す。marp が無ければ npx で呼ぶ
function renderBespoke(md, theme, out) {
  const local = path.join(HERE, 'node_modules', '.bin', process.platform === 'win32' ? 'marp.cmd' : 'marp');
  const args = [...(theme.file ? ['--theme', theme.file] : []), '--no-stdin', '--html', '--allow-local-files', md, '-o', out];
  let r = null;
  for (const [cmd, pre] of [[local, []], ['marp', []], ['npx', ['--yes', '@marp-team/marp-cli@4']]]) {
    if (cmd === local && !isFile(local)) continue;
    r = spawnSync(cmd, [...pre, ...args], { encoding: 'utf8' });
    if (!(r.error && r.error.code === 'ENOENT')) break;
    r = null;
  }
  if (!r) stop('Marp CLI が見つかりません。npm install -g @marp-team/marp-cli で入れてください');
  if (r.status !== 0 || !isFile(out)) { process.stderr.write((r.stdout || '') + (r.stderr || '')); stop('marp の書き出しに失敗しました'); }
  return fs.readFileSync(out, 'utf8');
}

// Marp Core でスライドだけを描き、送りの部品は自前（src/engine.js）にする
async function renderOwn(md, text, theme) {
  let Marp;
  try { ({ Marp } = await import('@marp-team/marp-core')); } catch {
    stop(`--engine own には Marp Core が要ります。${HERE} で npm install を実行してください`);
  }
  const marp = new Marp({ html: true, inlineSVG: true, container: { tag: 'div', id: ':$p' }, script: { source: 'inline' } });
  if (theme.file) {
    const t = marp.themeSet.add(fs.readFileSync(theme.file, 'utf8'));
    marp.themeSet.default = t;
  }
  const { html, css, comments } = marp.render(text);
  // 題は Marp CLI と同じく、title: の指定、無ければ最初の h1（それも無ければ最初の見出し）
  const body = text.replace(/^---\r?\n[\s\S]*?\r?\n---/, '');
  const heading = (/^#\s+(.+)$/m.exec(body) || /^#{1,6}\s+(.+)$/m.exec(body) || [])[1] || '';
  // 見出しの中の改行（<br>）は空白に、ほかのタグは外してから題にする。そのままだとタブの題に <br> が文字で出る
  const plainHeading = heading.replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
  const title = frontMatter(text, 'title') || plainHeading || path.basename(md, '.md');
  /* <!-- transition: fan --> のように書いたページは、切り替えアニメ（src/transition.js）をそのページだけ替える。
     発表者ノートには出さず、そのページの svg の data-pv-transition へ移す */
  const TX = /^\s*transition\s*:\s*([a-z-]+)\s*$/i;
  const tx = comments.map((c) => (c.map((t) => TX.exec(t)?.[1]).find(Boolean) || '').toLowerCase());
  let n = 0;
  const marked = html.replace(/<svg data-marpit-svg=""/g, (m) => { const v = tx[n++]; return v ? `${m} data-pv-transition="${escapeHtml(v)}"` : m; });
  const notes = comments.map((c, i) => `<div class="bespoke-marp-note" data-index="${i}">${escapeHtml(c.filter((t) => !TX.test(t)).join('\n\n'))}</div>`).join('');
  return `<!DOCTYPE html><html lang="${escapeHtml(frontMatter(text, 'lang') || 'ja')}"><head><meta charset="UTF-8"><title>${escapeHtml(title)}</title>`
    + '<meta name="viewport" content="width=device-width,height=device-height,initial-scale=1.0">'
    + `<style>${css}</style></head><body>${marked}${notes}</body></html>`;
}

/* ── 画像を運べる形にする ──
   静的ホスティングの多くは、ページを1フォルダに閉じて配り、英数字の名前のファイルしか運べない。原稿のフォルダの外
   （../shared など）を指す画像、日本語のファイル名の画像、CSS の url() で読む画像を、中身のハッシュの名前で原稿の隣の
   present-assets/ へ写し、参照を付け替える。名前が中身で決まるので、画像を差し替えれば名前も変わり、古い写しを
   キャッシュから読まない。HTML へ base64 で埋め込む形は、デッキ1本が数十MBになって開くたびに遅いので取らない */
const KNOWN_EXT = new Set('png jpg jpeg gif svg webp avif ico bmp tif tiff mp4 webm mov m4v mp3 wav m4a ogg woff woff2 ttf otf css js json pdf html htm txt csv'.split(' '));

// 同じフォルダに並ぶ別の原稿（言語違いの版など）の発表用HTMLが指している写し。フォルダは共有なので、消すときに残す
function keptBySiblings(out) {
  const keep = new Set();
  for (const f of fs.readdirSync(path.dirname(out))) {
    if (!f.endsWith('.present.html') || f === path.basename(out)) continue;
    const t = fs.readFileSync(path.join(path.dirname(out), f), 'utf8');
    for (const m of t.matchAll(new RegExp(`${ASSETS_DIR}/([^"'\\s)]+)`, 'g'))) keep.add(m[1]);
  }
  return keep;
}

function externalize(html, base, keep) {
  const out = path.join(base, ASSETS_DIR);
  if (fs.existsSync(out)) {
    for (const old of fs.readdirSync(out, { withFileTypes: true })) if (old.isFile() && !keep.has(old.name)) fs.unlinkSync(path.join(out, old.name));
  }
  const cache = new Map();
  const cssRefs = [];
  const copy = (ref) => {
    if (!cache.has(ref)) {
      let rel = ref.split('#')[0].split('?')[0];
      try { rel = decodeURIComponent(rel); } catch {}
      const f = path.resolve(base, rel);
      const ext = path.extname(f).slice(1).toLowerCase();
      if (isFile(f) && KNOWN_EXT.has(ext)) {
        const name = `${sha(fs.readFileSync(f), 16)}.${ext}`;
        fs.mkdirSync(out, { recursive: true });
        fs.copyFileSync(f, path.join(out, name));
        cache.set(ref, `${ASSETS_DIR}/${name}`);
      } else cache.set(ref, null);
    }
    return cache.get(ref);
  };
  const local = (ref) => !/^(https?:|data:|blob:|#|\/\/|\/)/i.test(ref);
  html = html.replace(/(\bsrc=)"([^"]+)"/g, (m, pre, raw) => {
    const ref = unescapeHtml(raw);
    if (local(ref) && (ref.split('/').includes('..') || !/^[A-Za-z0-9._/-]+$/.test(ref))) {
      const n = copy(ref);
      if (n) return `${pre}"${n}"`;
    }
    return m;
  });
  // CSS の url() で読む画像はホスティング側が拾えないことがあるので、head に preload の link を足して運ばせる（先読みにもなる）
  html = html.replace(/url\((&quot;|["']?)(.+?)\1\)/g, (m, q, raw) => {
    const ref = unescapeHtml(raw).replace(/^["']+|["']+$/g, '');
    if (local(ref)) {
      const n = copy(ref);
      if (n) { if (!cssRefs.includes(n)) cssRefs.push(n); return `url(${q}${n}${q})`; }
    }
    return m;
  });
  return { html, preload: cssRefs };
}

// 原稿の隣に <原稿名>.pdf があれば、一覧の帯の「PDFをダウンロード」が使う隠しリンクを作る。無ければ空（ボタンも出ない）
function pdfLink(md) {
  const pdf = md.replace(/\.md$/i, '') + '.pdf';
  if (!isFile(pdf)) return '';
  const name = `${sha(fs.readFileSync(pdf), 16)}.pdf`;
  const dir = path.join(path.dirname(md), ASSETS_DIR);
  fs.mkdirSync(dir, { recursive: true });
  if (!isFile(path.join(dir, name))) fs.copyFileSync(pdf, path.join(dir, name));
  const st = fs.statSync(pdf), t = st.mtime;
  const at = `${t.getMonth() + 1}/${t.getDate()}（${'日月火水木金土'[t.getDay()]}）${t.getHours()}:${String(t.getMinutes()).padStart(2, '0')}`;
  return `<a id="pv-pdf" href="${ASSETS_DIR}/${name}" download="${escapeHtml(path.basename(pdf))}" data-at="${at}" data-size="${(st.size / 1e6).toFixed(1)}MB" hidden></a>`;
}

/* 進み具合のバーを区切るパート。設定の parts か、原稿の隣の <原稿名>.present-parts.txt（無ければ present-parts.txt）に
   「パート名: そのパートの先頭スライドの見出し（頭の数文字でよい）」を3〜4行書く。
   見出しが原稿に見つからない行があれば止める（気づかないままバーの区切りが減るのを防ぐ） */
function readParts(md, text, given) {
  let parts = given, where = '設定の parts';
  if (!parts) {
    const f = [md.replace(/\.md$/i, '') + '.present-parts.txt', path.join(path.dirname(md), 'present-parts.txt')].find(isFile);
    if (!f) return [];
    where = 'present-parts.txt';
    parts = [];
    for (let line of fs.readFileSync(f, 'utf8').split(/\r?\n/)) {
      line = line.trim();
      if (!line || line.startsWith('#')) continue;
      // 区切りは半角のコロン。無ければ全角のコロン
      const cut = line.includes(':') ? line.indexOf(':') : line.indexOf('：');
      parts.push(cut < 0 ? { name: line, head: '', line } : { name: line.slice(0, cut).trim(), head: line.slice(cut + 1).trim(), line });
    }
  }
  const squash = (t) => String(t).replace(/<[^>]+>|\s+/g, '');
  const heads = [...text.matchAll(/^#{1,2}\s+(.+)$/gm)].map((m) => squash(m[1]));
  const bad = parts.filter((p) => !p.name || !p.head || !heads.some((h) => h.startsWith(squash(p.head))));
  if (bad.length) stop(`${where} の次の行は、先頭スライドの見出しが原稿に見つかりません:\n` + bad.map((p) => `   ${p.line || `${p.name}: ${p.head}`}`).join('\n'));
  return parts.map((p) => ({ name: p.name, head: p.head }));
}

export async function write(deck, cli = {}) {
  const md = path.resolve(deck);
  if (!isFile(md)) stop(`原稿が見つかりません: ${md}`);
  const c = loadConfig(md, cli);
  const text = fs.readFileSync(md, 'utf8');
  const theme = findTheme(md, text, c.theme);
  const out = md.replace(/\.md$/i, '') + '.present.html';
  const view = path.join(HERE, 'dist', 'presenter-view.js');
  if (!isFile(view)) stop(`${view} がありません。${HERE} で npm install と npm run build を実行してください`);
  if (c.host && !isFile(path.resolve(c.host))) stop(`--host のファイルが見つかりません: ${c.host}`);

  let html = c.engine === 'own' ? await renderOwn(md, text, theme) : renderBespoke(md, theme, out);
  // 発表者ノートを使わないなら、全部空にする（Marp は指示以外の HTML コメントをすべてノートへ書き出す）
  if (!c.notes) html = html.replace(/(<div class="bespoke-marp-note"[^>]*>)[\s\S]*?(<\/div>)/g, '$1$2');
  const ext = externalize(html, path.dirname(md), keptBySiblings(out));
  html = ext.html;
  const parts = readParts(md, text, c.parts);
  // Python 版の書き出しと同じ並びの JSON にしておく（空白の入り方まで同じ）
  const partsJson = ('[' + parts.map((p) => `{"name": ${JSON.stringify(p.name)}, "head": ${JSON.stringify(p.head)}}`).join(', ') + ']').replace(/<\//g, '<\\/');
  const js = fs.readFileSync(view, 'utf8').replace(/<\/script/g, '<\\/script');
  const hostJs = c.host ? fs.readFileSync(path.resolve(c.host), 'utf8').replace(/<\/script/g, '<\\/script') : '';
  const tag = pdfLink(md)
    + (hostJs ? `<script id="presenter-host">${hostJs}</script>` : '')
    + `<script id="presenter-view">document.body.dataset.pvMinutes="${c.minutes}";`
    + (c.start ? `document.body.dataset.pvStart="${c.start}";` : '')
    + `document.body.dataset.pvSub=${inScript(c.subtitle || '')};`
    + `document.body.dataset.pvParts=${JSON.stringify(partsJson)};`
    + `document.body.dataset.pvChapterClass=${inScript(c.chapterClass)};`
    + `document.body.dataset.pvTheme=${inScript(frontMatter(text, 'theme') || '')};`
    + (c.heading === 'first' ? 'document.body.dataset.pvHeading="first";' : '')
    + `\n${js}</script>`;
  /* head に入れる起動用の断片（lib/boot.html・lib/light.html）
     - URL をそのまま開いたら、最初は一覧にする。1枚表示は投影画面の窓（名前 pv-audience）だけで使う
     - 操作画面は、部品がそろうまで隠す（解くのは画面の部品。html に pv-ready を付ける）
     - どの画面も、送りの部品が body に data-bespoke-view を付けるまでは隠す（素の並びが一瞬見えるのを防ぐ）
     - 一覧は横3列で窓の幅いっぱいに並べ、細い窓では2列・1列に落とす
     - 1枚表示と一覧を、操作画面と同じ白ベースにする。全画面の投影では、画面の比の差で出る余りを黒にする
     - 一覧の影は filter ではなく box-shadow で付ける（filter の影は、スクロール中にページごとの描き直しが走って重い）
     - 一覧を開いた直後、選んでいるページを画面の中央へ寄せる（まだスクロールしていないときだけ） */
  const boot = fs.readFileSync(path.join(HERE, 'lib', 'boot.html'), 'utf8') + fs.readFileSync(path.join(HERE, 'lib', 'light.html'), 'utf8')
    + ext.preload.map((p) => `<link rel="preload" as="image" href="${p}">`).join('');
  const h = html.indexOf('</head>'), b = html.lastIndexOf('</body>');
  if (h < 0 || b < 0) stop('書き出したHTMLの形が想定と違います（</head> か </body> がありません）');
  html = html.slice(0, h) + boot + html.slice(h, b) + tag + html.slice(b);
  fs.writeFileSync(out, html);
  const pages = (html.match(/<svg[^>]*data-marpit-svg/g) || []).length;
  const url = pathToFileURL(out).href + '?view=presenter';
  return { out, pages, url, minutes: c.minutes, start: c.start, theme: theme.label, engine: c.engine };
}
export { Stop };
