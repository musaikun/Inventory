// 棚卸の最中（中断中を含む）に止めるもの。入出庫・過去の納品の取り込み・品目の全入れ替え（User 2027-01-01）。
// 数えている途中で在庫の見込みと品目の一覧を動かさない。品目の追加・更新と過去の棚卸の取り込みは止めない。
// 棚卸が無いと確かめられるまでは外さない（読めなかったときに開けてしまわない・User 2027-01-01）
import { computed, ref, watch } from 'vue'
import { shopCode } from './storeShopCode.js'

/** 完了していない棚卸があるか。ホームが棚卸の一覧を読めたときだけ書く（useSessionLauncher）。店が替わったら確かめ直す */
export const stocktakeState = ref<'unknown' | 'open' | 'none'>('unknown')
watch(shopCode, () => { stocktakeState.value = 'unknown' }, { flush: 'sync' })

export const stocktakeLocked = computed(() => stocktakeState.value !== 'none')
/** 止めているものに添える文 */
export const stocktakeLockText = computed(() => (stocktakeState.value === 'unknown'
  ? '棚卸の状態を確認できません。通信がつながり、確認できると使えます。'
  : '棚卸の最中は使えません。棚卸が終わると使えます。'))
