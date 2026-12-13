/* 発表用HTMLの画面の部品。Marp のスライドに、一覧・操作画面（?view=presenter）・投影の3つの画面を目的から組む。
   書き出し（lib/write.mjs）が dist/presenter-view.js をHTMLの末尾へ埋め込む。投影の窓では何もしない。


   src/ を画面ごとに分けてあり、build.mjs が dist/presenter-view.js の1本にまとめる。埋め込むのは dist のほう。

   ねらい（PowerPoint の発表者ツールの形を引き継がない）：
   - 全画面にしない普通の窓。横長でも正方形でも、細くしてオンライン会議の画面の横へ置いても、同じ並びで読める
   - 縦に3段：上のパネル（必ず2段。1段目＝残り時間と操作、2段目＝進み具合のバー）→ 今のページ（左右に送りボタン）→ 前後のページの帯
   - すき間を埋め切らない。余白を残す（ぴっちり詰めると、どこを見ればよいか分からなくなる）。送りボタンも大きくしすぎない
   - 今のページを主役の大きさにする。前後のページは下の帯に、左から まえ … いま … つぎ の順で複数枚（矢印キーと同じ向き）
   - 入口はこの操作画面。投影画面（全画面にする側）は、ここの「投影」ボタンから別の窓で出す
   - 持ち時間は残り時間の数字そのものに打ち込む。開始前は「30:00」の分が入力欄で、開始すると同じ数字が減り始める。
     開始・リセットは数字のすぐ右にまとめ、出たり消えたりする物を右端に寄せる（ほかのボタンを動かさない）
   - 時間とページを別々のバーにせず、1本のバーに重ねる。バーの塗りがページの進み、針が時間の進み。
     針が塗りより先にいれば遅れ、後ろにいれば先行。区切るのは、原稿の隣の present-parts.txt に書いた3〜4つのパートだけで、
     下に薄い文字でパート名を出す（中扉ごとには区切らない）。バーの上には、いまいる章の中扉の文言を出す
   - 開始時刻（--start）があれば、その時刻に自動で数え始め、バーの下の両端に開始・終了、針の上に今の時刻を出す。
     開始前は大きい数字が開始までの残りを数える。押しでずれたときだけ「今すぐ開始」を押す
   - 表示は足さない。キーの案内・重複した数字のような、無くても困らないものは置かない
   状態は localStorage に持つので、窓を読み込み直しても続きから数える。 */
import { startEngine } from './engine.js';
import './host.js';
import './project.js';
import { initOverview } from './overview.js';
import { initAudience } from './audience.js';
import { initPresenter } from './presenter.js';
import { initTransitions } from './transition.js';

startEngine();
initTransitions();
const view = document.body.dataset.bespokeView;
if (view === 'overview') initOverview();
else if (view === '' && window.name === 'pv-audience') initAudience();
else if (view === 'presenter') initPresenter();
