// 店のデータを最後に取りに行った結果。だれが読んでも（ホーム・店の知らせ）同じところに残す
import { reactive } from 'vue'

export const pullFailed = reactive({ tasks: false, checklists: false })
/** 結果を残して、そのまま返す */
export function notePull(kind: keyof typeof pullFailed, ok: boolean): boolean {
  pullFailed[kind] = !ok
  return ok
}
