import { pageUrl, chan, toast } from './core.js';
import stageCss from './css/stage.css';

/* 投影：PowerPoint と同じく、ボタン1回で投影画面をもう1枚のディスプレイへ出す。押した窓はそのまま
   手元の操作画面として残す。
   - ディスプレイが2枚：Window Management API（初回だけ Chrome が「ウィンドウの管理」の許可を聞く）で、投影画面の窓を
     もう1枚のディスプレイいっぱいに開く。開いた直後は投影画面の窓にキー入力が向くので、そこで Enter（どのキーでも）を
     押すと全画面になり、キー入力は操作画面へ戻る。ページから「最初から全画面の窓」を開く手段は Chrome に無い
     （fullscreen popups は開発中止）ため、全画面にはその窓での1回のキー操作が要る。Chrome の設定で「自動全画面」を
     許可したサイトなら、キーを待たずに全画面になる
   - ディスプレイが1枚（screen.isExtended が false）：窓を増やさず、押した窓そのものを全画面のスライドにする（下の present）
   - ディスプレイが2枚あるのに許可しなかった・全画面にできない枠の中：投影画面を普通の別窓で開く
   投影画面の窓と操作画面は BroadcastChannel で互いの有無を伝え合い、操作画面のボタンを「投影を終える」に切り替える */
let screensInfo = null;
if ('getScreenDetails' in window) {
  navigator.permissions?.query({ name: 'window-management' })
    .then((p) => (p.state === 'granted' ? window.getScreenDetails() : null))
    .then((d) => { if (d) screensInfo = d; }).catch(() => {});
}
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
const present = () => {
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
export const project = async (page, becomePresenter) => {
  // 1画面：押した窓そのものを全画面にする。全画面はクリックの直後にしか許されないので、何も待たずに最初に呼ぶ
  if (singleScreen()) {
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
