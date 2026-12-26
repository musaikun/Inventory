// 業務管理の削除済み: 消した日ごとに新しい順。戻せるものだけ「元に戻す」
import { it, expect, afterEach, vi } from 'vitest'
import { createApp, nextTick } from 'vue'

const H = vi.hoisted(() => ({ deleted: null, restored: [] }))
vi.mock('../utils/api.js', () => ({ HTTP_BASE: '', WS_BASE: '', apiFetch: vi.fn(async () => ({})), setAuthInvalidatedHandler: vi.fn() }))
vi.mock('../composables/useTasks.js', async (orig) => {
  const { ref } = await import('vue')
  H.deleted = ref([])
  return { ...(await orig()), deletedTasks: H.deleted, canRestoreTask: t => t.id !== 't3', restoreTask: id => { H.restored.push(id); return {} } }
})
import DeletedWork from './DeletedWork.vue'

let app, host
afterEach(() => { app?.unmount(); host?.remove() })
const iso = (d, t) => new Date(`${d}T${t}:00`).toISOString()

it('消した日ごとに、戻せるものは元に戻す', async () => {
  H.deleted.value = [
    { id: 't1', text: '発注書を出す', date: '2026-12-10', deletedAt: iso('2026-12-11', '09:05') },
    { id: 't2', text: 'いつか片付け', date: '', deletedAt: iso('2026-12-11', '08:00') },
    { id: 't3', text: '床を磨く', date: '2026-12-09', deletedAt: iso('2026-12-09', '18:00') },
  ]
  host = document.createElement('div'); document.body.appendChild(host)
  app = createApp(DeletedWork); app.mount(host)
  expect([...host.querySelectorAll('.hh-day')].map(d => d.querySelectorAll('.hh-gone').length)).toEqual([2, 1])
  expect([...host.querySelectorAll('.hh-gone')].map(r => [r.dataset.id, r.querySelector('small').textContent, !!r.querySelector('.hh-undo')])).toEqual([
    ['t1', '12/10の業務 ・ 削除 9:05', true], ['t2', '削除 8:00', true], ['t3', '12/9の業務 ・ 削除 18:00', false],
  ])
  host.querySelector('[data-id="t1"] .hh-undo').click(); await new Promise(r => setTimeout(r)); await nextTick()
  expect(H.restored).toEqual(['t1'])
  expect(host.querySelector('.toast').textContent).toBe('「発注書を出す」を元に戻しました')
})
