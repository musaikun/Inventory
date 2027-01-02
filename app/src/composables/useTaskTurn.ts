// 登録の画面で、選んだ中身から保存のしかた（種類）を切り替える（UX-001・User 2027-01-02「種類と状態が混ざっている」）。
// - 日付の「繰り返し」を決めると繰り返し ／ 担当で2人以上を選ぶと複数人 ／「ほかの人に見せない」で自分のみ。やめればタスクに戻る
// - 使えなくなる欄の中身は消さない（戻せばそのまま出る）
import { setKind, type Kind, type TaskForm } from './taskFormState'

interface Deps { f: TaskForm, today: string, setRepeat: (r: string) => void
  /** 自分の担当の値（'p:<id>'。分からなければ ''） */
  mine: () => string }

export function useTaskTurn({ f, today, setRepeat, mine }: Deps) {
  const _one = (k: Kind): boolean => k === 'own' || k === 'group'
  const _base = (): Kind => (f.repeat.value === 'none' ? 'task' : 'repeat')
  function _turn(kind: Kind): void {
    if (f.kind.value === kind) return
    const was = f.kind.value, repeat = f.repeat.value, times = f.times.value
    setKind(f, kind, today)
    f.repeat.value = repeat
    if (kind === 'task') { f.time.value ||= times[0] ?? ''; f.times.value = [] }
    // 自分のみ・複数人の時刻は1つ。変えていなければ、戻したときに元の時刻をそのまま出す
    if (_one(kind) && was === 'repeat') f.time.value = times[0] ?? ''
    if (kind === 'repeat' && _one(was) && f.time.value !== (times[0] ?? '')) f.times.value = f.time.value ? [f.time.value] : []
  }
  /** 繰り返しを決める・やめる */
  function pickRule(r: string): void {
    if (f.kind.value === 'own' || f.kind.value === 'group') { setRepeat(r); return }
    f.repeat.value = r
    _turn(_base())
    setRepeat(r)
  }
  /** 担当を1つに決める（誰でも・自分・1人・未定・''＝選んでいる途中） */
  function pickWho(v: string): void {
    f.ids.value = []
    _turn(_base())
    f.who.value = v
  }
  /** 人の一覧で押した分。2人以上なら複数人 */
  function pickPeople(ids: string[]): void {
    if (ids.length < 2) { pickWho(ids[0] ? `p:${ids[0]}` : ''); return }
    _turn('group')
    f.ids.value = ids
  }
  /** 自分だけに見える業務にする・やめる */
  function pickOwn(on: boolean): void {
    _turn(on ? 'own' : _base())
    f.who.value = mine()
  }
  return { pickRule, pickWho, pickPeople, pickOwn }
}
