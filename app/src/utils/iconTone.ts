/** 小さな線のアイコンの色。設定の行（LineIcon の名前）とメニュー（ボタンの鍵）で同じ物は同じ色にする */
const TONES = {
  mustard: ['bell', 'sun', 'star', 'idea', 'ai', 'sort', 'report', 'chart', 'inbox'],
  persimmon: ['order', 'calendar', 'target', 'chat', 'palette', 'staff', 'users', 'timer'],
  crimson: ['lock', 'hub', 'export', 'file', 'volume', 'note', 'hourglass'],
  grass: ['leaf', 'stock', 'sheets', 'pencil', 'user', 'repeat'],
  brown: ['store', 'inventory', 'import', 'history', 'brush', 'phone', 'info', 'date'],
} as const
const BY = new Map<string, string>(Object.entries(TONES).flatMap(([tone, names]) => names.map((n): [string, string] => [n, `var(--tone-${tone})`])))
export function toneOf(name: string): string | undefined { return BY.get(name) }
