// 店のお知らせ（UX-001）。対応した Worker の返事を確かめてから出す。端末には保存しない
import { computed, onUnmounted, ref, watch } from 'vue'
import { currentStaff, isAuthenticated } from './useAuth.js'
import { shopCode } from './storeShopCode.js'
import { isRecord } from './configShape.js'
import { apiFetch, ApiError } from '../utils/api.js'

export interface Notice { id: string, title: string, body: string, by: string, at: string, read: boolean, canRemove: boolean }
type Command = { op: 'add', id: string, title: string, body: string } | { op: 'read', ids: string[] } | { op: 'remove', id: string }

const valid = (v: unknown): v is Notice => isRecord(v) && ['id', 'title', 'body', 'by', 'at'].every(k => typeof v[k] === 'string')
  && typeof v.read === 'boolean' && typeof v.canRemove === 'boolean'

export function useNotices() {
  const items = ref<Notice[]>([]), ready = ref(false), error = ref('')
  const actor = computed(() => (currentStaff.value ? currentStaff.value.id : 'owner'))
  const path = () => '/store/' + shopCode.value + '/tasks'
  let generation = 0, request = 0
  function reset() { generation++; request++; items.value = []; ready.value = false; error.value = '' }
  async function load() {
    if (!shopCode.value || !isAuthenticated.value || !actor.value) return
    const n = ++request
    try {
      const r = await apiFetch(path() + '?notices=1&sinceDays=1', { cache: 'no-store' })
      if (n !== request) return
      if (!isRecord(r) || r.actor !== actor.value || !Array.isArray(r.notices) || !r.notices.every(valid)) return reset()
      items.value = r.notices; ready.value = true; error.value = ''
    } catch (e) {
      if (n === request && e instanceof ApiError && (e.status === 401 || e.status === 403)) reset()
    }
  }
  async function save(command: Command): Promise<boolean> {
    if (!ready.value) return false
    const n = generation
    error.value = ''
    try {
      const r = await apiFetch(path(), { method: 'POST', body: JSON.stringify({ notice: { ...command, actor: actor.value } }) })
      if (n !== generation || !isRecord(r) || r.ok !== true) return false
      await load()
      return n === generation
    } catch (e) {
      if (n === generation && command.op !== 'read') error.value = e instanceof ApiError ? e.message : '保存できませんでした。通信を確認してください'
      return false
    }
  }
  const refresh = () => { if (!document.hidden && ready.value) void load() }
  watch([shopCode, isAuthenticated, actor], () => { reset(); void load() }, { immediate: true, flush: 'sync' })
  document.addEventListener('visibilitychange', refresh)
  const timer = setInterval(refresh, 60_000)
  onUnmounted(() => { reset(); clearInterval(timer); document.removeEventListener('visibilitychange', refresh) })
  return { items, ready, error, load, save }
}
