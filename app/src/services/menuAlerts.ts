// メニューの「！」と、その中身（お知らせの「アプリから」に出す概要）。1か所で決めて、両方が同じものを見る（User 2027-01-01）
export type AlertTile = 'stock' | 'order' | 'sort' | 'staff'
export interface MenuAlert {
  id: string
  tile: AlertTile
  title: string
  /** 押した先 */
  sub: string
  /** 同じことを知らせる、自動のやること（services/autoTasks）の種類 */
  auto?: 'stock' | 'order' | 'route' | 'unrouted' | 'hide'
}
export interface MenuState {
  /** 棚卸の有無をまだ確かめられていない */
  unknown: boolean
  stock: { id: string, live: boolean } | null
  order: { id: string, live: boolean } | null
  today: string
  /** 今日が発注日なら、いちばん早い締切 */
  deadline: string
  /** 数える順番（導線）が決まっていない・入っていない品目・非表示の候補。できる権限が無ければ false・0 */
  noRoute: boolean
  missing: number
  hide: number
  join: number
}

export function menuAlerts(s: MenuState): MenuAlert[] {
  const out: MenuAlert[] = []
  if (s.stock) out.push({ id: `stock:${s.stock.id}`, tile: 'stock', title: s.stock.live ? '棚卸を数えています' : '棚卸が中断中です', sub: '続きを開く', auto: 'stock' })
  else if (s.unknown) out.push({ id: 'stock:unknown', tile: 'stock', title: '棚卸の状態を確認できません', sub: 'もう一度確かめる' })
  if (s.order) out.push({ id: `order:${s.order.id}`, tile: 'order', title: s.order.live ? '発注を進めています' : '発注が中断中です', sub: '続きを開く', auto: 'order' })
  else if (s.deadline) out.push({ id: `deadline:${s.today}`, tile: 'order', title: `今日は発注日です（${s.deadline}締切）`, sub: '発注を始める' })
  if (s.noRoute) out.push({ id: 'route', tile: 'sort', title: '棚卸で数える順番が決まっていません', sub: '品目整理を開く', auto: 'route' })
  if (s.missing) out.push({ id: 'unrouted', tile: 'sort', title: `導線に入っていない品目 ${s.missing}件`, sub: '導線に入れる', auto: 'unrouted' })
  if (s.hide) out.push({ id: 'hide', tile: 'sort', title: `非表示の候補 ${s.hide}件`, sub: '隠すか残すかを決める', auto: 'hide' })
  if (s.join) out.push({ id: 'join', tile: 'staff', title: `スタッフの参加の申請 ${s.join}件`, sub: 'スタッフを開く' })
  return out
}
