// ─────────────────────────────────────────────────────────────────────────────
// koei-refresh.mjs — 過去回が残る市（川崎・静岡・横浜・神戸・相模原）の新しい回を取り込む。
//
//   node scripts/koei-refresh.mjs            # 取りに行って、増えた市だけ作り直す
//   node scripts/koei-refresh.mjs --check    # 取りに行くだけ（面は作り直さない）
//   node scripts/koei-refresh.mjs kobe       # 市を指定
//
// ★なぜ要るか（2026-09-17）
//   5市の面は「募集回を何回ぶん読んだか」が売りなのに、取り込みが手作業だった。
//   募集は静岡が年6回・神戸が年4回・川崎と横浜が年数回・相模原が年2回あるので、
//   放っておくと**面のほうが古い回で止まる**。売っている中身が古くなる。
//   [[stale-production-build-drift]]
//
// ★見張り（koei-watch.mjs）とは役割が違う。
//   見張り  … 過去回が**消える**市。中身は見ず、出た瞬間に拾って貯めるだけ。
//   こちら  … 過去回が**残る**市。増えた回があれば読み直して面まで作り直す。
//
// ★増えていなければ何もしない。毎日回しても、面もKVも触らない。
//   「作り直したかどうか」は回の数で決める。ファイルの新しさでは決めない
//   （同じ回のPDFが差し替わっただけで面を作り直すと、無駄に版が動く）。
// ─────────────────────────────────────────────────────────────────────────────
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { KOEI_ALL as CITIES } from './koei-lib.mjs'   // 無料にした市（free）も月次で取り直す

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const CHECK = args.includes('--check')
const want = args.filter((a) => !a.startsWith('-'))
// 取り込みの手順がある市だけ（見張りで貯めている市はここに入れない）
const KEYS = ['kawasaki', 'shizuoka', 'yokohama', 'kobe', 'sagamihara']
  .filter((k) => !want.length || want.includes(k))

// ★2026-12-15 --ci（GitHub Actions の koei-jutaku.yml から毎週）。
//   ・「増えたか」は手元の生データ（.gitignore）ではなく、コミットしてある台帳 data/koei-refresh-ledger.json と比べて決める
//     （CI には前回の生データが無い。台帳は回ごとの行数・募集戸数・申込数の和だけ＝面に出している数の素）。
//   ・★読み取りのずれの関所：台帳にある回を読み直した数が1つでも台帳と違えば、その市は「読み取りがずれた」とみなし、
//     生データを前の版に戻して作り直さない（手元）／CI では何も作り直さずに止める。
//     実例：2026-12-15 手元の PyMuPDF が 2.0 に上がっていて、相模原の過去13回の読み取りが変わり、公表の合計が1回を除いて読めなくなった。
//     そのまま作ると「倍率の推移」の看板から相模原が消えていた。
//   ・有料の市（静岡）は CI では作り直さない（有料資料を KV に入れられるのは手元だけ。面だけ進むと、買った人に古い資料が届く）。
//     新しい回は生データから外して、警告だけ出す（手元で node scripts/koei-refresh.mjs shizuoka を回して、KV と同じ回に出す）。
const CI = args.includes('--ci')
const LEDGER = path.join(ROOT, 'data', 'koei-refresh-ledger.json')
const run = (cmd, cmdArgs) =>
  execFileSync(cmd, cmdArgs, { cwd: ROOT, encoding: 'utf8', timeout: 30 * 60e3, shell: true })
const dataPath = (key) => path.join(ROOT, 'data', `${key}-bairitsu.json`)
const readData = (key) => (fs.existsSync(dataPath(key)) ? JSON.parse(fs.readFileSync(dataPath(key), 'utf8')) : null)
// 回ごとの行数・募集戸数・申込数の和（使った回だけ）＋行の中身の指紋（住宅名・型式の読み違いも拾う）＋公表の合計との照合の結果
//   ★和だけでは足りない：2026-12-15 の相模原は和が同じまま、型式の字と「公表の合計」の読み取りだけが変わっていた。
const summary = (raw) => {
  const S = {}, H = {}
  for (const r of raw?.rows || []) {
    const s = (S[r.round] ||= { rows: 0, koho: 0, mo: 0 })
    s.rows++; s.koho += Number(r.koho) || 0; s.mo += Number(r.moushikomi) || 0
    ;(H[r.round] ||= []).push(JSON.stringify(Object.keys(r).sort().map((k) => [k, r[k]])))
  }
  const L = Object.fromEntries((raw?.ledger || []).map((l) => [l.round, l]))
  for (const [k, s] of Object.entries(S)) {
    s.mo = Math.round(s.mo * 1000) / 1000
    s.h = createHash('sha1').update(H[k].sort().join('\n')).digest('hex').slice(0, 12)
    const l = L[k] || {}
    s.match = l.match ?? null
  }
  return S
}
const REF = fs.existsSync(LEDGER) ? JSON.parse(fs.readFileSync(LEDGER, 'utf8')) : { cities: {} }
const ghWarn = (m) => (CI ? console.log(`::warning::${m.replace(/\n/g, ' ')}`) : console.error(`★${m}`))

const grew = []
const broke = []
const drift = []
const later = []   // 有料で CI では作り直さなかった市
for (const key of KEYS) {
  const C = CITIES[key]
  const ref = REF.cities[key] || null
  const bak = fs.existsSync(dataPath(key)) ? fs.readFileSync(dataPath(key)) : null
  let warn = ''
  let fetchFailed = false
  try {
    process.stdout.write(`${C.city}：取りに行く… `)
    // ★取りに行けなかった（出典側が変わった）と、読めない回があっただけ、は別の話。
    //   一緒にすると、出典が消えても「一部の回が使えなかった」に見えて気づけない。
    try {
      run('node', [`scripts/${key}-fetch.mjs`])
    } catch (e) {
      fetchFailed = true
      throw e
    }
    run('python', [`scripts/${key}-parse.py`])
  } catch (e) {
    // ★終了コードが0でない＝失敗、とは限らない。川崎の読み取り機は「使えない回が
    //   あった」ことを終了コード1で伝えるが、使える回はちゃんと書き出している。
    //   ∴ 失敗かどうかは**読める回が残ったか**で決める。コードだけで切ると、
    //   毎回こけたことになって更新そのものが止まる（実際に止まった）。
    warn = String(e.message || e).split('\n')[0].slice(0, 120)
  }
  const restore = () => { if (bak) fs.writeFileSync(dataPath(key), bak) }
  // ★取れなかった市があっても他を止めない。出典側が落ちているだけのこともある。
  if (fetchFailed) {
    restore()
    broke.push(`${C.city}: 取りに行けなかった（入口が変わった可能性）— ${warn}`)
    console.log('取りに行けなかった')
    continue
  }
  const raw = readData(key)
  const now = summary(raw)
  const rs = Object.keys(now).sort()
  if (!rs.length) {
    restore()
    broke.push(`${C.city}: 読める回が1つも無い — ${warn}`)
    console.log('読み取りでこけた')
    continue
  }
  if (warn) console.log(`（使えない回があった。使える回は書き出せている：${warn}）`)
  // 読み取りのずれの関所（台帳にある回は、読み直しても数が1つも変わらないこと）
  if (ref) {
    const bad = Object.entries(ref).filter(([r, s]) => JSON.stringify(now[r] || null) !== JSON.stringify(s)).map(([r]) => r)
    if (bad.length) {
      restore()
      drift.push(`${C.city}: 台帳にある${bad.length}回（${bad.slice(0, 4).join('・')}${bad.length > 4 ? ' ほか' : ''}）の読み取りが台帳と合わない（PyMuPDF の版の違いなど）。作り直していません`)
      console.log('読み取りがずれた（作り直さない）')
      continue
    }
  }
  const added = ref ? rs.filter((r) => !ref[r]) : rs
  console.log(added.length ? `募集回 ${rs.length - added.length} → ${rs.length}（+${added.length}：${added.join('・')}）` : `募集回 ${rs.length}（増えていない）`)
  if (!added.length) continue
  if (CI && !C.free) {
    // 有料の市は CI では進めない：新しい回を生データから外す（看板・ハブ記事だけが先に進まないように）
    const keep = new Set(Object.keys(ref || {}))
    raw.rows = raw.rows.filter((r) => keep.has(r.round))
    if (raw.ledger) raw.ledger = raw.ledger.filter((l) => keep.has(l.round))
    fs.writeFileSync(dataPath(key), JSON.stringify(raw))
    later.push({ key, text: `${C.city}（${added.join('・')}）` })
    continue
  }
  grew.push({ key, city: C.city, before: rs.length - added.length, after: rs.length, now })
}

if (drift.length) drift.forEach((d) => ghWarn(`読み取りのずれ：${d}`))
if (later.length) ghWarn(`有料の市の新しい回は CI では出していません（有料資料を KV に入れるのは手元だけ）：${later.map((l) => l.text).join('・')} → 手元で node scripts/koei-refresh.mjs ${later.map((l) => l.key).join(' ')} を回してください`)

if (CI && drift.length) {
  // CI には前の生データが無い（戻せない）。ずれた市の生データで看板やハブ記事を作ると、その市が消える・数が変わる。∴ 何も作らない
  console.error('\nCI：読み取りのずれがあったので、面は1枚も作り直していません。')
  process.exitCode = 1
} else if (!grew.length) {
  console.log('\n新しい回はありませんでした。面もKVも触っていません。')
} else if (CHECK) {
  console.log(`\n増えた市 ${grew.length}：${grew.map((g) => `${g.city}(+${g.after - g.before})`).join('・')}`)
  console.log('--check なので面は作り直していません（台帳も書いていません）。')
} else {
  console.log(`\n▶ 増えた ${grew.length}市の面${CI ? '' : 'と有料資料'}を作り直します`)
  for (const g of grew) {
    run('node', ['scripts/koei-nerai.mjs', g.key])
    if (!CITIES[g.key].free) run('node', ['scripts/koei-put-pack.mjs', g.key])   // 無料にした市（2026-10-20〜）は売らないので KV に入れない（CI では有料の市はここに来ない）
    console.log(`  ✓ ${g.city}  ${g.before} → ${g.after}回`)
  }
  // ★回が増えたら、市営住宅の倍率の推移（看板 /koei/bairitsu-suii/・data/koei-suii.json・市別の記事の節）も作り直す（2026-10-04〜）。
  //   /<市>/ の⑤は koei-nerai.mjs が同じ数え方（scripts/koei-suii-lib.mjs）で出しているので、ここで揃えないと看板だけ古い回で止まる。
  run('node', ['scripts/koei-suii-build.mjs'])
  run('python', ['tools/build_koei_cities.py'])
  // ★生成器を回すと計測ビーコンが生成面から剥がれる。関所の前に必ず貼り直す。
  //   [[deploy-gate-after-generators]]
  run('node', ['scripts/stamp-offers.mjs'])
  run('node', ['scripts/toei-check.mjs'])
  // 台帳を進める（作り直した市だけ）
  for (const g of grew) REF.cities[g.key] = g.now
  REF.updated = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10)
  fs.writeFileSync(LEDGER, `${JSON.stringify(REF, null, 1)}\n`)
  console.log('\n計測の貼り直しと見え方の関所まで通りました。あとは push すれば公開されます。')
}

if (broke.length) {
  console.error(`\n★取り込めなかった市 ${broke.length}：`)
  broke.forEach((b) => console.error('  ' + b))
  process.exitCode = 1
}
