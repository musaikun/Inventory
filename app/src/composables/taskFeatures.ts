import {ref} from 'vue'
// 旧Workerが未対応の繰り返しを落とすため、認証済みの取得結果を確認してから入口を出す。
export const extendedTasks=ref(false)
// 時刻の意味（までに・から）と完了の通知（0063）
export const taskOptions=ref(false)
// 定期の持ち越しと、1日だけの変更（0064）
export const routineOptions=ref(false)
// 定期の終了日・回ごとのスキップ（0067）
export const routineEnd=ref(false)
// 先の日からの変更・店の休業日（0068）
export const routinePlan=ref(false)
// 定期・自分のみ・全員完了の添付（0069 の Worker から）。全員完了の一覧の repeats で分かる
export const ownFiles=ref(false)
// 業務のリマインド（0070）
export const reminderOk=ref(false)
// 作業の開始の取り消し（0.344.0 の Worker から）
export const taskStop=ref(false)
// 音声の添付（0.347.0 の Worker から）
export const audioFiles=ref(false)
// 自分のみ・全員完了の期間（0071）
export const workPeriods=ref(false)
// 自分のみの時刻・メモ・サブタスク（0072）
export const ownDetails=ref(false)
// 自分のみの終わりの時刻とリマインド（0073）
export const ownMore=ref(false)
// 複数人の時刻・メモ・サブタスク（0073）
export const groupDetails=ref(false)
