import { pageUrl, toast, activePage } from './core.js';
import { host, corners } from './host.js';
import { project } from './project.js';
import overviewCss from './css/overview.css';
import numbersCss from './css/overview-numbers.css';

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
  // 置き場ごとのボタン（別の形式のダウンロード、手元の置き場のコピーなど）は、差し込み口から足す
  host.overviewBar?.({ bar, buttons: bar.querySelector('.pv-ov-btns'), toast, canDownload });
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
