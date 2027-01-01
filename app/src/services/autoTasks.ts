/**
 * アプリが自動で登録するやること（User決定 2026-11-29）。管理者だけに見せる、ふつうのやること。
 *
 * - 品目を用意する: 品目がまだ無い店。品目が入ったら自動で済み
 * - 棚卸の導線を決める: 品目はあるが導線（場所の順）が無い店。導線ができたら自動で済み
 * - 導線に入っていない品目 n件: 導線はあるが、どの場所にも入っていない品目があるとき。n は今の数に直す。0件で自動で済み。
 *   済んだときより入っていない品目が増えたら（品目を新しくしたとき）新しく登録し直す。自動で済んだときは文面を「全部入りました」
 *   （0件）にするので、1件でも出れば登録し直す。人が済みにしたときは、そのときの数より増えたときだけ
 *  （済んだ人の名前はサーバーが書き換えるので、目印にしない）
 * - 非表示の候補 n件: 非表示の候補に印を付けた品目があるとき（User 2026-12-29）。数え方・出し直しは「導線に入っていない品目」と同じ
 * - 棚卸が開いたままです／発注が開いたままです: 前の日に始めて、まだ終えていない棚卸・発注があるとき（開きっぱなし・User 2026-12-06）。
 *   セッションごとに id（`…_stock_<セッション>`）を分け、終えたら自動で済み。別のセッションがまた開きっぱなしになれば、そのセッションで出す
 * - 棚卸が1か月以上ありません（最後は M/D）: 最後に完了した棚卸から30日以上（User 2026-12-07）。最後の日ごとに id を分け、
 *   棚卸を完了すると自動で済み。また30日たてば、その日の分で出す
 * - 人の手では直せず・消せない（済みにするだけ・D-070）。前に消した行は無いものとして、条件がそろえば別の id で出し直す
 * - 開いている間は日付を今日へ送る（「遅れ」にしない）
 *
 * ここは決めるだけ（純粋関数）。書き込みは composables/useAutoTasks.ts
 */
export const AUTO_BY = 'pantops'

/** 途中の棚卸・発注（セッションの id と始めた日） */
export interface OpenSession { id: string, day: string }
/** 決めるときに見る店の様子 */
export interface AutoState {
  code: string, today: string, stamp: string, hasItems: boolean, places: number, missing: number, hide?: number,
  lastStock?: string | null, staleStock?: OpenSession | null, staleOrder?: OpenSession | null,
}
/** この店の自動のやること（手元の一覧の1件。使うところだけ読む） */
export interface AutoTaskRow { id: string, text?: unknown, date?: unknown, doneAt?: unknown, deletedAt?: unknown }
export type AutoOp =
  | { op: 'add', id: string, text: string, note: string }
  | { op: 'patch', id: string, fields: { text?: string, date?: string } }
  | { op: 'done', id: string, fields?: { text: string } }
interface AutoDef {
  k: string, note: string, text: (s: AutoState) => string,
  want?: (s: AutoState) => boolean, keyed?: (s: AutoState) => string | null | undefined,
  repeat?: boolean, count?: (s: AutoState) => number, doneText?: string,
}

const DEFS: AutoDef[] = [
  { k: 'items', want: s => !s.hasItems, text: () => '品目を用意する',
    note: 'ホームの「ファイルから取り込む」（CSV・Excel・PDF）か、棚卸をしながらその場で登録できます。品目が入ると自動で済みになります。' },
  { k: 'route', want: s => s.hasItems && !s.places, text: () => '棚卸の導線を決める',
    note: 'メニューの「品目整理」で、棚卸で回る場所の順（導線）を決めます。決めると、数える順に品目が並びます。導線ができると自動で済みになります。' },
  { k: 'unrouted', repeat: true, want: s => s.hasItems && s.places > 0 && s.missing > 0, text: s => `導線に入っていない品目 ${s.missing}件`, count: s => s.missing,
    doneText: '導線に入っていない品目（全部入りました）',
    note: 'メニューの「品目整理」の「導線に入っていない品目」から入れられます。全部入ると自動で済みになります。' },
  { k: 'hide', repeat: true, want: s => s.hasItems && !!s.hide, text: s => `非表示の候補 ${s.hide ?? 0}件`, count: s => s.hide ?? 0,
    doneText: '非表示の候補（全部確かめました）',
    note: 'メニューの「品目整理」の「非表示」で、隠すか残すかを決めます。候補が無くなると自動で済みになります。' },
  { k: 'stock', keyed: s => s.staleStock?.id, text: s => `棚卸が開いたままです（${_md(s.staleStock?.day)}から）`,
    note: '前の日に始めた棚卸が、まだ終わっていません。ホームの「棚卸」から続きを数えて完了するか、やめてください。終えると自動で済みになります。' },
  { k: 'stale', keyed: s => (s.lastStock && _days(s.lastStock, s.today) >= STALE_DAYS ? s.lastStock : null),
    text: s => `棚卸が1か月以上ありません（最後は ${_md(s.lastStock)}）`,
    note: '最後の棚卸から1か月以上たちました。在庫の数がずれていないか、棚卸をして確かめてください。棚卸を完了すると自動で済みになります。' },
  { k: 'order', keyed: s => s.staleOrder?.id, text: s => `発注が開いたままです（${_md(s.staleOrder?.day)}から）`,
    note: '前の日に始めた発注が、まだ終わっていません。ホームの「発注」から続けて確定するか、やめてください。終えると自動で済みになります。' },
]
const STALE_DAYS = 30   // 棚卸が無いと知らせるまでの日数（User 2026-12-07「1月以上実施されていない」）
const _days = (from: string, to: string): number => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000)
const _md = (d: string | null | undefined): string => { const m = /^\d{4}-(\d{2})-(\d{2})$/.exec(d || ''); return m ? `${Number(m[1])}/${Number(m[2])}` : '前の日' }
const _safe = (v: unknown): string => String(v || '').replace(/[^\w-]/g, '').slice(0, 24)

const _count = (text: unknown): number => Number((/(\d+)件/.exec(typeof text === 'string' ? text : '') || [])[1] || 0)
/** shopCode を id に使える形へ（id は [\w-]{1,64}・表の中で全店舗に1つ） */
export const autoPrefix = (code: unknown): string => `auto_${String(code || '').replace(/[^\w-]/g, '').slice(0, 24)}_`

/** ホームの「アプリから」で名前の下に出す、押した先の言葉。押した先は HomeTop の openApp */
export const AUTO_ACT = { items: 'データ管理を開く', route: '品目整理を開く', unrouted: '導線に入れる', hide: '隠すか残すかを決める', stock: '続きを開く', stale: '棚卸を始める', order: '続きを開く' } as const
/** 自動のやることの種類（id は auto_<店>_<種類>[_<印>]） */
export function autoKindOf(code: unknown, id: string): keyof typeof AUTO_ACT | null {
  const head = autoPrefix(code)
  const k = id.startsWith(head) ? id.slice(head.length).split('_')[0] : ''
  return k === 'items' || k === 'route' || k === 'unrouted' || k === 'hide' || k === 'stock' || k === 'stale' || k === 'order' ? k : null
}

/** tasks: この店の自動のやること（消したものも含む） */
export function planAutoTasks(s: AutoState, tasks: readonly AutoTaskRow[]): AutoOp[] {
  const out: AutoOp[] = []
  if (!s.code) return out
  for (const d of DEFS) {
    if (d.keyed) { _planKeyed(d.keyed, d, s, tasks, out); continue }
    const want = d.want
    if (!want) continue
    const base = autoPrefix(s.code) + d.k
    const all = tasks.filter(t => t.id === base || t.id.startsWith(base + '_'))
    // 前は人が消せた（消した種類は出さなかった）。今は消せないので、消した行は無いものとして扱う（User 2026-12-06）
    const mine = all.filter(t => !t.deletedAt)
    const taken = all.some(t => t.id === base)          // 同じ id は使えない（消した行が残っている）
    const open = mine.find(t => !t.doneAt)
    if (want(s)) {
      const text = d.text(s)
      if (open) {
        const fields = _fix(open, text, s.today)
        if (fields) out.push({ op: 'patch', id: open.id, fields })
      } else if (!mine.length) {
        out.push({ op: 'add', id: taken ? `${base}_${s.stamp}` : base, text, note: d.note })
      } else if (d.repeat) {
        const last = [...mine].sort((a, b) => String(b.doneAt).localeCompare(String(a.doneAt)))[0]
        if (last && (d.count?.(s) ?? 0) > _count(last.text)) out.push({ op: 'add', id: `${base}_${s.stamp}`, text, note: d.note })
      }
    } else if (open) {
      out.push(d.doneText ? { op: 'done', id: open.id, fields: { text: d.doneText } } : { op: 'done', id: open.id })
    }
  }
  return out
}

/** 済みの1件をまだに戻したとき、条件が続いているか（終えていれば、決め直したときにまた済みになる） */
export function stillWanted(s: AutoState, t: AutoTaskRow, all: readonly AutoTaskRow[]): boolean {
  const mine = (o: AutoTaskRow, d: AutoDef) => { const base = autoPrefix(s.code) + d.k; return o.id === base || o.id.startsWith(base + '_') }
  const d = DEFS.find(x => mine(t, x))
  if (!d || planAutoTasks(s, [{ ...t, doneAt: null }]).some(o => o.op === 'done' && o.id === t.id)) return false
  // 店に1つのもの（導線に入っていない品目 など）は、いちばん新しい1件だけ
  return !!d.keyed || !all.some(o => o.id !== t.id && !o.deletedAt && mine(o, d) && (!o.doneAt || String(o.doneAt) > String(t.doneAt)))
}

// セッションごとの自動のやること（開きっぱなしの棚卸・発注）。今のセッションの分だけ開いておき、ほかは済みにする
function _planKeyed(keyed: (s: AutoState) => string | null | undefined, d: AutoDef, s: AutoState, tasks: readonly AutoTaskRow[], out: AutoOp[]): void {
  const head = autoPrefix(s.code) + d.k + '_'
  const key = _safe(keyed(s))
  const want = key ? head + key : ''
  for (const t of tasks) {
    if (!t.id.startsWith(head) || t.deletedAt || t.doneAt || t.id === want) continue
    out.push({ op: 'done', id: t.id })                  // 終えた・別のセッションに替わった
  }
  if (!want) return
  const mine = tasks.find(t => t.id === want)
  if (mine?.deletedAt || mine?.doneAt) return           // 済んだ（同じセッションでは出し直さない）
  const text = d.text(s)
  if (!mine) { out.push({ op: 'add', id: want, text, note: d.note }); return }
  const fields = _fix(mine, text, s.today)
  if (fields) out.push({ op: 'patch', id: mine.id, fields })
}
// 開いている1件の直し: 文面を今の様子に・日付を今日へ送る。直すところが無ければ null
function _fix(t: AutoTaskRow, text: string, today: string): { text?: string, date?: string } | null {
  const fields: { text?: string, date?: string } = {}
  if (t.text !== text) fields.text = text
  if (typeof t.date === 'string' && t.date && t.date < today) fields.date = today
  return Object.keys(fields).length ? fields : null
}
