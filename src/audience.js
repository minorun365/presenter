import { chan } from './core.js';
import { present } from './project.js';
import audienceCss from './css/audience.css';

/* 投影画面の窓：自動全画面が許されていればすぐ全画面に、そうでなければ最初のキーかクリックで全画面にする。
   全画面にしたら、キー入力を操作画面（開いた側の窓）へ返す。ディスプレイが1枚なら、窓の下に全画面にするかの案内を出す */
export function initAudience() {
  // 状態（全画面か・キー入力がこの窓にあるか・最後のキーと全画面のエラー）も伝える。操作画面の表示と、不具合の切り分けに使う
  const diag = { keys: 0, err: '' };
  const say = (t) => chan?.postMessage({ t, fs: !!document.fullscreenElement, focus: document.hasFocus(), ...diag });
  say('here');
  setInterval(() => say('here'), 1500);
  addEventListener('pagehide', () => say('bye'));
  document.addEventListener('fullscreenchange', () => say('here'));
  // 開いた直後にキー入力をこの窓へ向ける（次の Enter で全画面にするため。操作画面へ移るときの読み込みに取られないよう少し待つ）
  for (const ms of [0, 400, 1200]) setTimeout(() => { if (!document.fullscreenElement) window.focus(); }, ms);
  chan?.addEventListener('message', (e) => { if (e.data?.t === 'close') window.close(); });
  /* 全画面にしたらキー入力を操作画面へ返すのは、ディスプレイが2枚のときだけ。1枚のときに返すと、macOS は操作画面の
     窓がある画面へ切り替わり、全画面のスライドが見えなくなる。1枚のときはこの窓で ← → を受けて送る */
  const back = () => { if (window.screen.isExtended === false) return; try { window.opener?.focus(); } catch {} };
  const full = () => {
    if (document.fullscreenElement) return;
    // スライドの入れ物だけを全画面にする（前後のページを裏で待たせる・マウスの矢印を消す。押した窓で全画面にしていた頃と同じ作り）
    (present() ?? document.documentElement.requestFullscreen?.())?.then(() => { bar.remove(); back(); }).catch((e) => { diag.err = String(e); say('here'); });
  };
  const st = document.createElement('style');
  st.textContent = audienceCss;
  document.head.appendChild(st);
  const bar = document.createElement('div');
  bar.id = 'pv-aud';
  bar.innerHTML = '<span>投影画面です</span><button class="f">全画面にする</button><button class="g">このまま使う</button>';
  document.body.appendChild(bar);
  bar.querySelector('.g').addEventListener('click', (e) => { e.stopPropagation(); bar.remove(); });
  bar.querySelector('.f').addEventListener('click', (e) => { e.stopPropagation(); full(); });
  // 最初のキー（矢印キーでも）で全画面に。ページ送りはそのまま Marp が行う
  addEventListener('keydown', () => { diag.keys++; if (bar.isConnected) full(); }, true);
  full(); // 自動全画面が許可されたサイトなら、ここで全画面になる
}
