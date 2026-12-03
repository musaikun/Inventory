// リロードで同じページに留まるための保存・読み出し。
// 対象外のページ（セッション・ホーム等）を保存しないことが肝心で、ここが緩むと
// 進行中セッションより古いページが復元先を横取りする。
import { describe, it, expect, beforeEach } from 'vitest'
import { saveLastPage, readLastPage, clearLastPage, RESTORABLE_PAGES } from './lastPage.js'

beforeEach(() => localStorage.clear())

describe('lastPage', () => {
  it('履歴カレンダーを保存して読み戻せる。データ管理・入出庫の画面（やめた）は保存しない・古い保存値も読まない', () => {
    saveLastPage('history')
    expect(readLastPage()).toEqual({ view: 'history' })
    saveLastPage('master')
    expect(readLastPage()).toBe(null)
    localStorage.setItem('_last_page_v1', JSON.stringify({ view: 'master' }))
    expect(readLastPage()).toBe(null)
    localStorage.setItem('_last_page_v1', JSON.stringify({ view: 'movement', tab: 'in' }))
    expect(readLastPage()).toBe(null)
  })

  it('対象外のページは保存せず、保存済みも消す', () => {
    saveLastPage('history')
    saveLastPage('session')
    expect(readLastPage()).toBe(null)
    saveLastPage('history')
    saveLastPage('sessions')
    expect(readLastPage()).toBe(null)
  })

  it('未保存・壊れた値・対象外の保存値は null', () => {
    expect(readLastPage()).toBe(null)
    localStorage.setItem('_last_page_v1', '{壊れている')
    expect(readLastPage()).toBe(null)
    localStorage.setItem('_last_page_v1', JSON.stringify({ view: 'session' }))
    expect(readLastPage()).toBe(null)
  })

  it('clearLastPage で消える', () => {
    saveLastPage('history')
    clearLastPage()
    expect(readLastPage()).toBe(null)
  })

  it('復元対象は独立ページ（履歴カレンダー）だけ', () => {
    expect(RESTORABLE_PAGES).toEqual(['history'])
  })
})
