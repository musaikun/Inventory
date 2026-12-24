import {ref} from 'vue'
// 旧Workerが未対応の繰り返しを落とすため、認証済みの取得結果を確認してから入口を出す。
export const extendedTasks=ref(false)
// 時刻の意味（までに・から）と完了の通知（0063）
export const taskOptions=ref(false)
