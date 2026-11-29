/**
 * アプリが自動で登録するやること（User決定 2026-11-29）。管理者だけに見せる、ふつうのやること。
 *
 * - 品目を用意する: 品目がまだ無い店。品目が入ったら自動で済み
 * - 棚卸の導線を決める: 品目はあるが導線（場所の順）が無い店。導線ができたら自動で済み
 * - 導線に入っていない品目 n件: 導線はあるが、どの場所にも入っていない品目があるとき。n は今の数に直す。0件で自動で済み。
 *   済んだときより入っていない品目が増えたら（品目を新しくしたとき）新しく登録し直す。自動で済んだときは文面を「全部入りました」
 *   （0件）にするので、1件でも出れば登録し直す。人が済みにしたときは、そのときの数より増えたときだけ
 *  （済んだ人の名前はサーバーが書き換えるので、目印にしない）
 * - **人が消したら、その種類は二度と出さない**（条件がそろっていても）。決まった id で作り、消した行（deletedAt）を目印にする
 * - 開いている間は日付を今日へ送る（「遅れ」にしない）
 *
 * ここは決めるだけ（純粋関数）。書き込みは composables/useAutoTasks.js
 */
export const AUTO_BY = 'pantops'

const DEFS = [
  { k: 'items', want: s => !s.hasItems, text: () => '品目を用意する',
    note: 'ホームの「ファイルから取り込む」（CSV・Excel・PDF）か、棚卸をしながらその場で登録できます。品目が入ると自動で済みになります。' },
  { k: 'route', want: s => s.hasItems && !s.places, text: () => '棚卸の導線を決める',
    note: 'メニューの「品目リスト整理」で、棚卸で回る場所の順（導線）を決めます。決めると、数える順に品目が並びます。導線ができると自動で済みになります。' },
  { k: 'unrouted', repeat: true, want: s => s.hasItems && s.places > 0 && s.missing > 0, text: s => `導線に入っていない品目 ${s.missing}件`, count: s => s.missing,
    doneText: '導線に入っていない品目（全部入りました）',
    note: 'メニューの「品目リスト整理」の「導線に入っていない品目」から入れられます。全部入ると自動で済みになります。消すと、次からは出しません。' },
]

const _count = text => Number((/(\d+)件/.exec(text || '') || [])[1] || 0)
/** shopCode を id に使える形へ（id は [\w-]{1,64}・表の中で全店舗に1つ） */
export const autoPrefix = code => `auto_${String(code || '').replace(/[^\w-]/g, '').slice(0, 24)}_`

/**
 * @param {{ code: string, today: string, stamp: string, hasItems: boolean, places: number, missing: number }} s
 * @param {object[]} tasks この店の自動のやること（消したものも含む）
 * @returns {Array<{ op: 'add', id: string, text: string, note: string } | { op: 'patch', id: string, fields: object } | { op: 'done', id: string, fields?: object }>}
 */
export function planAutoTasks(s, tasks) {
  const out = []
  if (!s.code) return out
  for (const d of DEFS) {
    const base = autoPrefix(s.code) + d.k
    const mine = tasks.filter(t => t.id === base || t.id.startsWith(base + '_'))
    if (mine.some(t => t.deletedAt)) continue           // 人が消した ＝ もう出さない
    const open = mine.find(t => !t.doneAt)
    if (d.want(s)) {
      const text = d.text(s)
      if (open) {
        const fields = {}
        if (open.text !== text) fields.text = text
        if (open.date && open.date < s.today) fields.date = s.today
        if (Object.keys(fields).length) out.push({ op: 'patch', id: open.id, fields })
      } else if (!mine.length) {
        out.push({ op: 'add', id: base, text, note: d.note })
      } else if (d.repeat) {
        const last = [...mine].sort((a, b) => String(b.doneAt).localeCompare(String(a.doneAt)))[0]
        if (d.count(s) > _count(last.text)) out.push({ op: 'add', id: `${base}_${s.stamp}`, text, note: d.note })
      }
    } else if (open) {
      out.push(d.doneText ? { op: 'done', id: open.id, fields: { text: d.doneText } } : { op: 'done', id: open.id })
    }
  }
  return out
}
