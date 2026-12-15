// useAuth がログインと /auth/me の応答を確かめてから保存するか（TS-001 段階3・utils/authShape.ts）
import { describe, it, expect, beforeEach, vi } from 'vitest'

const api = vi.fn()
vi.mock('../utils/api.js', () => ({ apiFetch: (...a) => api(...a) }))

async function load() {
  vi.resetModules()
  return import('./useAuth.js')
}

beforeEach(() => { localStorage.clear(); api.mockReset() })

describe('ログイン', () => {
  it('店舗ログイン: トークン・店舗コード・店名と暗証番号の印を保存する', async () => {
    const a = await load()
    api.mockResolvedValue({ token: 'tok', shopCode: 'ABCDEF', storeName: '本店', pinUpgrade: { due: '2099-01-01', overdue: false } })
    await a.login('ABCDEF', '1234')
    expect(localStorage.getItem('_auth_token')).toBe('tok')
    expect(a.storeName.value).toBe('本店')
    expect(a.isAuthenticated.value).toBe(true)
    expect(a.pinUpgrade.value).toEqual({ due: '2099-01-01', overdue: false })
  })

  it('スタッフのログイン: 本人を保存する', async () => {
    const a = await load()
    api.mockResolvedValue({ token: 'tok', shopCode: 'ABCDEF', storeName: '本店', staff: { id: 's1', name: '花子', role: 'arbeit', grants: [] } })
    await a.staffLogin('ABCDEF', '花子', '123456', 'dev')
    expect(a.currentRole.value).toBe('arbeit')
    expect(JSON.parse(localStorage.getItem('_auth_staff'))).toMatchObject({ id: 's1' })
  })

  it('読めない応答（トークンが無い）は保存せずに止める', async () => {
    const a = await load()
    api.mockResolvedValue({ ok: true })
    await expect(a.login('ABCDEF', '1234')).rejects.toThrow('ログインの応答が読めませんでした')
    expect(localStorage.getItem('_auth_token')).toBeNull()
    expect(a.isAuthenticated.value).toBe(false)
  })
})

describe('refreshMe', () => {
  it('スタッフの役割・店名を取り直す。古いサーバー（印が無い）では印を触らない', async () => {
    localStorage.setItem('_auth_token', 'tok')
    const a = await load()
    api.mockResolvedValue({ staff: { id: 's1', role: 'admin', grants: [] }, storeName: '新店名' })
    await a.refreshMe()
    expect(a.currentRole.value).toBe('admin')
    expect(a.storeName.value).toBe('新店名')
  })

  it('オーナー: 名前と暗証番号の印（null で消す）', async () => {
    localStorage.setItem('_auth_token', 'tok')
    localStorage.setItem('_auth_pin_upgrade', JSON.stringify({ due: '2099-01-01', overdue: false }))
    const a = await load()
    expect(a.pinUpgrade.value).toEqual({ due: '2099-01-01', overdue: false })
    api.mockResolvedValue({ owner: { name: '太郎' }, pinUpgrade: null })
    await a.refreshMe()
    expect(a.ownerName.value).toBe('太郎')
    expect(a.pinUpgrade.value).toBeNull()
    expect(localStorage.getItem('_auth_pin_upgrade')).toBeNull()
  })
})

describe('checkPendingJoin', () => {
  it('承認されたらログインする・待ちならそのまま', async () => {
    const a = await load()
    localStorage.setItem('_staff_join', JSON.stringify({ pendingKey: 'k', shopCode: 'ABCDEF' }))
    api.mockResolvedValueOnce({ status: 'pending' })
    expect(await a.checkPendingJoin()).toBe('pending')
    expect(a.pendingJoin()).not.toBeNull()
    api.mockResolvedValueOnce({ status: 'active', token: 'tok', shopCode: 'ABCDEF', storeName: '本店', staff: { id: 's1', role: 'arbeit' } })
    expect(await a.checkPendingJoin()).toBe('active')
    expect(a.isAuthenticated.value).toBe(true)
    expect(a.pendingJoin()).toBeNull()
  })
})
