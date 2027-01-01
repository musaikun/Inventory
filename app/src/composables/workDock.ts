// 業務の詳細の下の帯（WorkDock）のボタン。並び・名前・アイコンはどの業務でも同じにし、使えないものは平らな枠で残す（UX-001・User 2027-01-01）。
// ふだんは6つ。矢印か上スワイプで引き上げると「一覧とのつながり」と「ほかの操作」が出る
export interface DockTile {
  k: string, label: string, icon: string
  /** 右下に出す今の状態（「登録済み」「3項目」「12回」） */
  sub?: string
  /** 数（業務管理の件数） */
  n?: number
  /** つながっている（状態を緑で出す） */
  on?: boolean
  pressed?: boolean
  run?: () => unknown
}
export interface DockGroup { title: string, tiles: DockTile[] }

const MAIN = [['done', '済みにする', 'check'], ['later', '明日にする', 'arrow'], ['remind', 'リマインド', 'bell'], ['memo', 'メモ', 'note'], ['log', '記録', 'history'], ['edit', '編集', 'pencil']] as const
const LINKS = [['fav', 'お気に入り', 'star'], ['repeat', '繰り返し', 'repeat'], ['sheet', 'チェック表', 'list-checks']] as const
const OTHERS = [['set', '設定', 'sliders'], ['copy', 'コピー', 'copy'], ['end', '終わらせる', 'end']] as const
export type WorkKey = (typeof MAIN | typeof LINKS | typeof OTHERS)[number][0]
/** 使えるボタン。false・書かなかったもの・run の無いものは押せない */
export type WorkUses = Partial<Record<WorkKey, (Partial<Omit<DockTile, 'k'>>) | false>>

export function workDock(uses: WorkUses): { tiles: DockTile[], groups: DockGroup[] } {
  const make = (rows: readonly (readonly [WorkKey, string, string])[]): DockTile[] => rows.map(([k, label, icon]) => ({ k, label, icon, ...(uses[k] || {}) }))
  return { tiles: make(MAIN), groups: [{ title: '一覧とのつながり', tiles: make(LINKS) }, { title: 'ほかの操作', tiles: make(OTHERS) }] }
}

/** 詳細・一覧から開く先（WorkStack が重ねる） */
export type WorkOpen =
  | { type: 'task', id: string }
  | { type: 'routine', id: string, date?: string, slot?: string }
  | { type: 'template', id: string }
  | { type: 'hub', tab: string }
  | { type: 'records' | 'days', id: string }
