/** 小さな線のアイコンの色。設定の行（LineIcon の名前）とメニュー（ボタンの鍵）で同じ物は同じ色にする */
const TONES = {
  mustard: ['bell', 'sun', 'star', 'idea', 'ai', 'sort', 'report', 'chart'],
  persimmon: ['order', 'calendar', 'target', 'chat', 'palette', 'staff', 'users'],
  crimson: ['lock', 'hub', 'export', 'file', 'volume', 'note'],
  grass: ['leaf', 'stock', 'sheets', 'pencil', 'user'],
  brown: ['store', 'inventory', 'import', 'history', 'brush', 'phone', 'info'],
} as const
const BY = new Map<string, string>(Object.entries(TONES).flatMap(([tone, names]) => names.map((n): [string, string] => [n, `var(--tone-${tone})`])))
export function toneOf(name: string): string | undefined { return BY.get(name) }
