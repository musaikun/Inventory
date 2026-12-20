// 数量シートの単位の選び方（最近の単位が先頭の一覧・その他の手入力）と、単位から見た数の注意。
// 画面は components/ConfirmModal.vue
import { ref, computed, nextTick, type Ref } from 'vue'
import { noteUnit, orderUnits } from '../utils/recentUnits.js'

export const CUSTOM = '__custom__'

export function useUnitPick(initialUnit: string, qty: Ref<string>) {
  // 単位ドロップダウンの選択肢（p・ヶ を追加）
  // 並びは「最近選んだ単位 → 残り」。開いている間は並びを動かさない（選んだ瞬間に順番が変わると押し間違える）
  const UNIT_OPTIONS: string[] = orderUnits(['袋', '本', '個', 'パック', '缶', 'ケース', '枚', '玉', 'kg', 'L', 'p', 'ヶ'])

  const unit = ref(initialUnit ?? '')

  // ── 単位ドロップダウン ───────────────────────────────────────────────────────
  const unitCustom    = ref(!!initialUnit && !UNIT_OPTIONS.includes(initialUnit))
  const unitCustomRef = ref<HTMLInputElement | null>(null)
  const unitSelectValue = computed(() => unitCustom.value ? CUSTOM : unit.value)
  function onUnitChange(v: string) {
    if (v === CUSTOM) {
      unitCustom.value = true; unit.value = ''
      nextTick(() => unitCustomRef.value?.focus())   // その他選択で即キーボードを開く
    } else {
      unitCustom.value = false; unit.value = v
      noteUnit(v)
    }
  }

  // ── 単位警告 ─────────────────────────────────────────────────────────────────
  const unitWarning = computed(() => {
    const u = unit.value.trim().toLowerCase()
    const q = parseFloat(qty.value)
    if (isNaN(q) || q <= 0) return null
    if (u === 'ml' && q < 10)  return `${q}ml は少なすぎませんか？`
    if (u === 'g'  && q < 10)  return `${q}g は少なすぎませんか？`
    if (u === 'l'  && q > 50)  return `${q}L は多すぎませんか？`
    if (u === 'kg' && q > 300) return `${q}kg は多すぎませんか？`
    return null
  })

  return { UNIT_OPTIONS, unit, unitCustom, unitCustomRef, unitSelectValue, onUnitChange, unitWarning }
}
