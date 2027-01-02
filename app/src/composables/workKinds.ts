// 登録するものの種類（名前・絵・ひとこと）。種類は「何を」だけ。いつ・だれ・状態は、登録の画面の欄で決める（UX-001・User 2027-01-02）
import type { Kind } from './taskFormState'

export interface KindInfo { k: Kind, label: string, icon: string, hint: string }
const INFO: readonly KindInfo[] = [
  { k: 'task', label: 'タスク', icon: 'sun', hint: '1回でも、繰り返しでも' },
  { k: 'event', label: '予定', icon: 'calendar', hint: '点検・来客など' },
  // ここから下は登録では選ばない。編集と、中身から決まったあとの名前
  { k: 'repeat', label: '繰り返し', icon: 'repeat', hint: '' },
  { k: 'progress', label: '進行中', icon: 'hourglass', hint: '' },
  { k: 'group', label: '複数人', icon: 'users', hint: '' },
  { k: 'own', label: '自分のみ', icon: 'lock', hint: 'ほかの人には見えない' },
]
export const kindInfo = (k: Kind): KindInfo => INFO.find(x => x.k === k) ?? { k, label: '業務', icon: 'sun', hint: '' }
/** 登録するときに選ぶ種類 */
export const ENTRIES: readonly KindInfo[] = INFO.slice(0, 2)
