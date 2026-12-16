import { pageUrl, toast, activePage } from './core.js';
import { host, corners } from './host.js';
import { project } from './project.js';
import overviewCss from './css/overview.css';
import numbersCss from './css/overview-numbers.css';

/* 一覧の帯のボタンに添える絵（線の太さと大きさをそろえた 20×20 の枠） */
const svg = (d) => `<svg class="pv-ic" viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ICON = {
  cols2: svg('<rect x="2.5" y="4" width="6.5" height="12" rx="1.5"/><rect x="11" y="4" width="6.5" height="12" rx="1.5"/>'),
  cols3: svg('<rect x="1.8" y="4" width="4.6" height="12" rx="1.2"/><rect x="7.7" y="4" width="4.6" height="12" rx="1.2"/><rect x="13.6" y="4" width="4.6" height="12" rx="1.2"/>'),
  one: svg('<rect x="2.5" y="4.5" width="15" height="11" rx="1.6"/>'),
  project: svg('<rect x="2.5" y="3.5" width="15" height="10" rx="1.6"/><path d="M7 17h6M10 13.5V17"/>'),
  folder: svg('<path d="M2.5 6.2c0-.9.7-1.7 1.6-1.7h3.6l1.8 1.9h6.4c.9 0 1.6.7 1.6 1.6v6.5c0 .9-.7 1.6-1.6 1.6H4.1c-.9 0-1.6-.7-1.6-1.6z"/>'),
  download: svg('<path d="M10 3v9M6.5 8.8 10 12.3l3.5-3.5M3.5 14.5v1.2c0 .7.6 1.3 1.3 1.3h10.4c.7 0 1.3-.6 1.3-1.3v-1.2"/>'),
};

/* 一覧（窓に直接開いたもの）：上の帯に「1枚ずつ見る」と「投影」を置く。Marp 標準では、一覧は1枚表示の上に重ねる
   前提なので、直接開くと閉じるボタンが出ず、どこへも戻れなかった。
   ページは1回押すと選び、2回押すとそのページから1枚ずつ見る */
export function initOverview() {
  if (window.frameElement?.closest('.bespoke-marp-overview')) return; // 1枚表示の上に重ねた Marp 標準の一覧
  const st = document.createElement('style');
  st.textContent = overviewCss;
  document.head.appendChild(st);
  const bar = document.createElement('header');
  bar.id = 'pv-ov';
  bar.className = 'bespoke-marp-overview-header';
  bar.innerHTML = '<div class="pv-ov-head"><div class="pv-ov-title"></div><div class="pv-ov-sub"></div></div><div class="pv-ov-btns"><button class="pv-ov-aud">投影</button><button class="ghost pv-ov-one">1枚ずつ見る</button></div>';
  /* 2行目：資料の1行説明（書き出すときの --subtitle）と枚数。右端：原稿の隣に PDF があればダウンロードのボタン。
     スマホでは2行目をボタンの下へ折り返す */
  const subLine = document.body.dataset.pvSub || '';
  const slideCount = document.querySelectorAll('.bespoke-marp-parent > svg.bespoke-marp-slide').length;
  bar.querySelector('.pv-ov-sub').textContent = subLine ? `${subLine}・全${slideCount}スライド` : '';
  const canDownload = host.canDownload ? !!host.canDownload() : true;
  const pdf = document.getElementById('pv-pdf');
  if (canDownload && pdf) {
    const dl = document.createElement('a');
    dl.className = 'pv-ov-dl';
    dl.href = pdf.getAttribute('href');
    dl.download = pdf.getAttribute('download') || '';
    dl.innerHTML = '<span class="pv-dl-pre">PDFを</span>ダウンロード';  // スマホでは3つが1行に収まるよう「PDFを」を省く
    dl.title = `${pdf.dataset.at} の版・${pdf.dataset.size}`;
    dl.addEventListener('click', () => toast(`${pdf.dataset.at} の版の PDF（${pdf.dataset.size}）をダウンロードしています`, 4000));
    bar.querySelector('.pv-ov-btns').appendChild(dl);
  }
  /* 列数の切り替え（2列｜3列）。3列だとモニターの幅によってスライドの中が読みにくいので、ワンクリックで2列にできる
     ようにした。選んだ列数はブラウザが覚え、ほかのデッキも同じ列数で開く。
     幅900px以下はもともと2列以下になるので、CSS で切り替えごと隠す */
  const COLS_KEY = 'pv-overview-cols';
  const cols = document.createElement('div');
  cols.className = 'pv-ov-cols';
  cols.setAttribute('role', 'group');
  cols.setAttribute('aria-label', '一覧の列数');
  cols.innerHTML = `<button data-cols="2" title="2列" aria-label="2列">${ICON.cols2}</button><button data-cols="3" title="3列" aria-label="3列">${ICON.cols3}</button>`;
  const setCols = (n, remember) => {
    document.body.classList.toggle('pv-cols-2', n === 2);
    cols.querySelectorAll('button').forEach((b) => {
      const on = Number(b.dataset.cols) === n;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', String(on));
    });
    if (remember) try { localStorage.setItem(COLS_KEY, String(n)); } catch {}
  };
  let savedCols = 3;
  try { if (localStorage.getItem(COLS_KEY) === '2') savedCols = 2; } catch {}
  setCols(savedCols, false);
  cols.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    b.blur();
    setCols(Number(b.dataset.cols), true);
    dispatchEvent(new Event('resize'));  // 番号の札を置き直す
    // 列数が変わると選んでいたページが画面の外へ動くので、そのページを画面の真ん中へ戻す
    const cur = document.querySelectorAll('.bespoke-marp-parent > svg.bespoke-marp-slide')[activePage() - 1];
    if (cur) Element.prototype.scrollIntoView.call(cur, { block: 'center' });
  });
  bar.querySelector('.pv-ov-btns').prepend(cols);
  // 置き場ごとのボタン（別の形式のダウンロード、手元の置き場のコピーなど）は、差し込み口から足す
  host.overviewBar?.({ bar, buttons: bar.querySelector('.pv-ov-btns'), toast, canDownload });
  /* 帯の操作は右上の1つの島にまとめ、色の付いた「投影」を島の右端に置く。
     置き場ごとに足したボタンにも、種類ごとの絵を左に添えて形をそろえる */
  const btns = bar.querySelector('.pv-ov-btns');
  // 文字（「PDFを」＋「ダウンロード」のように分かれたものも）を1つにくるんでから絵を足す。くるまないと絵と文字の間隔が文字の中にも入る
  const label = (el, icon) => {
    const t = document.createElement('span');
    t.className = 'pv-lbl';
    t.append(...el.childNodes);
    el.append(t);
    el.insertAdjacentHTML('afterbegin', icon);
    if (!el.title) el.title = t.textContent;  // スマホ幅では絵だけになるので、名前は title で残す
    el.setAttribute('aria-label', t.textContent);
  };
  btns.querySelectorAll('a.pv-ov-dl').forEach((a) => label(a, ICON.download));
  btns.querySelectorAll('.pv-ov-copy').forEach((b) => label(b, ICON.folder));
  label(btns.querySelector('.pv-ov-one'), ICON.one);
  const aud = btns.querySelector('.pv-ov-aud');
  label(aud, ICON.project);
  btns.appendChild(aud);
  bar.querySelector('.pv-ov-title').textContent = document.title.replace(/^\[Overview\]\s*-?\s*/, '').replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
  // 別のページの枠（iframe）に入れて見せると、Marp は「1枚表示の上に重ねた一覧」と取り違えて、閉じるボタンだけの
  // 帯をこちらの帯の上へもう1枚重ねる（押しても戻れない）。それを外し、置き場が左右上の角にボタンを重ねるなら両端を空ける
  document.querySelectorAll('.bespoke-marp-overview-header:not(#pv-ov)').forEach((n) => n.remove());
  if (corners) bar.classList.add('pv-framed');
  document.body.prepend(bar);
  // 帯の高さ（2行目の折り返しで変わる）に合わせて、一覧の先頭の余白を取る
  const fitTop = () => document.body.style.setProperty('--pv-ov-h', `${bar.offsetHeight}px`);
  fitTop();
  new ResizeObserver(fitTop).observe(bar);
  for (const t of ['keydown', 'keyup', 'keypress']) bar.addEventListener(t, (e) => e.stopPropagation());
  bar.querySelector('.pv-ov-one').addEventListener('click', () => { location.href = pageUrl('presenter', activePage()); });
  // 一覧で「投影」を押したら、2画面ではこの窓が操作画面になる。1画面ではこの窓がそのまま全画面のスライドになる
  bar.querySelector('.pv-ov-aud').addEventListener('click', (e) => { e.currentTarget.blur(); project(activePage(), true); });
  /* 探している最中は勝手にスクロールさせない。Marp 標準の一覧は、ページが変わるたび（投影の窓など、同期している
     ほかの窓で変わったときも）そのページへ滑らかにスクロールするので、過去のページを探している途中で引き戻された。手で動かしてから3秒は止め、矢印キーで選び直したときだけは追いかける */
  let handAt = 0, keyAt = 0;
  for (const t of ['wheel', 'touchmove']) addEventListener(t, () => { handAt = Date.now(); }, { passive: true });
  addEventListener('keydown', () => { keyAt = Date.now(); }, true);
  document.querySelectorAll('.bespoke-marp-parent > svg.bespoke-marp-slide').forEach((svg, i) => {
    svg.scrollIntoView = function (o) {
      if (Date.now() - keyAt < 600 || Date.now() - handAt > 3000) Element.prototype.scrollIntoView.call(this, o);
    };
    svg.addEventListener('dblclick', () => { location.href = pageUrl('presenter', i + 1); });
  });
  /* 各ページの番号を、縦スクロール版と同じくスライドの外（左上）にさりげなく出す。スライド右下のページ番号は
     3列の升では小さすぎて読めず、「◯枚目を直して」と指示を出すときに数えることになった。
     スライドの上に重ねると見出しが隠れるので、升の上の行間に置く。svg には擬似要素を
     付けられないので、一覧の格子の上へ絶対配置の札を足し、升の位置が変わるたびに置き直す */
  const grid = document.querySelector('.bespoke-marp-parent');
  const slides = [...grid.querySelectorAll(':scope > svg.bespoke-marp-slide')];
  const nst = document.createElement('style');
  nst.textContent = numbersCss;
  document.head.appendChild(nst);
  const tags = slides.map((_, i) => {
    const t = document.createElement('div');
    t.className = 'pv-num';
    t.textContent = i + 1;
    grid.appendChild(t);
    return t;
  });
  const placeNums = () => {
    const g = grid.getBoundingClientRect();
    slides.forEach((svg, i) => {
      const r = svg.getBoundingClientRect();
      const s = tags[i].style;
      s.left = `${r.left - g.left + grid.scrollLeft - grid.clientLeft}px`;
      s.top = `${r.top - g.top + grid.scrollTop - grid.clientTop}px`;
    });
  };
  placeNums();
  new ResizeObserver(placeNums).observe(grid);
  addEventListener('resize', placeNums);
}
