/**
 * 品目リストの取込確認（`ItemImportPreviewModal`）の中身。取込の方法・別名の扱い・
 * 品目でない行や同名別コードの扱いから計画を組み、プレビューに出した計画をそのまま当てる。
 * 閉じる経路では config を変えない（取込は onConfirm だけ）。
 */
import { ref, computed, watch } from 'vue'
import {
  useConfig, IMPORT_MODE_MERGE, IMPORT_MODE_REPLACE, ALIAS_KEEP_EXISTING,
} from './useConfig.js'
import { confirmMasterImport } from '../utils/masterImportWarning.js'
import { summaryCounts, IMPORT_ERROR_NO_HEADER } from '../utils/itemImport.js'
import type { ImportPlan, AliasConflict } from '../utils/importPlan.js'
import { runBusy, HEAVY_ROWS } from './useBusy.js'

export interface ItemImportPreviewProps {
  // origin: 'csv'（推奨フォーマット）| 'mapped'（列指定）| 'pdf'（PDF/Excelから変換済み）
  origin: string
  csvText: string
  mapping: object | null
  filename: string
  hasHeader: boolean
  headerRow: number | null
  headerNamed: boolean | null
  /** 棚卸の最中。全入れ替えを止める */
  stocktakeOpen: boolean
}

/** 規格から読んだ入数の候補（D-050④）。中の単位（袋など）があれば inner */
export interface PackHint { name: string, text: string, caseSize: number, inner: { name: string, size: number } | null }
/** 画面に出す候補。直した値を重ねたもの（中の単位があれば、数と中の数からケースの数を出す） */
export type ShownPackHint = PackHint & { count?: number, innerSize?: number }
/** 取り込めなかった行（行番号・どこ・理由） */
export interface FailRow { line: number, what: string, reason: string }
/** 取り込めなかった欄 */
export interface ErrorRow { line: number, columnLabel: string, name: string, reason: string }

/** 取り込んだ結果（件数と取込の方法） */
export type ItemImportResult = ReturnType<ReturnType<typeof useConfig>['applyImportPlan']>

export interface ItemImportPreviewHooks {
  onImported: (res: ItemImportResult) => void
  onClose: () => void
  onMapColumns: (p: { csvText: string, filename: string }) => void
}

/** 画面に出す件数 */
export type ImportCounts = Record<
  'added' | 'updated' | 'unchanged' | 'removed' | 'truncated' | 'skipped' | 'errors' | 'unreadable' | 'total', number>

export const LIST_CAP = 20   // 長いリストは先頭だけ出し、残りは件数で示す
export const cap = <T>(list: readonly T[] | null | undefined): T[] => (list ?? []).slice(0, LIST_CAP)

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const num = (v: unknown): number => (typeof v === 'number' ? v : 0)
const str = (v: unknown): string => (v === undefined || v === null ? '' : String(v))

function toPackHint(v: unknown): PackHint | null {
  if (!isObj(v) || typeof v.name !== 'string' || typeof v.caseSize !== 'number') return null
  const inner = isObj(v.inner) && typeof v.inner.size === 'number' ? { name: str(v.inner.name), size: v.inner.size } : null
  return { name: v.name, text: str(v.text), caseSize: v.caseSize, inner }
}

interface PreviewState {
  plan: ImportPlan | null
  error: string
  errorCode: string
  rowErrors: unknown[]
  skippedRows: unknown[]
}

/** 状態と、使う他の composable */
function _itemImportPreviewSetupA(props: ItemImportPreviewProps, hooks: ItemImportPreviewHooks) {
  // キャンセル・Escape・オーバーレイクリックが重なっても、閉じる処理は1回だけ。
  const closed = ref(false)
  const { itemCount, planCSVImport, planMappedImport, applyImportPlan, setItemPack, config } = useConfig()
  // 規格から読んだ入数の候補（D-050④）。人が確かめる: 使う／使わない・数は直せる。取り込んだあとで品目へ入れる
  const packOff = ref<Record<string, boolean>>({})       // 品目 → true（使わない）
  const packEdit = ref<Record<string, Partial<Record<'caseSize' | 'count' | 'innerSize', number>>>>({})      // 品目 → 直した値
  const packHints = computed((): ShownPackHint[] => (plan.value?.packHints ?? []).flatMap((v): ShownPackHint[] => {
    const h = toPackHint(v)
    if (!h) return []
    const e = packEdit.value[h.name] ?? {}
    if (!h.inner) { const caseSize = e.caseSize ?? h.caseSize; return [{ ...h, caseSize }] }
    const count = e.count ?? Math.round(h.caseSize / h.inner.size), innerSize = e.innerSize ?? h.inner.size
    return [{ ...h, count, innerSize, caseSize: count * innerSize }]
  }))
  const packUnit = (name: string): string => str(plan.value?.units?.[name] || config.units?.[name] || '')
  const mode             = ref<string>(IMPORT_MODE_MERGE)
  const aliasPolicy      = ref<string | null>(null)          // null = 未選択（衝突があるうちは取込不可）
  const replaceConfirmed = ref(false)
  const importing        = ref(false)
  const importError      = ref('')   // 取込実行時のエラー（解析エラーは preview 側）
  const showDiff         = ref(false)
  const showSkipped      = ref(false)
  const showErrors       = ref(true)  // エラーは既定で開く（黙って除外しない）
  // 小計・区分見出しらしい行を品目として取り込むか。既定は外す（黙って足さない）。
  // 本当に「小計」という名前の品目がある店のために、ここから戻せる（黙って捨てもしない）。
  const keepMeta         = ref(false)
  // 同名・別コードの行を、名前にコードを付けて別々に登録するか。
  // 帳票が品目名を印字幅で切り詰めるせいで、サイズ違いの別商品が同じ名前になる。
  const splitByCode      = ref(false)
  // 前に削除した品目を入れ直すか。既定は入れない（削除は取込元と別に決めたことなので黙って戻さない）
  const restoreDeleted   = ref(false)

  const isMapped  = computed(() => props.origin === 'mapped')
  const isReplace = computed(() => mode.value === IMPORT_MODE_REPLACE)

  // 解析できないファイルはここでエラーになる。計画と一緒に1つの computed で持つ。
  const preview = computed((): PreviewState => {
    try {
      const opts = {
        mode: mode.value,
        aliasPolicy: aliasPolicy.value ?? ALIAS_KEEP_EXISTING,
        keepMeta: keepMeta.value,
        splitByCode: splitByCode.value,
        restoreDeleted: restoreDeleted.value,
      }
      const plan = isMapped.value
        ? planMappedImport(props.csvText, props.mapping ?? {}, {
            ...opts,
            hasHeader: props.hasHeader,
            ...(props.headerRow   !== null ? { headerRow: props.headerRow } : {}),
            ...(props.headerNamed !== null ? { headerNamed: props.headerNamed } : {}),
          })
        : planCSVImport(props.csvText, opts)
      return { plan, error: '', errorCode: '', rowErrors: [], skippedRows: [] }
    } catch (err: unknown) {
      // 1行も取り込めない場合も、行番号・列・理由は出す（何が悪かったのか消さない）
      const e = isObj(err) ? err : {}
      return {
        plan: null, error: str(e.message), errorCode: str(e.code),
        rowErrors: arr(e.errors), skippedRows: arr(e.skipped),
      }
    }
  })

  const plan      = computed(() => preview.value.plan)
  const summary   = computed(() => plan.value?.summary ?? null)
  const error     = computed(() => importError.value || preview.value.error)
  return {
    props, hooks, closed, itemCount, planCSVImport, planMappedImport, applyImportPlan, setItemPack, config, packOff, packEdit, packHints,
    packUnit, mode, aliasPolicy, replaceConfirmed, importing, importError, showDiff, showSkipped, showErrors, keepMeta, splitByCode,
    restoreDeleted, isMapped, isReplace, preview, plan, summary, error,
  }
}

function _itemImportPreviewSetupB(prev: ReturnType<typeof _itemImportPreviewSetupA>) {
  const { props, aliasPolicy, replaceConfirmed, importing, isMapped, isReplace, preview, plan, summary, error } = prev
  const needsMapping = computed(() => preview.value.errorCode === IMPORT_ERROR_NO_HEADER)

  // 解析に失敗したファイルは、この画面から列指定インポートへ渡せるようにする。
  // 「形式を確認してください」で行き止まりにすると、推奨フォーマットに合わない
  // 仕入先のCSVを取り込む手段が画面から消える（別画面のボタンを自力で探させない）。
  const canMapColumns = computed(() => !!error.value && !!props.csvText)
  const mapColumnsLabel = computed(() => (isMapped.value ? '列の指定をやり直す' : '列を指定して取り込む'))
  const counts = computed((): ImportCounts | null => {
    if (!summary.value) return null
    const c = summaryCounts(summary.value)
    const n = (k: keyof ImportCounts): number => c[k] ?? 0
    return {
      added: n('added'), updated: n('updated'), unchanged: n('unchanged'), removed: n('removed'),
      truncated: n('truncated'), skipped: n('skipped'), errors: n('errors'), unreadable: n('unreadable'),
      total: n('total'),
    }
  })

  const updatedSample   = computed(() => cap(summary.value?.updated))
  const removedSample   = computed(() => cap(summary.value?.removed))
  const skippedSample   = computed(() => cap(summary.value?.skipped))
  const errorSample     = computed(() => cap(summary.value?.errors).map((e): ErrorRow => {
    const r = isObj(e) ? e : {}
    return { line: num(r.line), columnLabel: str(r.columnLabel), name: str(r.name), reason: str(r.reason) }
  }))
  // 1件も取り込めなかったときの明細。読めない値では行を捨てなくなったので、
  // ここへ来る理由は「品目名が空」などの除外が主になる。理由を出さないと直しようがない。
  const failRows = computed((): FailRow[] => [
    ...preview.value.rowErrors.map(v => { const e = isObj(v) ? v : {}; return { line: num(e.line), what: str(e.columnLabel), reason: str(e.reason) } }),
    ...preview.value.skippedRows.map(v => { const sk = isObj(v) ? v : {}; return { line: num(sk.line), what: str(sk.name) || '—', reason: str(sk.reason) } }),
  ].sort((a, b) => a.line - b.line))
  const failSample = computed(() => cap(failRows.value))
  const conflicts       = computed((): AliasConflict[] => summary.value?.aliasConflicts ?? [])
  const conflictSample  = computed(() => cap(conflicts.value))
  const conflictKinds = computed(() => {
    const kinds: Record<AliasConflict['kind'], boolean> = { existing: false, item: false, file: false }
    for (const c of conflicts.value) if (c.kind in kinds) kinds[c.kind] = true
    return kinds
  })
  // 読めなかった欄。行は入っているが、その欄だけ触っていない。
  // 件数と元の値を出さないと「黙って壊さない」が守れない（捨てるのをやめた代わりに、言う）。
  const unreadable      = computed(() => summary.value?.unreadable ?? [])
  const columnMismatch  = computed(() => summary.value?.columnMismatch ?? [])
  const metaRows        = computed(() => summary.value?.metaRows ?? [])
  const codeCollisions  = computed(() => summary.value?.codeCollisions ?? [])
  const deletedSkipped  = computed(() => summary.value?.deletedSkipped ?? [])
  const truncatedNames  = computed(() => summary.value?.truncatedNames ?? [])
  const categoryCodeChanges = computed(() => cap(summary.value?.categoryCodeChanges))
  const axisNameChanges = computed(() => summary.value?.axisNameChanges ?? [])
  const reorderCleared  = computed(() => summary.value?.reorderPointsCleared ?? [])

  // エイリアス衝突が残っているうちは取り込ませない（どちらを優先するか明示させる）
  const aliasUnresolved = computed(() => conflicts.value.length > 0 && aliasPolicy.value === null)

  const canImport = computed(() =>
    !!plan.value && !importing.value && !aliasUnresolved.value
    && (!isReplace.value || (replaceConfirmed.value && !props.stocktakeOpen))
  )
  return {
    ...prev, needsMapping, canMapColumns, mapColumnsLabel, counts, updatedSample, removedSample, skippedSample, errorSample, failRows,
    failSample, conflicts, conflictSample, conflictKinds, unreadable, columnMismatch, metaRows, codeCollisions, deletedSkipped,
    truncatedNames, categoryCodeChanges, axisNameChanges, reorderCleared, aliasUnresolved, canImport,
  }
}
function _itemImportPreviewSetup(...args: Parameters<typeof _itemImportPreviewSetupA>) {
  return _itemImportPreviewSetupB(_itemImportPreviewSetupA(...args))
}
type ItemImportPreviewAx = ReturnType<typeof _itemImportPreviewSetup>

function requestClose(ax: ItemImportPreviewAx): void {
  if (ax.closed.value) return
  ax.closed.value = true
  ax.hooks.onClose()
}

function editPack(ax: ItemImportPreviewAx, name: string, key: 'caseSize' | 'count' | 'innerSize', v: unknown): void {
  ax.packEdit.value = { ...ax.packEdit.value, [name]: { ...(ax.packEdit.value[name] ?? {}), [key]: Number(v) || 0 } }
}

function togglePack(ax: ItemImportPreviewAx, name: string): void { ax.packOff.value = { ...ax.packOff.value, [name]: !ax.packOff.value[name] } }

function _applyPacks(ax: ItemImportPreviewAx): void {
  for (const h of ax.packHints.value) {
    if (ax.packOff.value[h.name] || !(h.caseSize > 1)) continue
    ax.setItemPack(h.name, { lotSize: h.caseSize, ...(h.inner && h.innerSize && h.innerSize > 0 ? { inner: { name: h.inner.name, size: h.innerSize } } : {}) })
  }
}

function onMapColumns(ax: ItemImportPreviewAx): void {
  if (ax.closed.value) return
  ax.closed.value = true
  ax.hooks.onMapColumns({ csvText: ax.props.csvText, filename: ax.props.filename })
}

async function onConfirm(ax: ItemImportPreviewAx): Promise<void> {
  const p = ax.plan.value
  if (!ax.canImport.value || !p) return
  // 全置換だけは最後にもう一段の同意を取る（S2 の確認をこの操作にだけ残した）。
  // 追加・更新は既存品目を消さないため確認を挟まない。
  if (ax.isReplace.value && !await confirmMasterImport(ax.itemCount.value)) return
  if (!ax.canImport.value) return   // 確かめている間に棚卸が始まった
  ax.importing.value   = true
  ax.importError.value = ''
  try {
    // 適用は同期で、品目が多いと数百ms止まる。止まっている間は旗を立てても描画されない
    // ので、多いときだけ先に描いてから始める（少ないときに待たせないため）。
    // プレビューで見せたものと同じ計画をそのまま適用する
    await runBusy('取り込み中…', () => {
      const res = ax.applyImportPlan(p)
      _applyPacks(ax)
      ax.hooks.onImported(res)
    }, { paintFirst: ax.itemCount.value >= HEAVY_ROWS })
  } catch (err: unknown) {
    ax.importError.value = str(isObj(err) ? err.message : err)
  } finally {
    ax.importing.value = false
  }
}

export function useItemImportPreview(...args: Parameters<typeof _itemImportPreviewSetup>) {
  const ax = _itemImportPreviewSetup(...args)
  const bind = <A extends unknown[], R>(f: (ax: ItemImportPreviewAx, ...a: A) => R) => (...a: A): R => f(ax, ...a)
  // 取込方法を選び直したら、確認チェックとエイリアスの解決もやり直す
  watch(ax.mode, () => { ax.replaceConfirmed.value = false; ax.aliasPolicy.value = null })
  return {
    requestClose: bind(requestClose), itemCount: ax.itemCount, packOff: ax.packOff, packHints: ax.packHints, editPack: bind(editPack),
    togglePack: bind(togglePack), packUnit: ax.packUnit, mode: ax.mode, aliasPolicy: ax.aliasPolicy, replaceConfirmed: ax.replaceConfirmed,
    importing: ax.importing, showDiff: ax.showDiff, showSkipped: ax.showSkipped, showErrors: ax.showErrors, keepMeta: ax.keepMeta,
    splitByCode: ax.splitByCode, restoreDeleted: ax.restoreDeleted, isMapped: ax.isMapped, isReplace: ax.isReplace, summary: ax.summary,
    error: ax.error, needsMapping: ax.needsMapping, canMapColumns: ax.canMapColumns, mapColumnsLabel: ax.mapColumnsLabel,
    onMapColumns: bind(onMapColumns), counts: ax.counts, updatedSample: ax.updatedSample, removedSample: ax.removedSample,
    skippedSample: ax.skippedSample, errorSample: ax.errorSample, failRows: ax.failRows, failSample: ax.failSample, conflicts: ax.conflicts,
    conflictSample: ax.conflictSample, conflictKinds: ax.conflictKinds, unreadable: ax.unreadable, columnMismatch: ax.columnMismatch,
    metaRows: ax.metaRows, codeCollisions: ax.codeCollisions, deletedSkipped: ax.deletedSkipped, truncatedNames: ax.truncatedNames,
    categoryCodeChanges: ax.categoryCodeChanges, axisNameChanges: ax.axisNameChanges, reorderCleared: ax.reorderCleared,
    aliasUnresolved: ax.aliasUnresolved, canImport: ax.canImport, onConfirm: bind(onConfirm),
  }
}
