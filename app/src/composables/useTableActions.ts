/**
 * 棚卸の表の操作（品目の編集の保存・表からの数の更新・払って 0・長押しでまとめて）。App.vue から移した（TS-001 段階A）。
 * 品目と在庫は useConfig・useInventory（どちらも1つ）、画面の状態は sessionScreenState.js から読む。
 * App からは、App だけが持つもの（同期の有無・入力の止め・トースト・記録の付け方・発注の確定）を受け取る。
 */
import { useConfig } from './useConfig.js'
import { useInventory } from './useInventory.js'
import { broadcastUpdate, broadcastRemove, broadcastRecountFlag, lockedIngredients } from './useSync.js'
import { deviceName } from './useDeviceId.js'
import { effectiveLot } from '../services/lot.js'
import { askConfirm, askText } from './askConfirm.js'
import { sessionMode, confirmState, orderDraft, orderNone, conflictQueue } from './sessionScreenState.js'
import { isRecord } from './configShape.js'
import type { Ref } from 'vue'
import type { EditSavePayload } from '../utils/qtySheetTypes.js'

type ShowToast = (msg: string, duration?: number, type?: string) => void
/** 品目の編集の保存。汎用軸の値は渡されたときだけ変える */
type EditSave = Omit<EditSavePayload, 'tagA' | 'tagB' | 'qty'> & { qty?: number | null, tagA?: string, tagB?: string }
/** 発注の確定（useQuantityConfirm の _applyOrderConfirm） */
type ApplyOrderConfirm = (p: { ingredient: string, stock: null, orderQty: number, unit: unknown, lot: unknown }) => unknown
interface TableActionDeps {
  syncActive: Readonly<Ref<boolean>>
  inputLocked: Readonly<Ref<boolean>>
  showToast: ShowToast
  markActivity: () => void
  _localAudit: (ingredient: string, action: string, delta: unknown, totalQty: unknown, unit: unknown) => void
  _applyOrderConfirm: ApplyOrderConfirm
}
const _text = (v: unknown): string => (v == null ? '' : String(v))

// 品目の編集の保存（品目の名前・数・単位・ジャンル・単価・汎用軸）
function _useEditSave({ syncActive, showToast, markActivity }: Pick<TableActionDeps, 'syncActive' | 'showToast' | 'markActivity'>): (p: EditSave) => void {
  const { updateConfigItem, setItemTag } = useConfig()
  const { inventory, updateQty, removeItem } = useInventory()

  // 反映する数量: 入力があればそれ、無ければ元の数量。未入力品目はそのまま未入力
  function _applyEditedQty(n: string, qty: EditSave['qty'], unit: EditSave['unit'], oldEntry: { qty?: unknown, unit?: unknown } | null): void {
    const finalQty  = (qty !== null && qty !== undefined && !isNaN(qty)) ? qty : (oldEntry ? oldEntry.qty : null)
    const finalUnit = unit || _text(oldEntry?.unit)
    if (finalQty !== null && finalQty !== undefined) {
      updateQty(n, finalQty, finalUnit, deviceName.value || '名前未設定')
      if (syncActive.value) broadcastUpdate(n, Number(finalQty), finalUnit, deviceName.value || '名前未設定')
    }
  }

  // 品目編集モーダルの保存（品目名・数量・単位・ジャンル・単価をまとめて更新）
  function onEditSave({ originalName, name, qty, unit, category, price, tagA, tagB }: EditSave): void {
    const n = (name || '').trim()
    if (!n) return
    const oldEntry = inventory[originalName] ? { ...inventory[originalName] } : null
    const priceNum = parseFloat(price)
    const p = (!isNaN(priceNum) && priceNum > 0) ? priceNum : null

    const result = updateConfigItem(originalName, n, p, category || null, unit || '')
    if (!result) {
      showToast('その品目名は既に使われています', 3000, 'warning')
      return
    }

    // 汎用軸の値を反映（軸が未使用でも空文字で安全）
    if (tagA !== undefined) setItemTag(n, 0, tagA)
    if (tagB !== undefined) setItemTag(n, 1, tagB)

    // リネーム時は旧在庫エントリを削除（新名で入れ直す）
    if (n !== originalName && oldEntry) {
      removeItem(originalName)
      if (syncActive.value) broadcastRemove(originalName)
    }

    _applyEditedQty(n, qty, unit, oldEntry)

    confirmState.value = null
    markActivity()
    showToast(`「${n}」を更新しました`, 2500, 'success')
  }
  return onEditSave
}

// まとめて書き換える前に1回だけ訊く文
const _overwriteQuestion = (filled: string[], q: number): { title: string, body: string, ok: string } => ({
  title: `${filled.length}品目はもう数が入っています`,
  body: `${filled.slice(0, 5).join('、')}${filled.length > 5 ? ` ほか${filled.length - 5}品目` : ''}\n${q} に書き換えますか？`,
  ok: '書き換える',
})

/** 状態と、使う他の composable */
function _tableActionsSetup({
  syncActive, inputLocked, showToast, markActivity, _localAudit, _applyOrderConfirm,
}: TableActionDeps) {
  const { config, markHideCandidate } = useConfig()
  const { inventory, recountFlags, isCompleted, setItem, updateQty, setRecountFlag } = useInventory()
  const onEditSave = _useEditSave({ syncActive, showToast, markActivity })

  const _conflicted = (item: string): boolean => syncActive.value && (lockedIngredients.has(item) || conflictQueue.value.some(c => isRecord(c) && c.ingredient === item))
  return {
    syncActive, inputLocked, showToast, markActivity, _localAudit, _applyOrderConfirm, config, markHideCandidate, inventory, recountFlags,
    isCompleted, setItem, updateQty, setRecountFlag, onEditSave, _conflicted,
  }
}
type TableActionsAx = ReturnType<typeof _tableActionsSetup>

function onTableUpdate(ax: TableActionsAx, { item, qty, unit }: { item: string, qty: unknown, unit: unknown }): void {
  ax.updateQty(item, qty, unit, deviceName.value || '名前未設定')
  ax.markActivity()
  if (ax.syncActive.value && typeof qty === 'number') broadcastUpdate(item, qty, _text(unit), deviceName.value || '名前未設定')
}

// 行を左へ払って 0 を入れる（D-067）。数え終わって「無い」と分かった品目を、入力の画面を開かずに決める
async function onSwipeZero(ax: TableActionsAx, item: string): Promise<void> {
  if (ax.inputLocked.value || ax.isCompleted.value) return
  if (ax._conflicted(item)) { ax.showToast(`「${item}」の競合を先に解決してください`, 2500, 'warning'); return }
  if (sessionMode.value === 'order') { await _swipeOrderZero(ax, item); return }
  const cur = ax.inventory[item] ?? null
  // もう数が入っている品目は確かめる（払い間違いで数を消さない・User 2026-12-05）
  if (cur && Number(cur.qty) === 0) return
  if (cur && !await askConfirm({ title: `「${item}」を 0 にしますか？`, body: `いまの数 ${_text(cur.qty)}${_text(cur.unit)}`, ok: '0 にする' })) return
  if (ax.inputLocked.value || ax.isCompleted.value) return
  _setQtyDirect(ax, item, 0)
  ax.showToast(`${item} を 0 にしました`)
}

// 発注の行を左へ払う: 発注数を 0（発注しない）に決める（User 2026-12-07）。在庫の数には触れない
async function _swipeOrderZero(ax: TableActionsAx, item: string): Promise<void> {
  const cur = orderDraft.value[item]
  if (!cur && orderNone.value.includes(item)) return
  if (cur && Number(cur.orderQty) > 0 && !await askConfirm({ title: `「${item}」の発注を 0 にしますか？`, body: `いまの発注数 ${_text(cur.orderQty)}${_text(cur.unit)}`, ok: '0 にする' })) return
  if (ax.inputLocked.value || ax.isCompleted.value) return
  ax._applyOrderConfirm({ ingredient: item, stock: null, orderQty: 0, unit: cur?.unit ?? ax.config.units?.[item] ?? '', lot: cur?.lot ?? effectiveLot(ax.config.lotSizes?.[item]) })
  ax.markActivity()
  ax.showToast(`${item} の発注を 0 にしました`)
}

// 入力の画面を通さずに数を決める（払う・まとめて）。記録と配信は入力の画面と同じ
function _setQtyDirect(ax: TableActionsAx, item: string, q: number): void {
  const cur = ax.inventory[item] ?? null
  const unit = _text(cur?.unit ?? ax.config.units?.[item])
  const name = deviceName.value || '名前未設定'
  ax.setItem(item, q, unit, false, name)
  ax.markActivity()
  if (ax.syncActive.value) broadcastUpdate(item, q, unit, name, false)
  else ax._localAudit(item, cur ? 'overwrite' : 'new', q, q, unit)
}

function _bulkLater(ax: TableActionsAx, items: string[], name: string): void {
  let n = 0
  for (const it of items) {
    if (ax.recountFlags[it]) continue
    ax.setRecountFlag(it, true, name)
    if (ax.syncActive.value) broadcastRecountFlag(it, true)
    else { const cur = ax.inventory[it]; ax._localAudit(it, 'flag_recount', 0, cur?.qty ?? 0, cur?.unit ?? '') }
    n++
  }
  ax.markActivity()
  ax.showToast(`${n}品目を“あとで数える”にしました`, 2400, 'warning')
}

/** まとめて入れる数を訊く（やめたら null） */
async function _askBulkQty(count: number): Promise<number | null> {
  // inputmode は確認の画面（ConfirmSheet）が読む（askText の TextOpts）
  const opts = { title: `${count}品目に入れる数`, placeholder: '例：1', inputmode: 'decimal', maxLength: 10,
    validate: (x: string) => (Number.isFinite(Number(x)) && Number(x) >= 0 ? '' : '0 以上の数字で入れてください') }
  const v = await askText(opts)
  return v == null ? null : Math.round(Number(v) * 10000) / 10000
}

// 長押しでまとめて（User 2026-12-05）。0・数・あとで数える・非表示の候補を、選んだ品目に一度に
async function onBulk(ax: TableActionsAx, { action, items }: { action: string, items: string[] }): Promise<void> {
  if (ax.inputLocked.value || ax.isCompleted.value || !items?.length) return
  const name = deviceName.value || '名前未設定'
  if (action === 'candidate') {
    let n = 0
    for (const it of items) if (ax.markHideCandidate(it, name)) n++
    ax.showToast(`${n}品目を非表示の候補にしました`)
    return
  }
  if (action === 'later') { _bulkLater(ax, items, name); return }
  const q = action === 'qty' ? await _askBulkQty(items.length) : 0
  if (q == null) return
  const targets = items.filter(it => !ax._conflicted(it))
  // もう数が入っている品目があれば、まとめて1回だけ確かめる
  const filled = targets.filter(it => ax.inventory[it] && Number(ax.inventory[it].qty) !== q)
  if (filled.length && !await askConfirm(_overwriteQuestion(filled, q))) return
  if (ax.inputLocked.value || ax.isCompleted.value) return
  for (const it of targets) _setQtyDirect(ax, it, q)
  const skipped = items.length - targets.length
  ax.showToast(`${targets.length}品目を ${q} にしました${skipped ? `（競合中の${skipped}品目はそのまま）` : ''}`)
}

export function useTableActions(...args: Parameters<typeof _tableActionsSetup>) {
  const ax = _tableActionsSetup(...args)
  const bind = <A extends unknown[], R>(f: (ax: TableActionsAx, ...a: A) => R) => (...a: A): R => f(ax, ...a)
  return {
    onEditSave: ax.onEditSave, onTableUpdate: bind(onTableUpdate), onSwipeZero: bind(onSwipeZero), onBulk: bind(onBulk),
  }
}
