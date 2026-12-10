import { pageUrl, chan, toast } from './core.js';
import { host, corners } from './host.js';
import { project, isPhone } from './project.js';
import css from './css/presenter.css';

export function initPresenter() {
  const container = document.querySelector('.bespoke-marp-presenter-container');
  const parent = document.querySelector('.bespoke-marp-parent');
  if (!container || !parent) return;

  const KEY = 'presenter-view:' + location.pathname;
  const DEFAULT_MIN = Number(document.body.dataset.pvMinutes || 45);
  const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };
  let st = Object.assign({ dur: DEFAULT_MIN * 60, startedAt: null, pausedElapsed: 0 }, load());
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch {} };
  /* 開始時刻（書き出しの --start）があれば、その時刻に自動で数え始める。押さなくても針が講演の時刻どおりに動く。
     自動で数えるのは開始の12時間前から終了の2時間後まで（前日のリハーサルや後日の見直しでは今までどおり手で動かす）。
     押しで始まりがずれたら、開始・一時停止を押した時点で手動に切り替わり、リセットで時刻どおりに戻る。
     開始15分前より前に押した手動（リハーサル）は、本番が近づいたら捨てて時刻どおりに戻す */
  const START = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(document.body.dataset.pvStart || '') ? new Date(document.body.dataset.pvStart).getTime() : NaN;
  const hasSched = Number.isFinite(START);
  const manualNow = () => !!st.manual && (Date.now() < START - 15 * 60000 || (st.manualAt || 0) >= START - 15 * 60000);
  const sched = () => hasSched && !manualNow() && Date.now() >= START - 12 * 3600000 && Date.now() <= START + (DEFAULT_MIN * 60 + 7200) * 1000;
  const dur = () => (sched() ? DEFAULT_MIN * 60 : st.dur);
  const elapsed = () => (sched() ? (Date.now() - START) / 1000 : st.pausedElapsed + (st.startedAt ? (Date.now() - st.startedAt) / 1000 : 0));
  const mmss = (s) => { s = Math.max(0, Math.floor(s)); return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); };
  const hhmm = (d) => String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');

  /* ── いまいる章：中扉（crosshead）と表紙（top）を章の切れ目として、その文言をバーの上に出す ── */
  const slides = [...parent.querySelectorAll(':scope > svg.bespoke-marp-slide')];
  const total = slides.length;
  // 見出しの取り方：既定は h1 を優先。data-pv-heading=first なら、h1 と h2 のうち先に出てくるほう
  const headingFirst = document.body.dataset.pvHeading === 'first';
  const titleOf = (svg) => ((headingFirst ? svg.querySelector('section h1, section h2') : svg.querySelector('section h1') || svg.querySelector('section h2'))?.textContent || '').replace(/\s+/g, ' ').trim();
  const breakClasses = (document.body.dataset.pvChapterClass || 'lead top crosshead').split(/\s+/).filter(Boolean);
  const chapters = [];
  slides.forEach((svg, i) => {
    const sec = svg.querySelector('section');
    const isBreak = i === 0 || (sec && breakClasses.some((c) => sec.classList.contains(c)));
    if (isBreak) chapters.push({ start: i, title: titleOf(svg) || `${i + 1}ページ` });
  });
  chapters.forEach((c, k) => { c.end = (chapters[k + 1]?.start ?? total) - 1; c.len = c.end - c.start + 1; });
  /* ── パート：原稿の隣の present-parts.txt に書いた3〜4つの大きな区切り（書き出しが埋め込む）。無ければバーは1本 ── */
  const norm = (t) => t.replace(/\s+/g, '');
  const heads = slides.map((svg) => norm(titleOf(svg)));
  let parts = [];
  try {
    for (const p of JSON.parse(document.body.dataset.pvParts || '[]')) {
      const at = heads.findIndex((h) => h && h.startsWith(norm(p.head)));
      if (at >= 0) parts.push({ name: p.name, start: at });
      else console.warn('presenter-view: パートの先頭が見つかりません', p);
    }
  } catch { parts = []; }
  parts.sort((a, b) => a.start - b.start);
  if (parts.length && parts[0].start !== 0) parts[0].start = 0;
  if (parts.length < 2) parts = [{ name: '', start: 0 }];
  parts.forEach((p, k) => { p.end = (parts[k + 1]?.start ?? total) - 1; p.len = p.end - p.start + 1; });
  const curIndex = () => Math.max(0, slides.findIndex((s) => s.classList.contains('bespoke-marp-active')));

  const style = document.createElement('style');
  style.textContent = css;
  document.head.appendChild(style);
  document.body.dataset.pv = '1';
  /* ノート欄は、いまのスライドにノートがあるときだけ出す（render で毎回判定）。デッキに1枚でもあれば全ページで
     画面の2割を取る作りだったため、作業メモのコメント1つで92枚すべてに空の欄が出た。
     Marp は指示以外の HTML コメントをすべてノートにする */
  const hasNote = (i) => !!document.querySelector(`.bespoke-marp-note[data-index="${i}"]`)?.textContent.trim();
  // Marp 標準の「次のページ」は別の文書を丸ごと読み込む枠なので使わない（前後のページは、手元のスライドを写して見せる）
  document.querySelector('iframe.bespoke-marp-presenter-next')?.remove();

  const head = document.createElement('div');
  head.id = 'pv-head';
  head.innerHTML = `
<div class="pv-time">
  <div class="pv-clock" title="クリックで開始・一時停止">
    <div class="pv-remain"><span class="pv-edit"><input type="text" inputmode="numeric" maxlength="3" class="pv-min" aria-label="持ち時間（分）" title="持ち時間（分）。打って Enter で開始"><span>:00</span></span><span class="pv-count">--:--</span></div>
    <div class="pv-state"><i></i><span></span></div>
  </div>
  <button class="pv-b pv-go">開始</button><button class="pv-b ghost pv-reset" hidden>リセット</button>
</div>
<div class="pv-tools">
  <button class="pv-b pv-aud">投影</button>
  <button class="pv-b ghost pv-list">一覧</button>
  <div class="pv-wall"><small>現在時刻</small><b></b></div>
</div>
<div class="pv-map">
  <div class="pv-now"><span class="pv-chapter"></span><span class="pv-pace"></span></div>
  <div class="pv-track"><div class="pv-needle"></div><div class="pv-tip" hidden></div></div>
  <div class="pv-names"></div>
  <div class="pv-ends" hidden><span><b></b> 開始</span><span>終了 <b></b></span></div>
</div>`;
  const strip = document.createElement('div');
  strip.id = 'pv-strip';
  const nav = document.createElement('div');
  nav.id = 'pv-nav';
  nav.innerHTML = '<button class="pv-nav pv-prev"><b>←</b>前へ</button><button class="pv-nav pv-next"><b>→</b>次へ</button>';
  container.append(head, strip, nav);
  // 置き場が左右上の角にボタンを重ねるなら、その分だけ上のパネルを左右から内側へ寄せる。縦は詰めたまま（スライドを縮めない）
  if (corners) document.body.classList.add('pv-framed');
  const prevBtn = nav.querySelector('.pv-prev'), nextBtn = nav.querySelector('.pv-next');

  const $ = (s) => head.querySelector(s);

  // バー：パートごとに1区切り。下に薄い文字でパート名
  parts.forEach((p) => {
    const seg = document.createElement('div');
    seg.className = 'pv-part'; seg.style.flexGrow = p.len; seg.innerHTML = '<i></i>';
    $('.pv-track').insertBefore(seg, $('.pv-needle'));
    p.el = seg;
    if (p.name) {
      const n = document.createElement('span');
      n.style.flexGrow = p.len; n.textContent = p.name;
      $('.pv-names').appendChild(n);
      p.label = n;
    }
  });

  const input = $('.pv-min');
  const showMin = () => { input.value = Math.round(st.dur / 60); input.style.setProperty('--pv-n', Math.max(2, input.value.length)); };
  showMin();
  // 入力欄とボタンの中のキー操作でスライドがめくれないようにする
  for (const el of [head, strip, nav]) for (const t of ['keydown', 'keyup', 'keypress']) el.addEventListener(t, (e) => e.stopPropagation());
  // 持ち時間：数字だけを受け付け、桁数に合わせて欄の幅を変える。Enter で決めてそのまま開始する
  const commitMin = () => { st.dur = Math.min(600, Math.max(1, Number(input.value) || DEFAULT_MIN)) * 60; save(); showMin(); render(); };
  input.addEventListener('input', () => { input.value = input.value.replace(/\D/g, '').slice(0, 3); input.style.setProperty('--pv-n', Math.max(2, input.value.length)); });
  input.addEventListener('change', commitMin);
  input.addEventListener('focus', () => input.select());
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { commitMin(); input.blur(); toggle(); }
    if (e.key === 'Escape') { showMin(); input.blur(); }
  });
  const toggle = () => {
    if (document.activeElement === input) { commitMin(); input.blur(); }
    if (sched()) {
      // 時刻どおりに数えている最中・開始前に押したら、その場から手動に切り替える（開始前は「今すぐ開始」、最中は一時停止）
      const e = elapsed();
      Object.assign(st, { manual: true, manualAt: Date.now(), dur: DEFAULT_MIN * 60 },
        e < 0 ? { startedAt: Date.now(), pausedElapsed: 0 } : { startedAt: null, pausedElapsed: e });
      save(); showMin(); render(); return;
    }
    if (st.startedAt) { st.pausedElapsed = elapsed(); st.startedAt = null; } else { st.startedAt = Date.now(); }
    save(); render();
  };
  $('.pv-go').addEventListener('click', (e) => { toggle(); e.currentTarget.blur(); });
  $('.pv-clock').addEventListener('click', (e) => { if (e.target !== input) toggle(); });
  // リセットは止めているときにだけ、開始ボタンの右隣に出す（ほかのボタンの位置は動かさない。話している最中は押せない）
  $('.pv-reset').addEventListener('click', () => { st.startedAt = null; st.pausedElapsed = 0; st.manual = false; save(); render(); });
  const key = (k) => document.dispatchEvent(new KeyboardEvent('keydown', { key: k, code: k, keyCode: k === 'ArrowRight' ? 39 : 37, which: k === 'ArrowRight' ? 39 : 37, bubbles: true }));
  nextBtn.addEventListener('click', (e) => { key('ArrowRight'); e.currentTarget.blur(); });
  prevBtn.addEventListener('click', (e) => { key('ArrowLeft'); e.currentTarget.blur(); });
  // 投影画面：この操作画面と同じ同期キーで出す。投影画面の窓が開いている間は、ボタンが「投影を終える」になり、押すと閉じる
  const audBtn = $('.pv-aud');
  let audSeen = 0;
  let audFs = false;
  chan?.addEventListener('message', (e) => {
    if (e.data?.t === 'here') { audSeen = Date.now(); audFs = !!e.data.fs; }
    if (e.data?.t === 'bye') audSeen = 0;
    syncAudBtn();
  });
  /* 投影画面がまだ全画面でないのに、キー入力がこちら（操作画面）に来ていたら、Enter で投影画面の窓へキー入力を移す。
     全画面にできるのは投影画面の窓での操作だけなので、移したあともう一度 Enter を押してもらう */
  addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || !audOpen() || audFs || e.target.closest?.('input')) return;
    const w = window.open('', 'pv-audience');
    if (!w) return;
    try { if (w.location.href === 'about:blank') { w.close(); return; } } catch {}
    w.focus();
    toast('投影画面の窓にキー入力を移しました。もう一度 Enter を押すと全画面になります');
  }, true);
  const audOpen = () => Date.now() - audSeen < 4000;
  const syncAudBtn = () => { audBtn.textContent = audOpen() ? '投影を終える' : '投影'; };
  audBtn.addEventListener('click', (e) => {
    e.currentTarget.blur();
    if (audOpen()) { chan.postMessage({ t: 'close' }); audSeen = 0; syncAudBtn(); return; }
    project(curIndex() + 1, false);
  });
  syncAudBtn();
  setInterval(syncAudBtn, 1000);
  // 一覧：いまのページを選んだ状態で、縦スクロール3列の一覧へ戻る
  $('.pv-list').addEventListener('click', () => { location.href = pageUrl('overview', curIndex() + 1); });

  /* ── 前後のページ：手元のスライド（SVG）を写して並べる。別の文書を読み込まないので軽く、何枚でも出せる ── */
  const picture = (i) => {
    const pic = document.createElement('span'); pic.className = 'pv-pic';
    // Marp のテーマの指定は「div#:$p > svg > …」の形で当たるので、同じ id の入れ物に入れて写す
    const box = document.createElement('div'); box.id = parent.id;
    const svg = slides[i].cloneNode(true);
    svg.removeAttribute('class'); svg.removeAttribute('style'); svg.removeAttribute('data-bespoke-marp-load');
    svg.querySelectorAll('[data-bespoke-marp-fragment]').forEach((n) => n.removeAttribute('data-bespoke-marp-fragment'));
    svg.querySelectorAll('[id]').forEach((n) => n.removeAttribute('id'));
    host.thumb?.(svg);
    box.appendChild(svg); pic.appendChild(box);
    return pic;
  };
  const caption = (text) => { const c = document.createElement('span'); c.className = 'pv-cap'; c.textContent = text; return c; };
  const thumb = (i, cur) => {
    const b = document.createElement('button');
    b.className = 'pv-th' + (i < cur ? ' past' : i === cur ? ' now' : '');
    b.title = `${i + 1}ページへ`;
    b.append(caption(i === cur ? `いま ${i + 1} / ${total}` : String(i + 1)), picture(i));
    b.addEventListener('click', () => { location.hash = '#' + (i + 1); b.blur(); });
    return b;
  };
  /* 帯は PowerPoint のサムネイルのように、左右スクロール（トラックパッドの横スワイプ・ホイール）でめくって前後のページを
     探せる。めくっても投影は変えず、押したページへ飛ぶ。ページが変わるか、10秒さわらなければ、いまのページの周りへ戻る */
  let stripCount = 6, stripKey = '', browse = 0, browseAt = 0, wheelAcc = 0, lastCur = -1;
  const drawStrip = (cur) => {
    if (cur !== lastCur) { lastCur = cur; browse = 0; }
    if (browse && Date.now() - browseAt > 10000) browse = 0;
    // 置き場が差し込んだ状態（stripKey）が変わったときも、帯を写し直す
    const k = cur + ':' + stripCount + ':' + browse + ':' + (host.stripKey?.() ?? '');
    if (k === stripKey) return;
    stripKey = k;
    const c = Math.max(0, Math.min(total - 1, cur + browse)); // 帯の真ん中あたりに来るページ
    // まえは1〜2枚、残りをつぎに回す。端では足りないぶんを反対側へ足す
    let before = Math.min(c, stripCount >= 6 ? 2 : 1);
    let after = Math.min(total - 1 - c, stripCount - 1 - before);
    before = Math.min(c, stripCount - 1 - after);
    const list = [];
    for (let i = c - before; i <= c + after; i++) list.push(thumb(i, cur));
    strip.replaceChildren(...list);
  };
  const browseBy = (delta) => {
    wheelAcc += delta;
    const step = Math.trunc(wheelAcc / 60);
    if (!step) return;
    wheelAcc -= step * 60;
    const cur = curIndex();
    browse = Math.max(-cur, Math.min(total - 1 - cur, browse + step));
    browseAt = Date.now();
    drawStrip(cur);
  };
  strip.addEventListener('wheel', (e) => {
    e.preventDefault();
    browseBy(Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY);
  }, { passive: false });
  // スマホ：帯を指で横になぞってもめくれる（指を左へ動かすと先のページ）。なぞったあとの指を離したときに押したことにしない
  let sx = null, swiped = false;
  strip.addEventListener('touchstart', (e) => { sx = e.touches.length === 1 ? e.touches[0].clientX : null; swiped = false; wheelAcc = 0; }, { passive: true });
  strip.addEventListener('touchmove', (e) => {
    if (sx === null) return;
    const x = e.touches[0].clientX;
    if (Math.abs(x - sx) > 8) { swiped = true; e.preventDefault(); }
    browseBy((sx - x) * 0.6); sx = x;
  }, { passive: false });
  strip.addEventListener('click', (e) => { if (swiped) { e.stopPropagation(); e.preventDefault(); swiped = false; } }, true);
  // スマホ：いまのページを横になぞっても送れる（Marp CLI の標準の部品はスライドの入れ物のスワイプを自分で拾うので、自前の部品のときだけ）
  let px = null;
  parent.addEventListener('touchstart', (e) => { px = e.touches.length === 1 && document.body.dataset.pvEngine === 'own' && !parent.classList.contains('pv-pstage') ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null; }, { passive: true });
  parent.addEventListener('touchend', (e) => {
    if (!px) return;
    const t = e.changedTouches[0], dx = t.clientX - px.x, dy = t.clientY - px.y;
    px = null;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) key(dx < 0 ? 'ArrowRight' : 'ArrowLeft');
  }, { passive: true });
  // 帯に並べる枚数：帯の幅に入るだけ
  // スライドの縦横比（16:9 以外のデッキでも、スマホの縦持ちで今のページの高さを合わせるため）
  const vb = slides[0]?.viewBox?.baseVal;
  const ratio = vb && vb.width ? vb.height / vb.width : 9 / 16;
  const fit = () => {
    /* スマホ（指で操作する小さい画面）は、PC の窓を細くしたときの並びを使わず、スマホ用の並びにする（presenter.css の pv-phone）。
       縦持ち：上に残り時間と進み具合の細いパネル、その下に今のページを画面の幅いっぱい、送りボタン、前後のページの帯。
       横持ち：上に1行のパネル、残りの高さいっぱいに今のページ（帯とノートは出さない） */
    const phone = isPhone(), land = phone && window.innerWidth > window.innerHeight;
    document.body.classList.toggle('pv-phone', phone);
    document.body.classList.toggle('pv-land', land);
    if (phone && !land) container.style.setProperty('--pv-ch', Math.round((parent.clientWidth - 4) * ratio + 12) + 'px');
    // 大きい窓での文字・ボタンの拡大（控えめに最大1.35倍）
    const u = phone ? 1 : Math.max(1, Math.min(window.innerWidth / 1350, window.innerHeight / 950, 1.35));
    head.style.zoom = u; prevBtn.style.zoom = u; nextBtn.style.zoom = u;
    // 今のページの列の幅：行の高さに入る大きさ。ただし左右に送りボタンの幅を残す（ボタンをページのすぐ隣に置くため）
    const cs = getComputedStyle(container);
    const innerW = container.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    const colGap = parseFloat(cs.columnGap) || 0;
    const byHeight = (parent.clientHeight - 22) * 16 / 9 + 20;
    const bw = land ? 52 : innerW < 700 ? 54 : 84;                                // 細い窓ではボタンを細くして、今のページの幅を残す
    container.style.setProperty('--pv-bw', bw + 'px');
    const byWidth = innerW - (bw * u + colGap * 2) * 2;
    // 下限はスマホの縦持ち（幅390）でも横にはみ出さない大きさにする（240 だと送りボタンと合わせて画面の幅を超えた）
    container.style.setProperty('--pv-cw', Math.max(160, Math.round(Math.min(byHeight, byWidth))) + 'px');
    const ss = getComputedStyle(strip);
    const w = strip.clientWidth, h = strip.clientHeight - parseFloat(ss.paddingTop) - parseFloat(ss.paddingBottom);
    if (!w || !h) return;
    const tw = h * 16 / 10.4;
    const n = Math.max(3, Math.min(9, Math.floor((w + 14) / (tw + 14))));
    if (n !== stripCount) { stripCount = n; drawStrip(curIndex()); }
  };

  if (hasSched) {
    $('.pv-ends span:first-child b').textContent = hhmm(new Date(START));
    $('.pv-ends span:last-child b').textContent = hhmm(new Date(START + DEFAULT_MIN * 60000));
  }

  function render() {
    const auto = sched(), D = dur(), e = elapsed(), remain = D - e;
    const pre = auto && e < 0, running = auto ? !pre : !!st.startedAt, started = e > 0;
    const warn = remain >= 0 && remain <= Math.min(300, D * 0.15) && started;
    document.body.classList.toggle('pv-pre', pre);
    document.body.classList.toggle('pv-sched', auto);
    document.body.classList.toggle('pv-over', remain < 0);
    document.body.classList.toggle('pv-warn', warn);
    document.body.classList.toggle('pv-running', running);
    document.body.classList.toggle('pv-idle', !started && !running && !pre);
    // 開始前（時刻どおりに数えるとき）は、大きい数字で開始までの残りを数える
    $('.pv-count').textContent = pre ? mmss(-e) : (remain >= 0 ? mmss(remain) : '+' + mmss(-remain));
    $('.pv-state span').textContent = pre ? `${hhmm(new Date(START))} に自動で開始` : (remain < 0 ? '時間を超えています' : (running ? '残り時間' : (started ? '一時停止中' : '持ち時間を入力')));
    $('.pv-go').textContent = pre ? '今すぐ開始' : (running ? '一時停止' : (started ? '再開' : '開始'));
    /* 色を付けるのは「次に押すボタン」1つだけ。話す前は投影→開始、止めている間は再開、話している最中は次へ。
       ほかは白にして、手元で押す場所を探させない */
    const next = running ? 'next' : (started ? 'go' : (audOpen() && !pre ? 'go' : 'aud'));
    $('.pv-aud').classList.toggle('ghost', next !== 'aud');
    $('.pv-go').classList.toggle('ghost', next !== 'go');
    nextBtn.classList.toggle('pv-hi', next === 'next');
    $('.pv-reset').hidden = running || !started || pre;

    const i = curIndex();
    const k = Math.max(0, chapters.findIndex((c) => i >= c.start && i <= c.end));
    const pk = Math.max(0, parts.findIndex((p) => i >= p.start && i <= p.end));
    parts.forEach((p, n) => {
      p.el.firstChild.style.width = (n < pk ? 100 : n > pk ? 0 : ((i - p.start + 1) / p.len) * 100) + '%';
      p.label?.classList.toggle('cur', n === pk);
    });
    $('.pv-chapter').textContent = chapters[k].title;
    if (document.body.classList.contains('pv-has-notes') !== hasNote(i)) {
      document.body.classList.toggle('pv-has-notes', hasNote(i));
      requestAnimationFrame(() => fit());
    }
    drawStrip(i);
    const at = Math.min(100, (e / D) * 100);
    $('.pv-needle').style.left = at + '%';
    $('.pv-needle').style.display = started ? '' : 'none';
    // 時刻どおりに数えるときは、バーの両端に開始・終了、針の上に今の時刻を出す
    $('.pv-ends').hidden = !auto;
    const tip = $('.pv-tip');
    tip.hidden = !(auto && started);
    if (!tip.hidden) { tip.textContent = hhmm(new Date()); tip.style.left = at + '%'; tip.style.setProperty('--pv-at', at + '%'); }
    // ペース：全ページを同じ長さで話すと仮定した目安
    const pace = $('.pv-pace');
    if (!started || total < 2) { pace.textContent = ''; }
    else {
      const diff = Math.round((e - D * (i / (total - 1))) / 60);
      pace.textContent = diff === 0 ? 'ほぼ予定どおり' : (diff > 0 ? `${diff}分 遅れ` : `${-diff}分 先行`);
      pace.classList.toggle('late', diff >= 2);
    }
    /* 吹き出しが上の行の章の題（開始直後）や遅れ・先行（終了間際）に重なったら、その文字を吹き出しの横へずらす */
    const chap = $('.pv-chapter');
    chap.style.paddingLeft = ''; pace.style.paddingRight = '';
    if (!tip.hidden) {
      const z = parseFloat(head.style.zoom) || 1, t = tip.getBoundingClientRect();
      const c = chap.getBoundingClientRect(), p = pace.getBoundingClientRect();
      const ink = (el) => { const r = document.createRange(); r.selectNodeContents(el); return r.getBoundingClientRect(); };
      if (pace.textContent && t.bottom > p.top && t.top < p.bottom && t.right > ink(pace).left - 8 && t.left < p.right) pace.style.paddingRight = Math.max(0, (p.right - t.left + 8) / z) + 'px';
      if (t.bottom > c.top && t.top < c.bottom && t.left < ink(chap).right + 8) chap.style.paddingLeft = Math.max(0, (t.right - c.left + 8) / z) + 'px';
    }
    $('.pv-wall b').textContent = hhmm(new Date());
  }
  new ResizeObserver(fit).observe(strip);
  new ResizeObserver(fit).observe(container);
  render();
  fit();
  setInterval(render, 250);
  // 読み込み直後は書体が後から入って画面が動く。そろうまで隠し、そろってから一度に見せる
  // （隠す指定は書き出しが head に入れた html.pv-boot。ここで pv-ready を付けて解く）
  {
    const done = () => document.documentElement.classList.add('pv-ready');
    Promise.resolve(document.fonts?.ready).then(() => setTimeout(done, 80));
    setTimeout(done, 2000);
  }
  window.addEventListener('hashchange', render);
  window.addEventListener('storage', (ev) => { if (ev.key === KEY) { st = Object.assign(st, load()); if (document.activeElement !== input) showMin(); render(); } });
}
