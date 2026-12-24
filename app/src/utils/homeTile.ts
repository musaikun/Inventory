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

// メニューの分け方と並び（User決定 2026-12-24）。「AI とつなぐ」は目立たせるので、見出しを付けず先頭に1枚だけ置く（2026-12-15）
const SECTIONS: readonly { key: string, label: string, tiles: readonly string[] }[] = [
  { key: 'top', label: '', tiles: ['ai'] },
  { key: 'stock', label: '在庫', tiles: ['inventory', 'stock', 'order', 'sort', 'export', 'import'] },
  { key: 'work', label: '業務', tiles: ['hub', 'sheets', 'staff'] },
  { key: 'records', label: '記録・設定', tiles: ['report', 'history', 'settings'] },
  { key: 'soon', label: '準備中', tiles: ['linebot', 'haccp'] },
]
/** 出せるものだけを見出しごとに分ける。1枚も無い見出しは出さない。分け方に無いものは「記録・設定」の終わりに */
export function menuSections(tiles: readonly HomeTile[]): { key: string, label: string, tiles: HomeTile[] }[] {
  const known = new Set(SECTIONS.flatMap(s => s.tiles))
  return SECTIONS.map(s => ({
    key: s.key, label: s.label,
    tiles: [...s.tiles.flatMap(k => tiles.filter(t => t.key === k)), ...(s.key === 'records' ? tiles.filter(t => !known.has(t.key)) : [])],
  })).filter(s => s.tiles.length)
}
