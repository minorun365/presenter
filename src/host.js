/* 置き場の差し込み口。発表用HTMLを載せる先（ホスティング）ごとの事情は、本体に書かずにここから受け取る。
   置き場の側は、本体のスクリプトより前に window.pvHost を置く（present の --host で渡したファイルが、本体の直前に埋め込まれる）。
   どれも省ける。無ければ、素のファイルや静的ホスティングにそのまま置いたときの動きになる。

   - corners        画面の左右上の角に置き場のボタンが重なるなら true。一覧の帯と操作画面のパネルが、その分だけ両端を空ける。
                    省くと、別のページの枠（iframe）に入っているときだけ空ける
   - canDownload()  一覧の帯にダウンロードのボタンを出してよいかを返す。省くと出す
   - overviewBar({ bar, buttons, toast, canDownload })  一覧の帯にボタンを足す
   - thumb(svg)     操作画面の下の帯に写したスライド（1枚ぶんの svg の写し）へ手を入れる
   - stripKey()     下の帯を写し直すきっかけにしたい状態を文字列で返す（変わったら写し直す）
   - transitions(parts)  投影画面の切り替えアニメに、ほかのテーマの動きを足す。parts は動きを組む部品（A・ov・z・fit・fadeContent・E・rnd）で、
                    { themes: { テーマ名: 割り当て }, fx: { 動きの名前: { build, run } }, css: '足すCSS' } を返す（形は src/transition.js の THEMES と FX） */
export const host = window.pvHost || {};
export const corners = host.corners ?? window.parent !== window;
