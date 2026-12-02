import { pageUrl, chan, toast } from './core.js';
import { host, corners } from './host.js';
import { project } from './project.js';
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
  const elapsed = () => st.pausedElapsed + (st.startedAt ? (Date.now() - st.startedAt) / 1000 : 0);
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
  <div class="pv-track"><div class="pv-needle"></div></div>
  <div class="pv-names"></div>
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
    if (st.startedAt) { st.pausedElapsed = elapsed(); st.startedAt = null; } else { st.startedAt = Date.now(); }
    save(); render();
  };
  $('.pv-go').addEventListener('click', (e) => { toggle(); e.currentTarget.blur(); });
  $('.pv-clock').addEventListener('click', (e) => { if (e.target !== input) toggle(); });
  // リセットは止めているときにだけ、開始ボタンの右隣に出す（ほかのボタンの位置は動かさない。話している最中は押せない）
  $('.pv-reset').addEventListener('click', () => { st.startedAt = null; st.pausedElapsed = 0; save(); render(); });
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
  strip.addEventListener('wheel', (e) => {
    e.preventDefault();
    wheelAcc += Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
    const step = Math.trunc(wheelAcc / 60);
    if (!step) return;
    wheelAcc -= step * 60;
    const cur = curIndex();
    browse = Math.max(-cur, Math.min(total - 1 - cur, browse + step));
    browseAt = Date.now();
    drawStrip(cur);
  }, { passive: false });
  // 帯に並べる枚数：帯の幅に入るだけ
  const fit = () => {
    // 大きい窓での文字・ボタンの拡大（控えめに最大1.35倍）
    const u = Math.max(1, Math.min(window.innerWidth / 1350, window.innerHeight / 950, 1.35));
    head.style.zoom = u; prevBtn.style.zoom = u; nextBtn.style.zoom = u;
    // 今のページの列の幅：行の高さに入る大きさ。ただし左右に送りボタンの幅を残す（ボタンをページのすぐ隣に置くため）
    const cs = getComputedStyle(container);
    const innerW = container.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    const colGap = parseFloat(cs.columnGap) || 0;
    const byHeight = (parent.clientHeight - 22) * 16 / 9 + 20;
    const bw = innerW < 700 ? 54 : 84;                                // 細い窓ではボタンを細くして、今のページの幅を残す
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

  function render() {
    const e = elapsed(), remain = st.dur - e, running = !!st.startedAt, started = e > 0;
    const warn = remain >= 0 && remain <= Math.min(300, st.dur * 0.15) && started;
    document.body.classList.toggle('pv-over', remain < 0);
    document.body.classList.toggle('pv-warn', warn);
    document.body.classList.toggle('pv-running', running);
    document.body.classList.toggle('pv-idle', !started && !running);
    $('.pv-count').textContent = remain >= 0 ? mmss(remain) : '+' + mmss(-remain);
    $('.pv-state span').textContent = remain < 0 ? '時間を超えています' : (running ? '残り時間' : (started ? '一時停止中' : '持ち時間を入力'));
    $('.pv-go').textContent = running ? '一時停止' : (started ? '再開' : '開始');
    /* 色を付けるのは「次に押すボタン」1つだけ。話す前は投影→開始、止めている間は再開、話している最中は次へ。
       ほかは白にして、手元で押す場所を探させない */
    const next = running ? 'next' : (started ? 'go' : (audOpen() ? 'go' : 'aud'));
    $('.pv-aud').classList.toggle('ghost', next !== 'aud');
    $('.pv-go').classList.toggle('ghost', next !== 'go');
    nextBtn.classList.toggle('pv-hi', next === 'next');
    $('.pv-reset').hidden = running || !started;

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
    $('.pv-needle').style.left = Math.min(100, (e / st.dur) * 100) + '%';
    $('.pv-needle').style.display = started ? '' : 'none';
    // ペース：全ページを同じ長さで話すと仮定した目安
    const pace = $('.pv-pace');
    if (!started || total < 2) { pace.textContent = ''; }
    else {
      const diff = Math.round((e - st.dur * (i / (total - 1))) / 60);
      pace.textContent = diff === 0 ? 'ほぼ予定どおり' : (diff > 0 ? `${diff}分 遅れ` : `${-diff}分 先行`);
      pace.classList.toggle('late', diff >= 2);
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
