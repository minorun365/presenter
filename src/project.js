import { pageUrl, chan, toast } from './core.js';
import stageCss from './css/stage.css';
import phoneCss from './css/phone-stage.css';

/* 投影：PowerPoint と同じく、ボタン1回で投影画面をもう1枚のディスプレイへ出す。押した窓はそのまま
   手元の操作画面として残す。
   - ディスプレイが2枚：Window Management API（初回だけ Chrome が「ウィンドウの管理」の許可を聞く）で、投影画面の窓を
     もう1枚のディスプレイいっぱいに開く。開いた直後は投影画面の窓にキー入力が向くので、そこで Enter（どのキーでも）を
     押すと全画面になり、キー入力は操作画面へ戻る。ページから「最初から全画面の窓」を開く手段は Chrome に無い
     （fullscreen popups は開発中止）ため、全画面にはその窓での1回のキー操作が要る。Chrome の設定で「自動全画面」を
     許可したサイトなら、キーを待たずに全画面になる
   - ディスプレイが1枚（screen.isExtended が false）：投影画面を画面いっぱいの別の窓で開き、その窓だけを全画面にする。
     押した窓（ほかのタブを持つ Chrome の窓）は全画面にしない。押した窓ごと全画面にすると、配信ツールや別のデモのタブへ
     戻れなくなり、タブへ戻ると今度は全画面のスライドが見えなくなる（配信しながら別のタブも共有するときに困る）。
     別の窓が開けない（ポップアップを止めている）ときだけ、押した窓を全画面にする
   - ディスプレイが2枚あるのに許可しなかった・全画面にできない枠の中：投影画面を普通の別窓で開く
   - 別のサイトの枠の中で、ディスプレイの枚数が見えない（枠に allow="window-management" が無い）：枠を出て開き直す（下の blindFrame）
   投影画面の窓と操作画面は BroadcastChannel で互いの有無を伝え合い、操作画面のボタンを「投影を終える」に切り替える */
let screensInfo = null;
if ('getScreenDetails' in window) {
  navigator.permissions?.query({ name: 'window-management' })
    .then((p) => (p.state === 'granted' ? window.getScreenDetails() : null))
    .then((d) => { if (d) screensInfo = d; }).catch(() => {});
}
/* 別のサイトの枠（iframe）の中で、枠に allow="window-management" が無いと、Chrome は枠の中の screen.isExtended を
   false にし、getScreenDetails() も断る。そのまま信じると、ディスプレイが2枚あっても1枚と判断して、投影画面を
   手元の画面に開いてしまう（置き場のトップページが、別ホストのページを枠で見せる形で起きた）。
   枠の中からはディスプレイの枚数が分からないので、枠を出てページそのものを開き直し、そこでもう一度押してもらう */
const blindFrame = () => {
  if (window.top === window) return false;
  try {
    const fp = document.featurePolicy || document.permissionsPolicy;
    if (fp?.allowsFeature) return !fp.allowsFeature('window-management');
  } catch {}
  return false;
};
const OUT = 'pvout';
if (new URLSearchParams(location.search).has(OUT)) {
  const q = new URLSearchParams(location.search);
  q.delete(OUT);
  try { history.replaceState(history.state, '', location.pathname + '?' + q.toString() + location.hash); } catch {}
  addEventListener('load', () => toast('別のディスプレイへ出せるよう、このページを直接開き直しました。もう一度「投影」を押してください', 12000));
}
const leaveFrame = (page) => {
  const u = new URL(pageUrl(new URLSearchParams(location.search).get('view') || '', page), location.href);
  u.searchParams.set(OUT, '1');
  try { window.top.location.href = u.href; return true; } catch { return false; }
};
const openAudience = (page, scr) => {
  const geo = scr ? `,left=${scr.availLeft},top=${scr.availTop},width=${scr.availWidth},height=${scr.availHeight}` : ',width=1280,height=760';
  const w = window.open('', 'pv-audience', 'popup' + geo);
  if (!w) return null;
  /* 開いたままの投影窓が残っていても、押すたびに今の版・今のページ・今の同期キーで開き直す。開き直さずに使い回すと、
     発表中に資料を差し替えたとき投影窓だけ古い版のまま残り、同じページ番号でも違うスライドが映った */
  w.location.href = pageUrl('', page);
  if (scr) { try { w.moveTo(scr.availLeft, scr.availTop); w.resizeTo(scr.availWidth, scr.availHeight); } catch {} }
  // 開いた直後は Chrome が押した側の窓を前面に戻すので、クリックの効き目が残っているうちに何度か投影画面の窓を前へ出す
  //
  w.focus();
  for (const ms of [150, 500, 1000]) setTimeout(() => { try { if (!w.closed) w.focus(); } catch {} }, ms);
  return w;
};
/* 1画面の発表：PowerPoint のスライドショーと同じく、「投影」を押した窓そのものを全画面のスライドにする。
   始めるのは「投影」の1回、送るのは ← →、終えるのは Esc。別の窓も、Enter の押し直しも、手元の小窓も作らない。
   オンライン会議では、画面全体でもこの窓でも、共有を始めてから「投影」を押せばそのまま映る。
   全画面にするのはスライドの入れ物（.bespoke-marp-parent）で、いまのページだけを画面いっぱいに出す。ページ送りは
   同じ文書の Marp がそのまま行うので、窓どうしの同期が要らない。一覧でも操作画面でも同じ動きにする */
const singleScreen = () => window.screen.isExtended === false;
const stage = () => document.querySelector('.bespoke-marp-parent');
export const present = () => {
  const el = stage();
  if (!el?.requestFullscreen || !document.fullscreenEnabled) return null;
  if (!document.getElementById('pv-stage-css')) {
    /* 全画面にはスライド以外を何も出さない（残り時間も出さない）。
       マウスの矢印も、2秒動かさなければ消す。動かせばまた出る */
    const st = document.createElement('style');
    st.id = 'pv-stage-css';
    st.textContent = stageCss;
    document.head.appendChild(st);
    /* 前後のページを、いまのページの真後ろで描き終えた状態にしておく。
       以前は映していないページを display:none にしていたので、押すたびに写真入りの図とぼかしを4Kで塗り直していた。
       オンライン会議の画面共有とビデオで描画が混んでいると、その塗り直しが後回しになり、切り替わりまで3〜4秒かかった。
       いまのページと前後のページはそれぞれ別の層（will-change）にしてあるので、送ったときは重なりの順を入れ替えるだけで済む */
    const slides = [...el.querySelectorAll(':scope > svg.bespoke-marp-slide')];
    const near = () => {
      const on = document.fullscreenElement === el;
      const cur = slides.findIndex((s) => s.classList.contains('bespoke-marp-active'));
      slides.forEach((s, i) => s.classList.toggle('pv-near', on && cur >= 0 && Math.abs(i - cur) === 1));
    };
    for (const s of slides) new MutationObserver(near).observe(s, { attributes: true, attributeFilter: ['class'] });
    document.addEventListener('fullscreenchange', near);
    let still = 0;
    const wake = () => {
      el.classList.remove('pv-still');
      clearTimeout(still);
      if (document.fullscreenElement === el) still = setTimeout(() => el.classList.add('pv-still'), 2000);
    };
    el.addEventListener('mousemove', wake);
    document.addEventListener('fullscreenchange', wake);
  }
  return el.requestFullscreen();
};
// 一覧では ↑↓ が段の移動になる。全画面の間は、PowerPoint と同じく ↑↓・PageUp/Down・スペースも1枚ずつの送りにする
addEventListener('keydown', (e) => {
  if (document.fullscreenElement !== stage() || document.body.dataset.bespokeView !== 'overview') return;
  const k = { ArrowDown: 'ArrowRight', PageDown: 'ArrowRight', ' ': 'ArrowRight', ArrowUp: 'ArrowLeft', PageUp: 'ArrowLeft' }[e.key];
  if (!k || !e.isTrusted) return;
  e.preventDefault(); e.stopImmediatePropagation();
  document.dispatchEvent(new KeyboardEvent('keydown', { key: k, code: k, keyCode: k === 'ArrowRight' ? 39 : 37, which: k === 'ArrowRight' ? 39 : 37, bubbles: true }));
}, true);
// 全画面を終えたら（Esc）、一覧ではいまのページの位置へ戻す
document.addEventListener('fullscreenchange', () => {
  if (!document.fullscreenElement && document.body.dataset.bespokeView === 'overview') {
    const a = document.querySelector('.bespoke-marp-parent > svg.bespoke-marp-active');
    if (a) Element.prototype.scrollIntoView.call(a, { block: 'center' });
  }
});
/* スマホ：スマホからプロジェクターへ映す場面はまず無いので、別の窓もディスプレイの枚数も見ない。「投影」を押したら、
   その場でスライドだけを画面いっぱいに横向きで出す（手元で発表の形を確かめる・人に見せる用）。
   - 全画面と横向きの固定は、できる端末（Android の Chrome など）でだけ使う。iPhone の Safari は要素の全画面も向きの固定も
     無いので、縦持ちのままならスライドの入れ物を90度回して画面いっぱいに出す（端末を横にすれば回さずに出る）
   - 送るのは画面のタップ（左3割で前へ、それ以外で次へ）と横スワイプ。回して出しているときは、スライドの向きで左右を取る
   - 終えるのは右上の「投影を終える」（出した直後とタップのたびに3秒だけ出る。隠れているときに右上を押すと、送らずにボタンだけ出る）か Esc */
const coarse = () => window.matchMedia?.('(pointer: coarse)').matches;
export const isPhone = () => !!coarse() && Math.min(window.screen.width, window.screen.height) <= 600;
let phoneOn = false;
const turned = () => window.innerHeight > window.innerWidth; // 縦持ちのまま、入れ物を回して出しているか
const pkey = (k) => document.dispatchEvent(new KeyboardEvent('keydown', { key: k, code: k, keyCode: k === 'ArrowRight' ? 39 : 37, which: k === 'ArrowRight' ? 39 : 37, bubbles: true }));
export const phoneStage = () => {
  const el = stage();
  if (!el || phoneOn) return;
  if (!document.getElementById('pv-pstage-css')) {
    const st = document.createElement('style');
    st.id = 'pv-pstage-css';
    st.textContent = phoneCss;
    document.head.appendChild(st);
    const close = document.createElement('button');
    close.className = 'pv-pclose';
    close.textContent = '投影を終える';
    el.appendChild(close);
    let hide = 0;
    const show = () => { el.classList.add('pv-pshow'); clearTimeout(hide); hide = setTimeout(() => el.classList.remove('pv-pshow'), 3000); };
    el.pvShow = show;
    close.addEventListener('click', (e) => { e.stopPropagation(); endPhone(); }, true);
    // 一覧ではスライドを押すと選ぶ・2回押すと1枚ずつの画面へ移る。投影の間はそれを止め、タップを送りにする
    el.addEventListener('click', (e) => {
      if (!phoneOn || e.target === close) return;
      e.stopPropagation(); e.preventDefault();
      // スライドの向きでの位置（左上が 0,0）。回して出しているときは、画面の上がスライドの左、画面の右がスライドの上
      const u = turned() ? e.clientY / window.innerHeight : e.clientX / window.innerWidth;
      const v = turned() ? 1 - e.clientX / window.innerWidth : e.clientY / window.innerHeight;
      // 「投影を終える」が隠れているときに右上を押したら、ボタンを出すだけにする（終えるつもりの指で送らない）
      if (!el.classList.contains('pv-pshow') && u > 0.75 && v < 0.25) { show(); return; }
      pkey(u < 0.3 ? 'ArrowLeft' : 'ArrowRight');
      show();
    }, true);
    el.addEventListener('dblclick', (e) => { if (phoneOn) { e.stopPropagation(); e.preventDefault(); } }, true);
    /* スワイプは入れ物の捕捉の段階で受けて先へ流さない。Marp CLI の標準の部品も同じ入れ物でスワイプを拾い、
       回して出しているときは画面の横方向で取るので、送りが二重になったり向きが逆になったりする */
    let t0 = null;
    el.addEventListener('touchstart', (e) => { if (!phoneOn) return; e.stopPropagation(); t0 = e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null; }, { capture: true, passive: true });
    el.addEventListener('touchmove', (e) => { if (phoneOn) e.stopPropagation(); }, { capture: true, passive: true });
    el.addEventListener('touchend', (e) => {
      if (!phoneOn) return;
      if (e.target !== close) e.stopPropagation();
      if (!t0) return;
      const t = e.changedTouches[0];
      const d = turned() ? t.clientY - t0.y : t.clientX - t0.x; // スライドの横方向の動き
      const o = turned() ? t.clientX - t0.x : t.clientY - t0.y;
      t0 = null;
      if (Math.abs(d) > 50 && Math.abs(d) > Math.abs(o)) { e.preventDefault(); pkey(d < 0 ? 'ArrowRight' : 'ArrowLeft'); show(); }
    }, { capture: true });
    addEventListener('keydown', (e) => { if (phoneOn && e.key === 'Escape') endPhone(); });
    // Android の戻る操作などで全画面が外れたら、投影も終える
    document.addEventListener('fullscreenchange', () => { if (phoneOn && !document.fullscreenElement && el.pvFs) endPhone(); });
  }
  phoneOn = true;
  el.pvFs = false;
  requestAnimationFrame(() => webkitTurned(el));
  el.classList.add('pv-pstage');
  document.documentElement.classList.add('pv-pstage-on');
  el.pvShow();
  const fs = document.documentElement.requestFullscreen?.({ navigationUI: 'hide' });
  fs?.then(() => { el.pvFs = true; return window.screen.orientation?.lock?.('landscape'); }).catch(() => {});
};
/* Safari の SVG の回避策（Marp の marpit-svg-polyfill）は、スライドの中身（foreignObject の section）の拡大と位置を、
   画面上の位置（getScreenCTM）から毎フレーム計算し直す。縦持ちで入れ物を90度回すと、その回転まで中身へ足すので、
   中身だけがさらに90度回って、さかさまで大きくはみ出した（iPhone の Safari で起きた）。回しているあいだは、
   回す前のスライドの枠（入れ物の幅と高さ）から拡大と位置を出し直して、回避策のあとに上書きする */
const webkitTurned = (el) => {
  if (!phoneOn) return;
  const svg = turned() && el.querySelector(':scope > svg.bespoke-marp-slide.bespoke-marp-active');
  if (svg) {
    const vb = svg.viewBox.baseVal, w = el.clientWidth, h = el.clientHeight;
    const k = Math.min(w / vb.width, h / vb.height);
    const m = `matrix(${k}, 0, 0, ${k}, ${(w - vb.width * k) / 2}, ${(h - vb.height * k) / 2}) translateZ(0.0001px)`;
    for (const sec of svg.querySelectorAll(':scope > foreignObject > section')) {
      if (sec.style.transform.includes('matrix') && sec.style.transform !== m) sec.style.transform = m;
    }
  }
  requestAnimationFrame(() => webkitTurned(el));
};
const endPhone = () => {
  const el = stage();
  if (!phoneOn || !el) return;
  phoneOn = false;
  el.classList.remove('pv-pstage', 'pv-pshow');
  document.documentElement.classList.remove('pv-pstage-on');
  try { window.screen.orientation?.unlock?.(); } catch {}
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  el.dispatchEvent(new CustomEvent('pv-pstage-end', { bubbles: true }));
};
export const project = async (page, becomePresenter) => {
  if (isPhone()) { phoneStage(); return; }
  // 枠の中からディスプレイの枚数が見えないときは、何も開かずに枠を出る（出られなければ、下の1画面の動きへ進む）
  if (blindFrame() && leaveFrame(page)) return;
  /* 1画面：投影画面を画面いっぱいの別の窓で開く。全画面にするのはその窓の中で（最初のキーかボタン）。
     押した窓はほかのタブを持ったまま残す。窓が開けなかったときだけ、押した窓を全画面にする */
  if (singleScreen()) {
    const w = openAudience(page, window.screen);
    if (w) {
      toast('投影画面の窓を開きました。その窓で Enter（どのキーでも）を押すと、その窓だけが全画面になります', 8000);
      return;
    }
    const req = present();
    if (req) { try { await req; return; } catch {} }
  }
  const asked = !singleScreen() && !screensInfo && 'getScreenDetails' in window;
  if (asked) { try { screensInfo = await window.getScreenDetails(); } catch { screensInfo = null; } }
  const other = screensInfo?.screens.find((s) => s !== screensInfo.currentScreen);
  // 許可のダイアログに答えている間にクリックの効き目が切れたら、もう一度押してもらう
  if (other && asked && navigator.userActivation && !navigator.userActivation.isActive) {
    toast('ディスプレイの配置を許可しました。もう一度「投影」を押すと、もう1枚のディスプレイに投影画面が出ます');
    return;
  }
  const w = openAudience(page, other);
  const msg = other ? 'もう1枚のディスプレイに投影画面を出しました。どこもクリックせずに Enter を押すと全画面になります' : '';
  if (becomePresenter) {
    // もう1枚に出したときは、投影画面が全画面になってから操作画面へ移る。先に移ると、読み込み直しでキー入力が
    // この窓へ戻り、Enter が投影画面に届かなかった。20秒たったら全画面を待たずに移る
    if (!(w && other)) { location.href = pageUrl('presenter', page); return; }
    toast(msg, 20000);
    let moved = false;
    const go = () => { if (!moved) { moved = true; location.href = pageUrl('presenter', page); } };
    chan?.addEventListener('message', (e) => { if (e.data?.fs || e.data?.t === 'bye') go(); });
    setTimeout(go, 20000);
  } else if (w && msg) toast(msg);
};
