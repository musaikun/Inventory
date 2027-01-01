/**
 * 品目を探す（声・文字）。App.vue から移した（TS-001 段階A）。
 * 言った・打った文字から品目を探し、1つに決まれば数量の確認（openConfirm）、候補があれば候補の選択（candidateState）、
 * 無ければその場で登録（openItemForm）へ進む。声の入力（タップ・トゥ・トーク）と文字の検索欄の出入りも持つ。
 * 状態の持ち主は App（検索欄の文字・候補・品目の登録の画面）。ここは受け取って動かすだけ。
 */
import { ref, watch, type Ref } from 'vue'
import type { useConfig } from './useConfig.js'
import type { CandidateState, ItemFormState, GuestItemRequest } from './sessionScreenState.js'
import { isRecord } from './configShape.js'
import { useVoice, parseText } from './useVoice.js'
import { findCandidates as matcherFind } from '../utils/itemMatcher.js'
import { track } from '../utils/analytics.js'
import { canAddItem, FREE_ITEM_LIMIT } from '../utils/planLimits.js'

// ── Dictionary matching（実体は utils/itemMatcher.js・テスト付き）──────────────
type Config = ReturnType<typeof useConfig>['config']

function _findCandidates(name: string, config: Config, dictionary: Readonly<Ref<unknown>>, masterDict: unknown): string[] {
  return matcherFind(name, {
    dictionary: dictionary.value,
    order:      config.order,
    categories: config.categories,
    masterDict,
  })
}

// 商品コードの完全一致（無ければ null）
function _itemByCode(codes: unknown, raw: string): string | null {
  const rawTrimmed = raw.trim()
  if (!rawTrimmed || !isRecord(codes)) return null
  for (const [item, code] of Object.entries(codes)) {
    if (typeof code === 'string' && code.trim() === rawTrimmed) return item
  }
  return null
}

const _key = (x: unknown): string => String(x ?? '').replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0)).replace(/\s+/g, '').toLowerCase()

/** 状態と、使う他の composable */
function _itemSearchSetup({
  config, dictionary, masterDict, candidateState, searchText, searchStatus, searchInputRef,
  syncActive, syncIsHost, pendingGuestRequest, openConfirm, openUpgrade, showToast, openItemForm,
}: {
  config: Config,
  dictionary: Readonly<Ref<unknown>>,
  masterDict: unknown,
  candidateState: Ref<CandidateState | null>,
  searchText: Ref<string>,
  searchStatus: Ref<string>,
  searchInputRef: Ref<unknown>,
  syncActive: Readonly<Ref<boolean>>,
  syncIsHost: Readonly<Ref<boolean>>,
  pendingGuestRequest: Ref<GuestItemRequest | null>,
  openConfirm: (ingredient: string, qty: unknown, unit: unknown, source: string) => void,
  openUpgrade: (reason: string) => void,
  showToast: (msg: string, duration?: number, type?: string) => void,
  openItemForm: (form: ItemFormState) => void,
}) {
  // ── Voice（連続入力がデフォルト動作）─────────────────────────────────────────
  const continuousMode = ref(false)
  return {
    config, dictionary, masterDict, candidateState, searchText, searchStatus, searchInputRef, syncActive, syncIsHost, pendingGuestRequest,
    openConfirm, openUpgrade, showToast, openItemForm, continuousMode,
  }
}
type ItemSearchBaseAx = ReturnType<typeof _itemSearchSetup>

/** 中の関数を使って作る状態（状態が揃ってから作る） */
function _itemSearchLate(ax: ItemSearchBaseAx) {
  const { isListening, liveText, start: startVoice, stop: stopVoice } = useVoice(((...a) => onVoiceResult(ax, ...a)))
  return { isListening, liveText, startVoice, stopVoice }
}
type ItemSearchAx = ItemSearchBaseAx & ReturnType<typeof _itemSearchLate>

// ── 検索共通処理（音声・テキスト兼用）────────────────────────────────────────
function runSearch(ax: ItemSearchBaseAx, raw: string, { typed = false }: { typed?: boolean } = {}): void {
  const { name, qty, unit } = parseText(raw, { typed })

  // 商品コード完全一致: parseText は数字を qty に抜き取るため
  // "A001" → name="A" のように壊れる。raw をそのまま照合する
  const byCode = _itemByCode(ax.config.codes, raw)
  if (byCode) { ax.openConfirm(byCode, null, ax.config.units?.[byCode] || '', 'search'); return }

  // 文字全体がそのまま既存の品目名なら、数量に分けずにその品目（例: 品目「コーラ500ml」を声で言った）
  const whole = ax.config.order.find(it => _key(it) === _key(raw))
  if (whole && whole !== name) { ax.openConfirm(whole, null, ax.config.units?.[whole] || '', 'search'); return }

  const matched = name ? _findCandidates(name, ax.config, ax.dictionary, ax.masterDict) : []
  // 候補ゼロ = 新規とみなし、その場で登録 → 数量モーダル（歩きながら積み上げ登録）
  if (name && matched.length === 0) {
    _walkRegister(ax, name, qty, unit)
    return
  }
  ax.candidateState.value = { searchTerm: name ?? raw, matched, qty, unit }
}

// 積み上げ登録: 新しい品目名を登録し、そのまま数量・単位モーダルへ。
// 既存ならそのまま数量モーダル。ゲストはホスト承認、Free 上限も考慮。
function _walkRegister(ax: ItemSearchBaseAx, name: string | null | undefined, qty: number | null = null, unit = ''): void {
  const n = (name ?? '').trim()
  if (!n) return

  if (ax.config.order.includes(n)) {
    ax.openConfirm(n, qty, unit || ax.config.units?.[n] || '', 'search')
    return
  }
  if (!canAddItem(ax.config.order.length)) {
    ax.openUpgrade(`無料プランの上限（${FREE_ITEM_LIMIT}品目）に達しました。上限の緩和は将来提供予定です。`)
    return
  }
  // ゲスト: 品目追加はホスト承認が必要（申請は1件ずつ）
  if (ax.syncActive.value && !ax.syncIsHost.value && ax.pendingGuestRequest.value) {
    ax.showToast('前の申請がまとめ役の承認待ちです。しばらくお待ちください。', 3000, 'warning')
    return
  }
  // 品目を足す画面は1つ（ItemFormModal）に統一した（User決定 2026-10-02）。
  // まず登録画面（名前だけ必須・他は「詳しく」に畳む）、登録したらすぐ数量の画面を開く。
  // 声・検索で言った数量と単位は引き継ぐ（2回打たせない）。ゲストは登録画面の送信がホストへの申請になる。
  ax.openItemForm({ name: n, qty, unit: unit || '', request: ax.syncActive.value && !ax.syncIsHost.value })
}

function onVoiceResult(ax: ItemSearchBaseAx, raw: string): void {
  ax.searchText.value   = raw
  ax.searchStatus.value = ''
  track('voice_used')
  runSearch(ax, raw)
}

/** ボタンタップの挙動（タップ・トゥ・トーク＝一言だけの短時間バースト）:
 *  - 認識中  → 即停止
 *  - 停止中  → 1回だけ認識開始（約2秒で自動終了。常時オンにはしない）
 */
function onVoiceButtonTap(ax: ItemSearchAx): void {
  if (ax.isListening.value) ax.stopVoice()
  else ax.startVoice()
}

/** バナーの停止ボタン用（どの状態でも即停止） */
function onForceStop(ax: ItemSearchAx): void {
  ax.continuousMode.value = false
  ax.stopVoice()
}

/** 確定 or キャンセル後に自動で次の音声認識を開始 */
function _restartIfContinuous(ax: ItemSearchAx): void {
  if (!ax.continuousMode.value) return
  setTimeout(() => {
    if (ax.continuousMode.value && !ax.isListening.value) ax.startVoice()
  }, 400)
}

// ── テキスト検索 ───────────────────────────────────────────────────────────────
function onSearchFocus(ax: ItemSearchAx): void {
  ax.searchStatus.value = ''
  // 「話してください…」が残っている場合はフォーカス時に消す
  if (ax.searchText.value === '話してください…') ax.searchText.value = ''
  // テキスト入力に切り替えたら音声を止める（continuousMode は維持し次の確定後に再開）
  if (ax.isListening.value) ax.stopVoice()
}

function onTextSearch(ax: ItemSearchBaseAx): void {
  // 検索キーを押したらスマホのキーボードを畳む（見つからなければ登録の画面が出る・User 2026-12-06）
  const el = ax.searchInputRef.value
  const blur = isRecord(el) ? el['blur'] : undefined
  if (typeof blur === 'function') blur.call(el)
  const raw = ax.searchText.value.trim()
  if (!raw) return
  ax.searchStatus.value = ''
  runSearch(ax, raw, { typed: true })
}

export function useItemSearch(...args: Parameters<typeof _itemSearchSetup>) {
  const base = _itemSearchSetup(...args)
  const ax = { ...base, ..._itemSearchLate(base) }
  const bind = <A extends unknown[], R>(f: (ax: ItemSearchAx, ...a: A) => R) => (...a: A): R => f(ax, ...a)
  watch(ax.liveText, v => {
    if (ax.isListening.value) {
      ax.searchText.value   = v
      ax.searchStatus.value = 'active'
    }
  })
  return {
    _walkRegister: bind(_walkRegister), continuousMode: ax.continuousMode, isListening: ax.isListening, stopVoice: ax.stopVoice,
    onVoiceButtonTap: bind(onVoiceButtonTap), onForceStop: bind(onForceStop), _restartIfContinuous: bind(_restartIfContinuous),
    onSearchFocus: bind(onSearchFocus), onTextSearch: bind(onTextSearch),
  }
}
