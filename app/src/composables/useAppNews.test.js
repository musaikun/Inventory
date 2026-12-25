import { it, expect, beforeEach } from 'vitest'
import { useAppNews } from './useAppNews.js'

beforeEach(() => localStorage.clear())
const day = d => new Date(`${d}T12:00:00`)

it('確認しましたで消え、開き直しても出ない', () => {
  const a = useAppNews(day('2026-12-25'))
  expect(a.news.value.map(n => n.href)).toEqual(['./privacy.html'])
  a.confirm(a.news.value[0].id)
  expect(a.news.value).toEqual([])
  expect(useAppNews(day('2026-12-26')).news.value).toEqual([])
})
it('期日まで出し、過ぎたら出さない', () => {
  expect(useAppNews(day('2027-01-31')).news.value).toHaveLength(1)
  expect(useAppNews(day('2027-02-01')).news.value).toEqual([])
})
