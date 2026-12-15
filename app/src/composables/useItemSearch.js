/**
 * 品目を探す（声・文字）。App.vue から移した（TS-001 段階A）。
 * 言った・打った文字から品目を探し、1つに決まれば数量の確認（openConfirm）、候補があれば候補の選択（candidateState）、
 * 無ければその場で登録（openItemForm）へ進む。声の入力（タップ・トゥ・トーク）と文字の検索欄の出入りも持つ。
 * 状態の持ち主は App（検索欄の文字・候補・品目の登録の画面）。ここは受け取って動かすだけ。
 */
import { ref, watch } from 'vue'
import { useVoice, parseText } from './useVoice.js'
import { findCandidates as matcherFind } from '../utils/itemMatcher.js'
import { track } from '../utils/analytics.js'
import { canAddItem, FREE_ITEM_LIMIT } from '../utils/planLimits.js'

// ── Dictionary matching（実体は utils/itemMatcher.js・テスト付き）──────────────
function _findCandidates(name, config, dictionary, masterDict) {
  return matcherFind(name, {
    dictionary: dictionary.value,
    order:      config.order,
    categories: config.categories,
    masterDict,
  })
}

// 商品コードの完全一致（無ければ null）
function _itemByCode(codes, raw) {
  const rawTrimmed = raw.trim()
  if (!rawTrimmed || !codes) return null
  for (const [item, code] of Object.entries(codes)) {
    if (code && code.trim() === rawTrimmed) return item
  }
  return null
}

const _key = x => String(x ?? '').replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0)).replace(/\s+/g, '').toLowerCase()

export function useItemSearch({
  config, dictionary, masterDict, candidateState, searchText, searchStatus, searchInputRef,
  syncActive, syncIsHost, pendingGuestRequest, openConfirm, openUpgrade, showToast, openItemForm,
}) {
  // ── 検索共通処理（音声・テキスト兼用）────────────────────────────────────────
  function runSearch(raw, { typed = false } = {}) {
    const { name, qty, unit } = parseText(raw, { typed })

    // 商品コード完全一致: parseText は数字を qty に抜き取るため
    // "A001" → name="A" のように壊れる。raw をそのまま照合する
    const byCode = _itemByCode(config.codes, raw)
    if (byCode) { openConfirm(byCode, null, config.units?.[byCode] || '', 'search'); return }

    // 文字全体がそのまま既存の品目名なら、数量に分けずにその品目（例: 品目「コーラ500ml」を声で言った）
    const whole = config.order.find(it => _key(it) === _key(raw))
    if (whole && whole !== name) { openConfirm(whole, null, config.units?.[whole] || '', 'search'); return }

    const matched = name ? _findCandidates(name, config, dictionary, masterDict) : []
    // 候補ゼロ = 新規とみなし、その場で登録 → 数量モーダル（歩きながら積み上げ登録）
    if (name && matched.length === 0) {
      _walkRegister(name, qty, unit)
      return
    }
    candidateState.value = { searchTerm: name ?? raw, matched, qty, unit }
  }

  // 積み上げ登録: 新しい品目名を登録し、そのまま数量・単位モーダルへ。
  // 既存ならそのまま数量モーダル。ゲストはホスト承認、Free 上限も考慮。
  function _walkRegister(name, qty = null, unit = '') {
    const n = (name ?? '').trim()
    if (!n) return

    if (config.order.includes(n)) {
      openConfirm(n, qty, unit || config.units?.[n] || '', 'search')
      return
    }
    if (!canAddItem(config.order.length)) {
      openUpgrade(`無料プランの上限（${FREE_ITEM_LIMIT}品目）に達しました。上限の緩和は将来提供予定です。`)
      return
    }
    // ゲスト: 品目追加はホスト承認が必要（申請は1件ずつ）
    if (syncActive.value && !syncIsHost.value && pendingGuestRequest.value) {
      showToast('前の申請がまとめ役の承認待ちです。しばらくお待ちください。', 3000, 'warning')
      return
    }
    // 品目を足す画面は1つ（ItemFormModal）に統一した（User決定 2026-10-02）。
    // まず登録画面（名前だけ必須・他は「詳しく」に畳む）、登録したらすぐ数量の画面を開く。
    // 声・検索で言った数量と単位は引き継ぐ（2回打たせない）。ゲストは登録画面の送信がホストへの申請になる。
    openItemForm({ name: n, qty, unit: unit || '', request: syncActive.value && !syncIsHost.value })
  }

  // ── Voice（連続入力がデフォルト動作）─────────────────────────────────────────
  const continuousMode = ref(false)

  function onVoiceResult(raw) {
    searchText.value   = raw
    searchStatus.value = ''
    track('voice_used')
    runSearch(raw)
  }

  const { isListening, liveText, start: startVoice, stop: stopVoice } = useVoice(onVoiceResult)

  watch(liveText, v => {
    if (isListening.value) {
      searchText.value   = v
      searchStatus.value = 'active'
    }
  })

  /** ボタンタップの挙動（タップ・トゥ・トーク＝一言だけの短時間バースト）:
   *  - 認識中  → 即停止
   *  - 停止中  → 1回だけ認識開始（約2秒で自動終了。常時オンにはしない）
   */
  function onVoiceButtonTap() {
    if (isListening.value) stopVoice()
    else startVoice()
  }

  /** バナーの停止ボタン用（どの状態でも即停止） */
  function onForceStop() {
    continuousMode.value = false
    stopVoice()
  }

  /** 確定 or キャンセル後に自動で次の音声認識を開始 */
  function _restartIfContinuous() {
    if (!continuousMode.value) return
    setTimeout(() => {
      if (continuousMode.value && !isListening.value) startVoice()
    }, 400)
  }

  // ── テキスト検索 ───────────────────────────────────────────────────────────────
  function onSearchFocus() {
    searchStatus.value = ''
    // 「話してください…」が残っている場合はフォーカス時に消す
    if (searchText.value === '話してください…') searchText.value = ''
    // テキスト入力に切り替えたら音声を止める（continuousMode は維持し次の確定後に再開）
    if (isListening.value) stopVoice()
  }

  function onTextSearch() {
    // 検索キーを押したらスマホのキーボードを畳む（見つからなければ登録の画面が出る・User 2026-12-06）
    searchInputRef.value?.blur?.()
    const raw = searchText.value.trim()
    if (!raw) return
    searchStatus.value = ''
    runSearch(raw, { typed: true })
  }

  return {
    _walkRegister, continuousMode, isListening, stopVoice, onVoiceButtonTap, onForceStop, _restartIfContinuous, onSearchFocus, onTextSearch,
  }
}
