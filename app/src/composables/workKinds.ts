// 登録するものの種類（名前・絵・ひとこと）。先に選び、その種類に要る欄だけを出す（UX-001・User 2027-01-01）
import type { Kind } from './taskFormState'
import type { RegistrationTargets } from './registrationTargets.js'

/** someday は種類ではなく入口: 日付が未定のタスクとして開く */
export type Entry = Kind | 'someday'
export interface KindInfo { k: Entry, label: string, icon: string, hint: string }
const LIST: readonly KindInfo[] = [
  { k: 'task', label: 'タスク', icon: 'sun', hint: '1回で終わること' },
  { k: 'repeat', label: '繰り返し', icon: 'repeat', hint: '毎日・毎週・毎月' },
  { k: 'progress', label: '進行中', icon: 'hourglass', hint: '何日もかかること' },
  { k: 'event', label: '予定', icon: 'calendar', hint: '点検・来客など' },
  { k: 'someday', label: 'いつか', icon: 'inbox', hint: '日を決めずに残す' },
  { k: 'group', label: '複数人', icon: 'users', hint: '全員が済むと完了' },
  { k: 'own', label: '自分のみ', icon: 'lock', hint: 'ほかの人には見えない' },
]
export const kindInfo = (k: Kind): KindInfo => LIST.find(x => x.k === k) ?? { k, label: '業務', icon: 'sun', hint: '' }
/** 今ここで登録できる種類（自分のみ・複数人は、その一覧を読み終えた画面だけ。複数人は2人以上の店だけ） */
export const entriesFor = (to: RegistrationTargets, people: number): KindInfo[] =>
  LIST.filter(x => (x.k === 'own' ? !!to.personal : x.k === 'group' ? !!to.group && people > 1 : true))
