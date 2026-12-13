/* 送りの部品（自前）。Marp Core が描いたスライド（1枚＝1つの svg）を、1枚ずつ送る・一覧に並べる・操作画面の枠に入れる。
   Marp CLI の標準の部品（bespoke）を使わずに書き出したHTML（--engine own）でだけ動く。標準の部品で書き出したHTMLでは、
   そちらが先に body へ data-bespoke-view を付けているので何もしない。

   画面の部品（一覧・操作画面・投影）は、次の決まりだけを見て動く。標準の部品と同じ名前にそろえてあるので、どちらで
   書き出したHTMLでも同じ画面のコードが動く。
   - body[data-bespoke-view]   画面の種類。""（1枚表示＝投影画面）・overview（一覧）・presenter（操作画面）。URL の ?view= で決まる
   - .bespoke-marp-parent > svg.bespoke-marp-slide   スライド。いまのページに .bespoke-marp-active が付く
   - URL の #N                 いまのページ（1始まり）。location.hash を書き換えるとそのページへ移る
   - document の keydown       ← → ↑ ↓・PageUp/Down・スペース・Home/End で送る（一覧では ↑ ↓ が段の移動）
   - [data-bespoke-marp-fragment]  1つずつ出す箇条書き。まだ出していないものが inactive
   - .bespoke-marp-note[data-index]  発表者ノート。操作画面では、いまのページの分に .active が付く
   同じ同期キー（URL の ?sync=）を持つ窓どうしは、BroadcastChannel でいまのページをそろえる。 */
import css from './css/engine.css';

export function startEngine() {
  if (document.body.hasAttribute('data-bespoke-view')) return;
  const parent = document.getElementById(':$p');
  const slides = parent ? [...parent.querySelectorAll(':scope > svg[data-marpit-svg]')] : [];
  if (!slides.length) return;
  document.body.dataset.pvEngine = 'own'; // 画面の部品が、送りの部品の違い（スワイプを拾うか）を見分ける印
  const st = document.createElement('style');
  st.textContent = css;
  document.head.prepend(st); // テーマと画面の部品のスタイルが後ろから上書きできるよう、先頭に置く

  const v = new URLSearchParams(location.search).get('view');
  const view = v === 'overview' || v === 'presenter' ? v : '';
  parent.classList.add('bespoke-marp-parent');
  for (const s of slides) s.classList.add('bespoke-marp-slide');
  // 1つずつ出す箇条書き（data-marpit-fragment の番号順）
  const frags = slides.map((s) => [...s.querySelectorAll('[data-marpit-fragment]')]
    .sort((a, b) => Number(a.dataset.marpitFragment) - Number(b.dataset.marpitFragment)));
  const notes = [...document.querySelectorAll('.bespoke-marp-note')];

  if (view === 'presenter') {
    const box = document.createElement('div');
    box.className = 'bespoke-marp-presenter-container';
    const noteBox = document.createElement('div');
    noteBox.className = 'bespoke-marp-presenter-note-container';
    const wrap = document.createElement('div');
    wrap.className = 'bespoke-marp-presenter-note-wrapper';
    wrap.append(...notes);
    noteBox.appendChild(wrap);
    parent.replaceWith(box);
    box.append(parent, noteBox);
  }

  const last = slides.length - 1;
  const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
  const fromHash = () => clamp((parseInt(location.hash.slice(1), 10) || 1) - 1, 0, last);
  let cur = -1, step = 0;
  /* そろえるのは、同じ同期キーを持つ窓どうしだけ（別のタブで開いた同じ資料まで一緒に動かさないため）。キーは URL の ?sync= で
     引き継ぎ、無ければこの窓で新しく作って history.state に置く。画面を行き来するリンク（core.js の pageUrl）がそこから拾う */
  let syncKey = new URLSearchParams(location.search).get('sync') || history.state?.marpBespokeSyncKey;
  if (!syncKey) syncKey = Math.random().toString(36).slice(2, 10);
  history.replaceState({ ...history.state, marpBespokeSyncKey: syncKey }, '');
  const chan = 'BroadcastChannel' in window ? new BroadcastChannel(`pv-deck:${location.pathname}:${syncKey}`) : null;

  const show = (i, f, { tell = true, scroll = true } = {}) => {
    i = clamp(i, 0, last);
    f = clamp(f, 0, frags[i].length);
    const moved = i !== cur;
    if (!moved && f === step) return;
    const from = cur;
    cur = i; step = f;
    slides.forEach((s, k) => {
      s.classList.toggle('bespoke-marp-active', k === i);
      frags[k].forEach((el, n) => { el.dataset.bespokeMarpFragment = k < i || (k === i && n < f) ? 'active' : 'inactive'; });
    });
    for (const n of notes) n.classList.toggle('active', Number(n.dataset.index) === i);
    if (fromHash() !== i || !location.hash) history.replaceState(history.state, '', location.pathname + location.search + '#' + (i + 1));
    if (moved && scroll && view === 'overview') slides[i].scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    if (tell) chan?.postMessage({ i, f });
    // ページが替わったことを知らせる（切り替えアニメ transition.js が受ける）
    if (moved) document.dispatchEvent(new CustomEvent('pv-slide', { detail: { from, to: i } }));
  };
  const next = () => {
    if (view !== 'overview' && step < frags[cur].length) show(cur, step + 1);
    else if (cur < last) show(cur + 1, 0);
  };
  const prev = () => {
    if (view !== 'overview' && step > 0) show(cur, step - 1);
    else if (cur > 0) show(cur - 1, view === 'overview' ? 0 : frags[cur - 1].length);
  };

  document.body.dataset.bespokeView = view;
  show(fromHash(), 0, { tell: false, scroll: false });
  addEventListener('hashchange', () => { if (fromHash() !== cur) show(fromHash(), 0); });
  chan?.addEventListener('message', (e) => {
    if (e.data?.hello) chan.postMessage({ i: cur, f: step });
    else if (Number.isInteger(e.data?.i)) show(e.data.i, e.data.f || 0, { tell: false });
  });
  // あとから開いた窓は、先に開いている窓のページと箇条書きの出し具合に合わせる
  chan?.postMessage({ hello: true });

  // 一覧の1段に並ぶ枚数（↑ ↓ で動く量）
  const columns = () => { const top = slides[0].getBoundingClientRect().top; return slides.filter((s) => Math.abs(s.getBoundingClientRect().top - top) < 2).length || 1; };
  document.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target?.closest?.('input,textarea,select,[contenteditable]')) return;
    const ov = view === 'overview';
    const act = {
      ArrowRight: next, PageDown: next, ArrowLeft: prev, PageUp: prev,
      ArrowDown: ov ? () => show(Math.min(last, cur + columns()), 0) : next,
      ArrowUp: ov ? () => show(Math.max(0, cur - columns()), 0) : prev,
      ' ': e.shiftKey ? prev : next,
      Home: () => show(0, 0), End: () => show(last, 0),
    }[e.key];
    if (act) { e.preventDefault(); act(); return; }
    if (!ov && view === '' && (e.key === 'f' || e.key === 'F')) {
      if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen?.().catch(() => {});
    }
  });
  if (view === 'overview') slides.forEach((s, i) => s.addEventListener('click', () => show(i, 0)));
  if (view === '') {
    // 1枚表示は、タッチの横スワイプでも送れる
    let x0 = null;
    addEventListener('touchstart', (e) => { x0 = e.touches.length === 1 ? e.touches[0].clientX : null; }, { passive: true });
    addEventListener('touchend', (e) => {
      if (x0 === null) return;
      const dx = e.changedTouches[0].clientX - x0;
      x0 = null;
      if (Math.abs(dx) > 50) (dx < 0 ? next : prev)();
    }, { passive: true });
  }
}
