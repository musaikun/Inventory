// 設定シートの項目の出し分けと題（components/SettingsModal・SettingsGeneral が同じく読む）

// 設定タブから1項目ずつ開く（User決定 2026-10-16）。'general' は以前の「各種設定」（全部）
const GENERAL: readonly string[] = ['device', 'push', 'weather', 'hints', 'cache', 'info', 'analytics', 'legal', 'account']

/** いま開いている section（current）で、項目 s を出すか */
export function showsSection(current: string, s: string): boolean {
  return current === 'all' ||
    current === s ||
    (current === 'general' && GENERAL.includes(s))
}

const TITLES: Readonly<Record<string, string>> = {
  import: '品目のインポート', device: '端末名', push: '通知', general: '各種設定',
  weather: 'カレンダーの天気', hints: '操作の説明', cache: '表示の不具合をリセット', info: 'アプリ情報',
  analytics: '匿名の利用状況の共有', legal: '規約・プライバシー・サポート', account: 'アカウントの削除',
}

export function settingsTitle(section: string): string {
  return TITLES[section] || '品目の設定'
}
