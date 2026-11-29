/* 画面の行き来：一覧（?view=overview。URL を開いた最初の画面）⇄ 操作画面（?view=presenter。1枚ずつ手元で送る）、
   どちらからも「投影」で投影画面（view なし）を別の窓に出す。同期キー（sync）を引き継ぐので、どの窓も同じページを指す */
export const pageUrl = (view, page) => {
  const q = new URLSearchParams(location.search);
  q.delete('closeOnSelect');
  if (view) q.set('view', view); else q.delete('view');
  const k = q.get('sync') || history.state?.marpBespokeSyncKey;
  if (k) q.set('sync', k);
  return location.pathname + '?' + q.toString() + (page ? '#' + page : location.hash);
};
// 窓どうしの連絡（投影画面の窓と操作画面が、互いの有無と状態を伝え合う）
export const chan = 'BroadcastChannel' in window ? new BroadcastChannel('pv:' + location.pathname) : null;
export const toast = (text, ms = 7000) => {
  const t = document.createElement('div');
  t.textContent = text;
  t.style.cssText = 'position:fixed;left:50%;bottom:40px;transform:translateX(-50%);z-index:2147483647;max-width:min(560px,calc(100vw - 32px));padding:14px 22px;border-radius:14px;background:#14262f;color:#fff;font:600 15px/1.5 -apple-system,BlinkMacSystemFont,"Hiragino Sans",sans-serif;box-shadow:0 10px 30px rgba(20,50,70,.3)';
  document.body.appendChild(t);
  setTimeout(() => t.remove(), ms);
};
// 操作画面へ移ったあとに出す案内（一覧から押したときは、移った先の操作画面で出す）
try { const m = sessionStorage.getItem('pv-toast'); if (m) { sessionStorage.removeItem('pv-toast'); addEventListener('load', () => toast(m)); } } catch {}
export const activePage = () => {
  const all = [...document.querySelectorAll('.bespoke-marp-parent > svg.bespoke-marp-slide')];
  return Math.max(0, all.findIndex((s) => s.classList.contains('bespoke-marp-active'))) + 1;
};
