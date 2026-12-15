// 公営住宅の各ページに「次の募集」の箱を入れる（2026-12-15 新設）。
//   中身は data/koei-next.json（公式ページで確かめた日程だけ・確かめた日つき）。
//   面は月次の Actions や生成器が書き直すので、ほかの stamp-*.mjs と同じく公開の直前（pages.yml）に入れる。
//   入れる場所は、お知らせメールの1行（<!--oshirase-->）のすぐ後ろ。無ければ最初の </h1> の直後。
//   <!--koei-next--> 〜 <!--/koei-next--> があれば中身を入れ替える（何度回しても同じ結果）。
//
// ★古い日程を出し続けない。箱は、ページを開いた日が
//   ・最後の日（items の to・on のいちばん遅い日。items が無ければ確かめた日）を過ぎた、または
//   ・確かめた日から7日を過ぎた
//   ときに、ページの上で「公式ページでご確認ください」に切り替わる（data-until・data-checked を見る小さなスクリプト）。
//   ★それまで（2026-12-15 より前）は、12地域のどの面にも次の募集の日付が無く、滋賀は公表済みの結果を「公表前」と書いていた。
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const D = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'koei-next.json'), 'utf8'))
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const ISO = /^\d{4}-\d{2}-\d{2}$/
const die = (m) => { console.error(`停止：${m}`); process.exit(1) }
const day = (iso) => {
  const d = new Date(`${iso}T00:00:00Z`)
  return `${d.getUTCMonth() + 1}月${d.getUTCDate()}日（${'日月火水木金土'[d.getUTCDay()]}）`
}
const ymd = (iso) => `${Number(iso.slice(0, 4))}年${day(iso)}`
const addDays = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10)

// 日程の1行。年が変わる日だけ年を添える
function when (it, checkedYear) {
  const f = (iso) => (iso.slice(0, 4) === checkedYear ? day(iso) : ymd(iso))
  if (it.from && it.to) return `${f(it.from)}〜${it.to.slice(0, 4) === it.from.slice(0, 4) ? day(it.to) : ymd(it.to)}`
  if (it.on) return f(it.on)
  if (it.text) return esc(it.text)
  die(`日程の無い行：${JSON.stringify(it)}`)
}

function box (key, A) {
  if (!ISO.test(A.checked)) die(`${key}：checked が年月日でない`)
  for (const it of A.items) for (const k of ['from', 'to', 'on']) if (it[k] && !ISO.test(it[k])) die(`${key}：${k} が年月日でない（${it[k]}）`)
  const ends = A.items.map((it) => it.to || it.on).filter(Boolean).sort()
  const lim = addDays(A.checked, 7)
  // 日程の無い地域（「次の日程はまだ出ていません」だけ）は、確かめた日から7日まで、その一言を出しておく
  const until = ends.length ? ends[ends.length - 1] : lim
  const cy = A.checked.slice(0, 4)
  const li = A.items.map((it) => {
    const end = it.to || it.on
    return `<li${end ? ` data-end="${end}"` : ''}><strong>${when(it, cy)}</strong>　${esc(it.what)}${it.basis ? `<br><small>出どころ：${esc(it.basis)}</small>` : ''}</li>`
  }).join('')
  const body = `${li ? `<ul style="margin:6px 0 4px;padding-left:1.2em">${li}</ul>` : ''}${A.note ? `<p style="margin:6px 0">${esc(A.note)}</p>` : ''}`
  return `<!--koei-next--><div class="callout note koei-next" data-until="${until}" data-checked="${A.checked}" data-lim="${lim}" data-url="${esc(A.url)}">
<p style="margin:0"><span class="tag">次の募集</span><small>${ymd(A.checked)}に${esc(A.org)}の公式ページで確認</small></p>
<div class="koei-next-body">${body}</div>
<p style="margin:6px 0 0"><small>日程は変わることがあります。申し込む前に<a href="${esc(A.url)}" rel="nofollow">${esc(A.org)}の公式ページ</a>で必ずご確認ください。</small></p>
</div>
<script>(function(){var s=document.currentScript,b=s&&s.previousElementSibling;if(!b||!b.getAttribute)return;var t=new Date(Date.now()+324e5).toISOString().slice(0,10),u=b.getAttribute('data-until'),l=b.getAttribute('data-lim');var x=b.querySelectorAll('li[data-end]');for(var i=0;i<x.length;i++)if(x[i].getAttribute('data-end')<t)x[i].insertAdjacentHTML('beforeend',' <small>（終了）</small>');if(t>u||t>l){var a=document.createElement('a');a.href=b.getAttribute('data-url');a.rel='nofollow';a.textContent='公式ページ';var p=document.createElement('p');p.style.margin='6px 0';p.appendChild(document.createTextNode('次の募集の日程は、'));p.appendChild(a);p.appendChild(document.createTextNode('でご確認ください。'));var c=document.createElement('small');c.textContent='（当サイトが最後に公式ページで確認したのは '+b.getAttribute('data-checked')+' です）';p.appendChild(document.createElement('br'));p.appendChild(c);var d=b.querySelector('.koei-next-body');d.innerHTML='';d.appendChild(p)}})();</script><!--/koei-next-->`
}

let n = 0
for (const [key, A] of Object.entries(D.areas)) {
  const p = path.join(ROOT, key, 'index.html')
  if (!fs.existsSync(p)) die(`${key}/index.html が無い`)
  let h = fs.readFileSync(p, 'utf8')
  const B = box(key, A)
  const a = h.indexOf('<!--koei-next-->')
  if (a >= 0) {
    const e = h.indexOf('<!--/koei-next-->', a)
    if (e < 0) die(`${key}：箱の終わりの印が無い`)
    h = h.slice(0, a) + B + h.slice(e + '<!--/koei-next-->'.length)
  } else {
    const o = h.indexOf('<!--oshirase-->')
    const at = o >= 0 ? h.indexOf('</p>', o) + 4 : h.indexOf('</h1>') + 5
    if (at < 5) die(`${key}：入れる場所（</h1>）が無い`)
    h = `${h.slice(0, at)}\n${B}${h.slice(at)}`
  }
  fs.writeFileSync(p, h)
  n++
}
console.log(`次の募集の箱: ${n}面`)
