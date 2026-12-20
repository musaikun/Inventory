// レポートのトップに並べる項目カード。
// 使えないものも隠さず、理由を添えて灰色で出す（何を揃えれば見られるか分かるように）。
import { yen } from './reportFormat'
import type { TrendBar, GenreRow, AbcResult } from '../composables/useReportData'
import type { DiffRows } from '../composables/useDiffAlert'

export interface ReportCard {
  key: string
  icon: string
  title: string
  ok: boolean
  warn?: boolean
  value: string
  sub: string
}

export interface ReportCardInput {
  trend: readonly TrendBar[]
  genres: readonly GenreRow[]
  diff: DiffRows
  hasPrev: boolean
  abc: AbcResult | null
  orphanCount: number
  anomalyCount: number
}

export function reportCards({ trend, genres, diff: d, hasPrev, abc, orphanCount, anomalyCount }: ReportCardInput): ReportCard[] {
  const top = genres[0]
  const last = trend[trend.length - 1]
  const first = trend[0]
  const hasTrend = trend.length >= 2 && !!first && !!last
  return [
    {
      key: 'trend', icon: 'trend-up', title: '在庫金額の推移',
      ok: hasTrend,
      value: hasTrend ? `${trend.length}か月` : '',
      sub: hasTrend && first && last
        ? `${first.label} ${yen(first.value)} → ${last.label} ${yen(last.value)}`
        : '金額のある月末在庫が2か月分必要です',
    },
    {
      key: 'genre', icon: 'folders', title: '分類別在庫金額',
      ok: genres.length > 0,
      value: top ? `${top.genre} ${top.pctOfTotal}%` : '',
      sub: top ? `${genres.length}分類・最多は${top.genre}` : '単価が未設定です',
    },
    {
      key: 'diff', icon: 'bell', title: '前回差アラート',
      ok: hasPrev,
      value: hasPrev ? `${d.increases.length + d.decreases.length + d.appeared.length + d.gone.length}件` : '',
      sub: hasPrev
        ? `急増${d.increases.length}・急減${d.decreases.length}・新規${d.appeared.length}・未入力${d.gone.length}`
        : '前の月の棚卸が必要です',
    },
    {
      key: 'abc', icon: 'letter', title: 'ABC分析',
      ok: !!abc,
      value: abc ? `A ${abc.A.count}品目` : '',
      sub: abc ? `A品目で在庫金額の${abc.A.pctOfValue}%` : '単価が未設定です',
    },
    ...(orphanCount ? [{
      key: 'orphan', icon: 'puzzle', title: 'カレンダーに無い棚卸', warn: true, ok: true,
      value: `${orphanCount}件`,
      sub: '記録だけ残っています。確認して削除できます',
    }] : []),
    ...(anomalyCount ? [{
      key: 'anomaly', icon: 'alert', title: '要確認', warn: true, ok: true,
      value: `${anomalyCount}件`,
      sub: '単位変更・桁違いの可能性',
    }] : []),
  ]
}
