// ホームのメニューの1枚（HomeTop が組み、HomeMenuGrid が描く）
export interface HomeBadge { text: string, kind: string }

export interface HomeTile {
  key: string
  label: string
  /** 線のアイコンの path */
  d: readonly string[]
  badge?: HomeBadge | null
  /** 品目整理の印（導線・非表示の候補を別々に） */
  badges?: readonly HomeBadge[]
  /** 始まっている棚卸・発注（押すと続ける） */
  run?: boolean
  /** だれかがルームにいる（外の輪が回る） */
  live?: boolean
  /** 棚卸の最中は在庫を直せない（鍵） */
  lock?: boolean
  ord?: boolean
  hot?: boolean
  /** 準備中（押せない） */
  soon?: boolean
}
