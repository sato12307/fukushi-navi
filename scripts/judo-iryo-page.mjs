// 2026-12-17 上書きが断られたら一時ファイル→付け替えで書く（ミニPCの Windows だけ。部品が無ければ何もしない）
await import(new URL('../../tools/safe-write.mjs', import.meta.url)).catch(() => {})
// ─────────────────────────────────────────────────────────────────────────────
// judo-iryo-page.mjs — 重度心身障害者医療費助成（マル障・重度医療・福祉医療）の都道府県別の面 /judo-iryo/ を作る。
//   node scripts/judo-iryo-page.mjs        → judo-iryo/index.html と sitemap.xml の1行
//   node scripts/judo-iryo-page.mjs --dry  → 書かずに確かめの結果だけ
//
// ★なぜ（2026-10-20 ユーザー「のこった案をすべてフクシルに増床してくれ」・裁定 5「再公開してよい県だけ可」）
//   第191回の条件つきの看板。Bing 90日＝重度心身障害者医療費助成制度 3,628・重度心身障害者医療費受給者証 2,534・マル障 1,061・
//   重度障害者医療証 1,022。国の一枚表が無く、制度は都道府県が市町村に補助する形で、名前も中身も県ごとに違う。
// ★中身（対象・所得制限・自己負担・支払い方）を載せるのは、県のサイトの規約が「出典を書けば再公開してよい」と明示している
//   北海道・和歌山県・岡山県だけ（data/judo-iryo.json の a）。ほかの44都府県は制度の名前と公式ページへのリンクだけ（b）。
//   リンクに条件がある道県（北海道・長野県）はトップページへリンクし、制度ページの URL は文字で書く。
// ─────────────────────────────────────────────────────────────────────────────
import fs from 'node:fs'
import path from 'node:path'
import { ROOT, esc, die, toolPage, writeTool } from './tool-page.mjs'

const DRY = process.argv.includes('--dry')
const REL = 'judo-iryo/'
const D = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'judo-iryo.json'), 'utf8'))
const ORDER = ['北海道', '青森県', '岩手県', '宮城県', '秋田県', '山形県', '福島県', '茨城県', '栃木県', '群馬県', '埼玉県', '千葉県', '東京都', '神奈川県', '新潟県', '富山県', '石川県', '福井県', '山梨県', '長野県', '岐阜県', '静岡県', '愛知県', '三重県', '滋賀県', '京都府', '大阪府', '兵庫県', '奈良県', '和歌山県', '鳥取県', '島根県', '岡山県', '広島県', '山口県', '徳島県', '香川県', '愛媛県', '高知県', '福岡県', '佐賀県', '長崎県', '熊本県', '大分県', '宮崎県', '鹿児島県', '沖縄県']

// ── 確かめ ───────────────────────────────────────────────────────────────────
const all = [...D.a.map((x) => ({ ...x, kind: 'a' })), ...D.b.map((x) => ({ ...x, kind: 'b' }))]
const byPref = new Map(all.map((x) => [x.pref, x]))
if (all.length !== 47 || byPref.size !== 47 || ORDER.some((p) => !byPref.has(p))) die('47都道府県がそろっていないか、重なっています')
if (D.a.map((x) => x.pref).join() !== '北海道,和歌山県,岡山県') die('中身を載せる県（規約で再公開を認める県）が北海道・和歌山県・岡山県ではありません')
for (const x of all) if (!/^https:\/\//.test(x.url) || !x.name) die(`${x.pref} の名前か URL がありません`)
for (const x of D.a) if (!x.taisho?.length || !x.shotoku || !x.futan?.length || !x.license) die(`${x.pref} の中身（対象・所得制限・自己負担・規約）が欠けています`)
console.log(`確かめ：47都道府県（中身を載せる3道県・制度の名前と公式ページだけ44都府県）`)

// ── 面 ─────────────────────────────────────────────────────────────────────
const link = (x) => x.linkTop
  ? `<a href="${esc(x.linkTop)}" rel="nofollow">${esc(x.pref)}のホームページ</a>（制度のページ：${esc(x.url)}）`
  : `<a href="${esc(x.url)}" rel="nofollow">${x.unknown ? esc(x.pref) + 'のホームページ' : '公式の案内'}</a>`
const card = (x) => `  <div class="callout note" id="p-${ORDER.indexOf(x.pref) + 1}">
    <p><span class="tag">${esc(x.pref)}</span><strong>${esc(x.name)}</strong>（${esc(x.pref)}の補助の基準・市町村が実施）</p>
    <p><strong>対象</strong></p>
    <ul>${x.taisho.map((t) => `<li>${esc(t)}</li>`).join('')}${x.rojin ? `<li>${esc(x.rojin)}</li>` : ''}</ul>
    <p><strong>所得制限</strong>：${esc(x.shotoku)}</p>
    <p><strong>自己負担</strong></p>
    <ul>${x.futan.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>
    <p><strong>支払い方</strong>：${esc(x.shiharai)}</p>
    ${x.chui.map((t) => `<p class="mini-note">${esc(t)}</p>`).join('\n    ')}
    <p class="mini-note">出典：${esc(x.pref)}ホームページ「${esc(x.name.split('（')[0])}」（${x.linkTop ? esc(x.url) + '・' + esc(x.pageDate || '') + 'の表示' : `<a href="${esc(x.url)}" rel="nofollow">${esc(x.url)}</a>`}）を加工して作成（${esc(x.license)}）。${x.linkTop ? `<a href="${esc(x.linkTop)}" rel="nofollow">${esc(x.pref)}のホームページ</a>` : ''}</p>
  </div>`
const rows = ORDER.map((p) => { const x = byPref.get(p); return `<tr><th>${esc(p)}</th><td>${esc(x.name)}${x.kind === 'a' ? `<br><small><a href="#p-${ORDER.indexOf(p) + 1}">このページで中身を見る</a></small>` : ''}</td><td>${link(x)}</td></tr>` }).join('\n')
const A = Object.fromEntries(D.a.map((x) => [x.pref, x]))
const FAQ = [
  ['重度心身障害者医療費助成制度とは何ですか？', '重い障害のある人が医療機関にかかったときの、健康保険の自己負担（窓口で払う分）の全部や一部を助成する制度です。実施するのは市町村で、都道府県が費用の一部を補助しています。名前は「マル障」「重度医療」「福祉医療」などで、対象になる障害の程度・所得制限・自己負担の額・支払い方は、都道府県と市町村によって違います。'],
  ['重度心身障害者医療費受給者証とは？', '助成の対象と認められた人に市町村が交付する証明書です。医療機関の窓口で健康保険の資格確認書（マイナ保険証）と一緒に見せると、自己負担が助成された額になります（県外の医療機関などでは、いったん払ってから市町村に申請する場合があります）。申請はお住まいの市区町村の窓口です。'],
  ['所得制限はありますか？', `多くの道府県で所得制限があります。たとえば${A['和歌山県'].pref}は特別児童扶養手当の所得制限を準用し、${A['北海道'].pref}は特別児童扶養手当に準拠、${A['岡山県'].pref}は老齢福祉年金に準じた所得制限です。特別児童扶養手当の所得制限の額は<a href="../teate/shogai/">3つの手当のページ</a>で確かめられます。`],
  ['65歳を過ぎてから障害者手帳を取っても対象になりますか？', `${A['和歌山県'].pref}と${A['岡山県'].pref}は、65歳以上で新たに当てはまった人を対象外にしています。ほかの都府県の扱いは、それぞれの公式の案内で確かめてください。`],
]

const body = `  <p class="lead"><strong>重度心身障害者医療費助成</strong>（マル障・重度医療・福祉医療などと呼ばれます）は、重い障害のある人の医療費の自己負担を助成する制度です。<strong>実施するのは市町村</strong>で、都道府県が費用の一部を補助しています。そのため<strong>名前も中身も都道府県ごとに違います</strong>。このページでは、47都道府県の制度の名前と公式の案内を1枚にまとめました。</p>

  <div class="callout point">
    <p><span class="tag">このページの載せ方</span>対象・所得制限・自己負担まで載せているのは、県のホームページの利用規約が、出典を書けば内容を再公開してよいと定めている<strong><a href="#p-1">北海道</a>・<a href="#p-30">和歌山県</a>・<a href="#p-33">岡山県</a></strong>です。ほかの都府県は、規約で無断の転載を認めていないため、制度の名前と公式の案内へのリンクだけにしています。どの道府県も、市町村が上乗せや独自の決まりを持っていることがあるので、最後はお住まいの市区町村の窓口で確かめてください。</p>
  </div>

  <h2 id="ichiran">47都道府県の制度の名前と公式の案内</h2>
  <div class="table-wrap"><table class="fit">
    <thead><tr><th>都道府県</th><th>制度の名前</th><th>公式の案内</th></tr></thead>
    <tbody>
${rows}
    </tbody>
  </table></div>
  <p class="mini-note">${esc(D.checkedAt)}に各都道府県のホームページで確かめました。茨城県はホームページの障害（2026年10月16日〜）で、愛知県はサイトが開けず、制度のページを確かめられていません。青森県・山形県・徳島県は、県の制度だけを説明したページが見つからなかったため、関係する県のページを載せています。北海道と長野県はトップページ以外へのリンクに問い合わせが要る決まりなので、トップページにリンクし、制度のページの URL を文字で書いています。</p>

  <h2 id="naiyo">北海道・和歌山県・岡山県の中身（道県の補助の基準）</h2>
${D.a.map(card).join('\n')}

  <h2 id="tetsuzuki">受け方</h2>
  <ul>
    <li>申請は、お住まいの<strong>市区町村の窓口</strong>（障害福祉・医療助成の担当）です。障害者手帳など、対象であることが分かるものを持っていきます。</li>
    <li>認められると<strong>受給者証</strong>（医療証・受給資格証など）が交付されます。医療機関の窓口で、健康保険の資格確認書やマイナ保険証と一緒に見せます。</li>
    <li>県外の医療機関を受診したときなどは、いったん窓口で払い、あとで市区町村に申請して払い戻しを受けることがあります。</li>
    <li>入院時の食事代や差額ベッド代は、助成の対象外のことが多いです（${A['和歌山県'].pref}は対象外と明記）。</li>
  </ul>
`

const html = toolPage({
  rel: REL,
  title: '重度心身障害者医療費助成制度とは｜47都道府県の名前と公式の案内（マル障・重度医療・福祉医療）｜フクシル',
  desc: '重度心身障害者医療費助成（マル障・重度医療・福祉医療）は、重い障害のある人の医療費の自己負担を助成する制度で、市町村が実施し都道府県が補助します。47都道府県の制度の名前と公式の案内を1枚に。北海道・和歌山県・岡山県は対象・所得制限・自己負担まで掲載。受給者証の使い方も。',
  ogTitle: '重度心身障害者医療費助成制度（47都道府県の名前と公式の案内）',
  published: '2026-10-20',
  crumb: '重度心身障害者医療費助成（都道府県別）',
  h1: '重度心身障害者医療費助成制度',
  h1sub: '47都道府県の名前と公式の案内（マル障・重度医療・福祉医療）',
  updatedNote: '各都道府県のホームページで確かめた内容',
  body,
  faq: FAQ.map(([q, a]) => [q, a.replace(/<[^>]+>/g, '')]),
  related: '障害のある子・家族の手当は<a href="{{UP}}teate/shogai/">特別児童扶養手当・障害児福祉手当・特別障害者手当</a>、障害者控除の認定書は<a href="{{UP}}shogai-kojo/">障害者控除対象者認定書</a>、通院の医療費は<a href="{{UP}}jiritsu/">自立支援医療</a>、月の医療費の上限は<a href="{{UP}}articles/kougaku-ryouyouhi-2026.html">高額療養費の計算機</a>へ。',
  sources: D.a.map((x) => ({ name: `${x.pref}「${x.name}」（${x.license}）`, url: x.url })),
  disclaimer: 'このページは、各都道府県のホームページの案内（2026年10月20日に確認）をもとにしています。この制度は市町村が実施していて、対象・所得制限・自己負担・手続きは市町村によって違うことがあります。受けられるかどうかと額は、お住まいの市区町村の窓口で確かめてください。北海道・和歌山県・岡山県の内容は、各道県の利用規約にもとづき加工して作成しています。',
})
if (!html.includes('id="ichiran"')) die('面の組み立てに失敗しました')
writeTool(REL, html, { dry: DRY })
