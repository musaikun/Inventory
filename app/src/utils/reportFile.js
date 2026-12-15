/**
 * 帳票（services/reportBuild.js の形）を PDF・Excel・CSV にする（User決定 2026-12-04）。
 * - CSV: ほかのソフトが読む形。見出しは英字の key・1行1件・合計行なし・数字にカンマや単位なし（BOM 付き UTF-8 は exportFile）
 * - Excel: 人が見る形。1行目に帳票の名前、2行目に期間など、見出しは日本語、最後に合計
 * - PDF: 印刷の画面を開く（「PDFに保存」を選ぶ）。A4 横
 */
import { downloadSheets } from './exportFile.js'

const _v = v => (v == null ? '' : v)
export const viewCols = rep => rep.cols.filter(c => !c.csvOnly)
export const csvCols = rep => rep.cols.filter(c => !c.viewOnly)

export function reportCsvRows(rep) {
  const cols = csvCols(rep)
  return [cols.map(c => c.key), ...rep.rows.map(r => cols.map(c => _v(r[c.key])))]
}

export function reportXlsxRows(rep) {
  const cols = viewCols(rep)
  const out = [[rep.title], [rep.meta.join('　')], [], cols.map(c => c.label), ...rep.rows.map(r => cols.map(c => _v(r[c.key])))]
  if (rep.total) out.push(cols.map(c => _v(rep.total[c.key])))
  return out
}

/** @param {'csv'|'xlsx'} format */
export async function downloadReport(rep, format, base) {
  const rows = format === 'csv' ? reportCsvRows(rep) : reportXlsxRows(rep)
  await downloadSheets([{ name: rep.title, rows }], format, base)
}

const _esc = s => String(s ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch])
/** 画面・PDF の数字（3桁区切り。差は＋を付ける） */
export function fmtCell(c, v) {
  if (v == null || v === '') return ''
  if (!c.num) return String(v)
  const n = Number(v)
  const s = (Math.round(n * 1000) / 1000).toLocaleString('ja-JP')
  return c.sign && n > 0 ? `+${s}` : s
}

/** 印刷用の HTML（1枚の文書） */
export function reportHtml(rep, { store = '', at = '' } = {}) {
  const cols = viewCols(rep)
  const th = cols.map(c => `<th class="${c.num ? 'n' : ''}">${_esc(c.label)}</th>`).join('')
  const td = r => cols.map(c => `<td class="${c.num ? 'n' : ''}${c.sign && Number(r[c.key]) < 0 ? ' neg' : ''}">${_esc(fmtCell(c, r[c.key]))}</td>`).join('')
  const body = rep.rows.map(r => `<tr>${td(r)}</tr>`).join('')
  const total = rep.total ? `<tr class="sum">${td(rep.total)}</tr>` : ''
  return `<!doctype html><html lang="ja"><head><meta charset="utf-8"><title>${_esc(rep.title)}</title><style>
@page{size:A4 landscape;margin:12mm}
body{font:11px/1.5 -apple-system,"Hiragino Sans","Noto Sans JP",sans-serif;color:#111;margin:0}
.h{display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 18px;border-bottom:2px solid #111;padding-bottom:6px;margin-bottom:8px}
h1{font-size:18px;margin:0;flex:1 1 auto}.h span{font-size:11px;color:#444}
table{border-collapse:collapse;width:100%;font-variant-numeric:tabular-nums}
thead{display:table-header-group}tr{page-break-inside:avoid}
th{background:#eef2f3;text-align:left;padding:4px 6px;border-bottom:1px solid #999;white-space:nowrap}
td{padding:4px 6px;border-bottom:1px solid #ddd}
.n{text-align:right;white-space:nowrap}.neg{color:#b91c1c;font-weight:700}
tr.sum td{font-weight:800;border-top:2px solid #111;border-bottom:none}
.note{margin-top:8px;font-size:10px;color:#444}
.f{display:flex;justify-content:space-between;margin-top:10px;font-size:10px;color:#555}
</style></head><body>
<div class="h"><h1>${_esc(rep.title)}</h1>${rep.meta.map(m => `<span>${_esc(m)}</span>`).join('')}</div>
<table><thead><tr>${th}</tr></thead><tbody>${body}${total}</tbody></table>
${rep.note ? `<p class="note">${_esc(rep.note)}</p>` : ''}
<div class="f"><span>${_esc(store)}</span><span>pantops で作成 ${_esc(at)}</span></div>
</body></html>`
}

/** 印刷の画面を開く（端末の「PDFに保存」で PDF にする）。見えない枠に書いて、その枠を印刷する */
export function printReport(rep, opts) {
  const f = document.createElement('iframe')
  f.setAttribute('aria-hidden', 'true')
  f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden'
  document.body.appendChild(f)
  const doc = f.contentWindow.document
  doc.open(); doc.write(reportHtml(rep, opts)); doc.close()
  const go = () => {
    try { f.contentWindow.focus(); f.contentWindow.print() } catch (_) {}
    setTimeout(() => f.remove(), 60000)
  }
  setTimeout(go, 200)
}
