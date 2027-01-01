// 棚卸の最中（中断中を含む）に止めるもの。入出庫・過去の納品の取り込み・品目の全入れ替え（User 2027-01-01）。
// 数えている途中で在庫の見込みと品目の一覧を動かさない。品目の追加・更新と過去の棚卸の取り込みは止めない
import { ref } from 'vue'

/** 完了していない棚卸があるか。ホームが棚卸の一覧を読むたびに書く（useSessionLauncher） */
export const stocktakeOpen = ref(false)

/** 止めているものに添える文 */
export const STOCKTAKE_LOCK_TEXT = '棚卸の最中は使えません。棚卸が終わると使えます。'
