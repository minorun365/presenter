/* ページの切り替えアニメ。投影している画面（投影画面の窓の1枚表示と、1画面の発表で全画面にした入れ物）でだけ動かす。
   手元の操作画面と一覧は、これまでどおり一瞬で切り替える。原稿とテーマの CSS には手を入れず、送りの部品（engine.js）が
   いまのページを替えたときに出す pv-slide の知らせを受けて、前後2枚の svg とその上に重ねた光の部品を動かす。

   動きは、テーマの背景の形と色に合わせてテーマごとに持つ。表に無いテーマでは動かさない（これまでどおり）。
   背景に無い線やベタ塗りの面は足さず、背景にある形と色そのものを半透明で動かす。
   - minorun-glass：表紙のあとと締めは「輪のポータル」、中扉へ入るときは「奥行きダイブ」、本文どうしは「光の掃引」で、
     変化球は「輪の扇開き」「すりガラス」
   - ほかのテーマの動きは、置き場の差し込み口（src/host.js の transitions）から足せる
   - 本文どうしの基本の動きが2回続いたら半々で、3回続いたら必ず変化球を1回挟む（2つあれば前回と違う方）。
     戻るときと、2枚以上飛ぶときは短い「巻き戻し」
   - 1枚だけ変えたいときは、そのページの原稿に <!-- transition: fan --> のように書く（none で動きなし）。
     書き出し（lib/write.mjs）が発表者ノートから外し、svg の data-pv-transition に移す
   - 遷移中にもう一度送ったら、いまの動きを終わらせてから次を短めに流す（連打で置いていかれない）
   - OS の「視差効果を減らす」がオンなら動かさない */
import css from './css/transition.css';
import { host } from './host.js';

/* テーマごとの背景の形と、型の組み合わせから動きを選ぶ決まり。座標はスライドの 1280×720 の上の位置。
   minorun-glass：本文の輪は section::before（右 -150px・下 -230px・560px 角）なので中心 (1150, 670)・外径 280。
     bg は、奥行きダイブで2枚とも薄くなる一瞬に見える地の色（全画面の黒が透けないよう、テーマの地に寄せる） */
const THEMES = {
  'minorun-glass': {
    ring: [1150, 670, 280], portal: [1101, 590], bg: '#eef8fc',
    base: 'sweep', alt: ['fan', 'glass'],
    special: (a, b) => (b === 'crosshead' ? 'dive' : b === 'end' || a === 'top' ? 'portal' : null),
  },
};
const KNOWN = ['top', 'profile', 'crosshead', 'end', 'feature'];
const E = { out: 'cubic-bezier(.16,1,.3,1)', inOut: 'cubic-bezier(.65,0,.35,1)', in: 'cubic-bezier(.55,0,1,.45)', xio: 'cubic-bezier(.87,0,.13,1)' };
const rnd = (a, b) => a + Math.random() * (b - a);

export function initTransitions() {
  /* 置き場が足すテーマと動き。部品（A・ov・z・fit・fadeContent・E）を渡し、{ themes, fx, css } を受け取る */
  const ext = host.transitions?.({ A, ov, z, fit, fadeContent, E, rnd }) || {};
  Object.assign(THEMES, ext.themes);
  Object.assign(FX, ext.fx);
  const theme = THEMES[document.body.dataset.pvTheme];
  const parent = document.querySelector('.bespoke-marp-parent');
  if (!theme || !parent || document.body.dataset.pvEngine !== 'own') return;
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const st = document.createElement('style');
  st.textContent = css + (ext.css || '');
  document.head.appendChild(st);

  const slides = [...parent.querySelectorAll(':scope > svg.bespoke-marp-slide')];
  const typeOf = (s) => { const c = s.querySelector('section')?.classList; return KNOWN.find((k) => c?.contains(k)) || 'body'; };
  const TYPES = slides.map(typeOf);
  const streak = { n: 0, lastAlt: '' };
  const pick = (fi, ti) => {
    const own = slides[ti].dataset.pvTransition;
    if (ti < fi || ti - fi > 1) return 'rewind';
    if (own === 'none' || FX[own]) return own;
    const sp = theme.special(TYPES[fi], TYPES[ti]);
    if (sp) return sp;
    if (streak.n >= 2 && (streak.n >= 3 || Math.random() < 0.5)) {
      const alt = theme.alt, rest = alt.filter((x) => x !== streak.lastAlt);
      return (rest.length ? rest : alt)[Math.floor(Math.random() * (rest.length || alt.length))];
    }
    return theme.base;
  };
  // 投影している画面か：投影画面の窓の1枚表示か、スライドの入れ物を全画面にしているとき（1画面の発表）
  const projecting = () => (document.body.dataset.bespokeView === '' || document.fullscreenElement === parent)
    && !document.documentElement.classList.contains('pv-pstage-on');

  let ctx = null, lastStart = 0;
  const finishNow = () => {
    if (!ctx) return;
    const c = ctx; ctx = null;
    c.anims.forEach((a) => { try { a.finish(); } catch { a.cancel(); } });
    cleanup(c);
  };
  const cleanup = (c) => {
    c.anims.forEach((a) => a.cancel());
    parent.querySelectorAll(':scope > .pv-fx').forEach((e) => e.remove());
    delete parent.dataset.pvTx;
    parent.style.removeProperty('background');
    for (const s of [c.from, c.to]) {
      s.classList.remove('pv-tx-from', 'pv-tx-to');
      for (const p of ['z-index', 'mask-image', '-webkit-mask-image']) s.style.removeProperty(p);
    }
  };

  document.addEventListener('pv-slide', async (e) => {
    const { from: fi, to: ti } = e.detail;
    finishNow();
    if (!projecting() || fi < 0 || fi === ti) return;
    const fx = pick(fi, ti);
    if (fx === 'none') return;
    if (fx === theme.base) streak.n++; else if (theme.alt.includes(fx)) { streak.n = 0; streak.lastAlt = fx; }
    const now = performance.now();
    const c = ctx = { from: slides[fi], to: slides[ti], anims: [], rate: now - lastStart < 700 ? 2.5 : 1, theme, parent };
    lastStart = now;
    if (fx === 'dive') parent.style.setProperty('background', theme.bg, 'important');
    parent.dataset.pvTx = fx; // いま流している動きの名前（検査と不具合の切り分けに使う）
    c.from.classList.add('pv-tx-from');
    c.to.classList.add('pv-tx-to');
    if (FX[fx].build) buildIn(c, c.to, FX[fx].build);
    try { await FX[fx].run(c, c.from, c.to); } catch (err) { console.error(err); }
    if (ctx !== c) return; // 途中で次へ送られた。後片付けは finishNow が済ませている
    ctx = null;
    cleanup(c);
  });
}

/* ── 部品 ── */
function A(c, el, kf, o) { const a = el.animate(kf, { fill: 'both', ...o }); a.playbackRate = c.rate; c.anims.push(a); return a.finished.catch(() => {}); }
function ov(c, cls, cssText = '', tag = 'div') { const d = document.createElement(tag); d.className = 'pv-fx ' + cls; d.style.cssText = cssText; c.parent.append(d); return d; }
const z = (el, n) => el.style.setProperty('z-index', String(n), 'important');
// スライドの 1280×720 の座標を、svg の箱（画面の比の差で上下か左右に余りが出る）の上の位置へ写す
function fit(el) {
  const r = el.getBoundingClientRect(), k = Math.min(r.width / 1280, r.height / 720);
  const ox = (r.width - 1280 * k) / 2, oy = (r.height - 720 * k) / 2;
  return { w: r.width, h: r.height, k, at: (x, y) => [ox + x * k, oy + y * k] };
}

// 今のページの中身（見出し・本文・図）だけをにじませて消す。背景・ロゴ・ページ番号は背景画像なので残る
function fadeContent(c, el, dur, tf = 'translateY(-1%)') {
  const sec = el.querySelector('section'); if (!sec) return Promise.resolve();
  return Promise.all([...sec.children].filter((ch) => !ch.matches('style,script')).map((ch) =>
    A(c, ch, [{ opacity: 1, filter: 'blur(0px)', transform: 'none' }, { opacity: 0, filter: 'blur(10px)', transform: tf }], { duration: dur, easing: E.inOut })));
}
for (const name of ['--pv-mx', '--pv-mr']) { try { CSS.registerProperty({ name, syntax: '<percentage>', inherits: false, initialValue: '0%' }); } catch { /* 二重に登録したときは何もしない */ } }

/* 中身の時間差表示：遷移の終わりぎわに、見出し・行・カードを少しずつ浮かび上がらせる */
function buildIn(c, el, delay) {
  const sec = el.querySelector('section'); if (!sec) return;
  const items = [];
  for (const ch of sec.children) {
    if (ch.matches('style,script,header,footer')) continue;
    if (ch.matches('ul,ol')) items.push(...ch.children);
    else if (ch.matches('.flow,.steps,.pf-books,.pf-badges')) items.push(...ch.children);
    else if (ch.matches('table')) items.push(...ch.querySelectorAll('tr'));
    else items.push(ch);
  }
  items.slice(0, 14).forEach((it, k) => {
    const a = it.animate([{ opacity: 0, transform: 'translateY(22px)', filter: 'blur(6px)' }, { opacity: 1, transform: 'none', filter: 'blur(0px)' }],
      { duration: 620, delay: delay + k * 75, easing: E.out, fill: 'backwards' });
    a.playbackRate = c.rate; c.anims.push(a);
  });
}

const FX = {
  sweep: { build: 520, async run(c, from, to) {
    // 斜めの光の帯が横切り、帯が通ったあとに次のページが現れる
    const D = 950; z(from, 3); z(to, 4);
    const k = []; for (let s = 0; s <= 12; s++) { const X = s / 12 * 130; k.push({ clipPath: `polygon(0% 0%, ${X}% 0%, ${X - 30}% 100%, 0% 100%)` }); }
    const band = ov(c, 'pv-fx-band'), core = ov(c, 'pv-fx-core');
    await Promise.all([
      A(c, to, k, { duration: D, easing: E.inOut }),
      A(c, from, [{ transform: 'scale(1)', filter: 'brightness(1) blur(0px)' }, { transform: 'scale(.965)', filter: 'brightness(.93) blur(3px)' }], { duration: D, easing: E.inOut }),
      A(c, band, [{ left: '-28%' }, { left: '102%' }], { duration: D, easing: E.inOut }),
      A(c, core, [{ left: '-15%', opacity: 0 }, { opacity: 1, offset: 0.15 }, { opacity: 1, offset: 0.85 }, { left: '115%', opacity: 0 }], { duration: D, easing: E.inOut }),
    ]);
  } },
  dive: { build: 760, async run(c, from, to) {
    // 今のページがカメラの手前へ抜け、控えめな放射状の線のあとに次のページが奥から着地する
    z(from, 4); z(to, 3);
    const { w, h } = fit(from), cv = ov(c, 'pv-fx-canvas', '', 'canvas'), dpr = Math.min(2, devicePixelRatio || 1);
    cv.width = w * dpr; cv.height = h * dpr; const g = cv.getContext('2d'); g.scale(dpr, dpr);
    const lines = Array.from({ length: 26 }, () => ({ a: Math.random() * Math.PI * 2, r: rnd(0.12, 0.4), l: rnd(0.03, 0.1), wd: rnd(0.5, 1.4), c: Math.random() < 0.5 ? '255,255,255' : '34,211,238' }));
    const diag = Math.hypot(w, h) / 2, t0 = performance.now(), D = 900;
    (function draw(now) {
      if (!cv.isConnected) return;
      const p = Math.min(1, (now - t0) / D * c.rate); g.clearRect(0, 0, w, h);
      for (const L of lines) {
        const r = (L.r + p * p * 1.4) * diag, al = Math.sin(Math.PI * Math.min(1, p * 1.25)) * 0.45;
        if (al <= 0) continue;
        g.strokeStyle = `rgba(${L.c},${al})`; g.lineWidth = L.wd; g.beginPath();
        g.moveTo(w / 2 + Math.cos(L.a) * r, h / 2 + Math.sin(L.a) * r);
        g.lineTo(w / 2 + Math.cos(L.a) * (r + L.l * diag * (0.5 + p)), h / 2 + Math.sin(L.a) * (r + L.l * diag * (0.5 + p))); g.stroke();
      }
      if (p < 1) requestAnimationFrame(draw);
    })(t0);
    const flash = ov(c, 'pv-fx-flash'), ring = ov(c, 'pv-fx-ring', 'left:50%;top:50%;width:0;height:0');
    await Promise.all([
      A(c, from, [{ transform: 'scale(1)', filter: 'blur(0px)', opacity: 1 }, { transform: 'scale(1.55)', filter: 'blur(16px)', opacity: 0 }], { duration: 560, easing: E.in }),
      A(c, to, [{ transform: 'scale(.62)', filter: 'blur(12px)', opacity: 0 }, { transform: 'scale(1)', filter: 'blur(0px)', opacity: 1 }], { duration: 820, delay: 400, easing: E.out }),
      A(c, flash, [{ opacity: 0 }, { opacity: 0, offset: 0.42 }, { opacity: 0.6, offset: 0.5 }, { opacity: 0 }], { duration: 1000, easing: 'linear' }),
      A(c, ring, [{ width: '0px', height: '0px', opacity: 0 }, { opacity: 1, offset: 0.08 }, { width: `${w * 1.6}px`, height: `${w * 1.6}px`, opacity: 0 }], { duration: 900, delay: 440, easing: E.out }),
      A(c, c.parent, [{ transform: 'none' }, { transform: 'translate(3px,-2px)' }, { transform: 'translate(-3px,2px)' }, { transform: 'translate(2px,1px)' }, { transform: 'none' }], { duration: 220, delay: 450, easing: 'linear', fill: 'none' }),
    ]);
  } },
  portal: { build: 700, async run(c, from, to) {
    // テーマの輪がある右下から光る輪が広がり、輪の内側に次のページが開く
    z(from, 3); z(to, 4);
    const f = fit(to), [cx, cy] = f.at(...c.theme.portal), R = Math.hypot(Math.max(cx, f.w - cx), Math.max(cy, f.h - cy)) * 1.05, D = 1050;
    const ring = ov(c, 'pv-fx-ring', `left:${cx}px;top:${cy}px`), ring2 = ov(c, 'pv-fx-ring', `left:${cx}px;top:${cy}px;opacity:.6`);
    await Promise.all([
      A(c, to, [{ clipPath: `circle(0px at ${cx}px ${cy}px)` }, { clipPath: `circle(${R}px at ${cx}px ${cy}px)` }], { duration: D, easing: E.xio }),
      A(c, to, [{ transform: 'scale(1.08) rotate(2deg)' }, { transform: 'none' }], { duration: D + 200, easing: E.out, composite: 'add' }),
      A(c, from, [{ transform: 'none', filter: 'brightness(1)' }, { transform: 'scale(.9) rotate(-3deg)', filter: 'brightness(.85) blur(2px)' }], { duration: D, easing: E.xio }),
      A(c, ring, [{ width: '0px', height: '0px', opacity: 1 }, { opacity: 1, offset: 0.85 }, { width: `${R * 2}px`, height: `${R * 2}px`, opacity: 0 }], { duration: D, easing: E.xio }),
      A(c, ring2, [{ width: '0px', height: '0px', opacity: 0.7 }, { width: `${R * 2}px`, height: `${R * 2}px`, opacity: 0 }], { duration: D, delay: 130, easing: E.xio }),
    ]);
  } },
  fan: { build: 640, async run(c, from, to) {
    // 背景の輪の中心から、時計の針のように扇形に次のページを開く
    z(from, 3); z(to, 4);
    const f = fit(to), [cx, cy] = f.at(c.theme.ring[0], c.theme.ring[1]), far = Math.hypot(f.w, f.h) * 1.4, D = 1000;
    const a0 = 170, a1 = 372, S = 24, M = 14, ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
    const P = (deg) => { const r = deg * Math.PI / 180; return `${(cx + Math.cos(r) * far).toFixed(1)}px ${(cy + Math.sin(r) * far).toFixed(1)}px`; };
    const clip = [], rot = [];
    for (let s = 0; s <= S; s++) {
      const th = a0 + (a1 - a0) * ease(s / S), pts = [`${cx.toFixed(1)}px ${cy.toFixed(1)}px`];
      for (let m = 0; m <= M; m++) pts.push(P(a0 + (th - a0) * m / M));
      clip.push({ clipPath: `polygon(${pts.join(',')})` });
      rot.push({ transform: `rotate(${th}deg)`, opacity: Math.min(1, s / S / 0.12, (1 - s / S) / 0.2) });
    }
    const needle = ov(c, 'pv-fx-needle', `left:${cx}px;top:${cy - 1.5}px;width:${far}px`);
    const R = c.theme.ring[2] * f.k, arc = ov(c, 'pv-fx-arc', `left:${cx}px;top:${cy}px;width:${R * 2}px;height:${R * 2}px`);
    await Promise.all([
      A(c, to, clip, { duration: D, easing: 'linear' }),
      A(c, needle, rot, { duration: D, easing: 'linear' }),
      A(c, arc, [{ opacity: 0, transform: 'translate(-50%,-50%) scale(.92)' }, { opacity: 0.9, offset: 0.25 }, { opacity: 0, transform: 'translate(-50%,-50%) scale(1.06)' }], { duration: D, easing: E.out }),
      A(c, from, [{ filter: 'brightness(1)' }, { filter: 'brightness(.94)' }], { duration: D, easing: E.inOut }),
    ]);
  } },
  glass: { build: 620, async run(c, from, to) {
    // すりガラスの板が下からせり上がって今のページを曇らせ、板の向こうで次のページへ替わってから曇りが晴れる
    z(from, 3); z(to, 4);
    const pane = ov(c, 'pv-fx-glass', 'top:100%'), D = 1050;
    await Promise.all([
      A(c, pane, [{ top: '100%', opacity: 1 }, { top: '0%', opacity: 1, offset: 0.42 }, { top: '0%', opacity: 1, offset: 0.55 }, { top: '0%', opacity: 0 }], { duration: D, easing: E.inOut }),
      A(c, to, [{ opacity: 0 }, { opacity: 0, offset: 0.42 }, { opacity: 1, offset: 0.55 }, { opacity: 1 }], { duration: D, easing: 'linear' }),
      A(c, to, [{ transform: 'translateY(2%) scale(.985)' }, { transform: 'translateY(2%) scale(.985)', offset: 0.45 }, { transform: 'none' }], { duration: D, easing: E.out }),
    ]);
  } },
  rewind: { build: 0, async run(c, from, to) {
    z(from, 3); z(to, 4);
    await Promise.all([
      A(c, to, [{ transform: 'translateX(-4%)', opacity: 0, filter: 'blur(6px)' }, { transform: 'none', opacity: 1, filter: 'blur(0px)' }], { duration: 360, easing: E.out }),
      A(c, from, [{ opacity: 1 }, { opacity: 0 }], { duration: 300, easing: 'linear' }),
    ]);
  } },
};
