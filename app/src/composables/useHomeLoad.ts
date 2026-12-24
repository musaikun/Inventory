// ホームの読み込みの状態（UX-01 の応答・信頼）: 読み込み中・取得できない・0件を分ける。
// 共有の業務・チェック表・自分のみ・全員完了の4つのどれかが欠けたら「取得できない」。つながり直したら自分で読み直す
import { computed, onMounted, onUnmounted, ref, type Ref } from 'vue'
import { pullTasks } from './useTasks.js'
import { pullChecklists } from './useChecklists.js'
import { pullFailed } from './pullState.js'
import { onReconnect } from './useConnectivity.js'
import { shopCode } from './storeShopCode.js'

export type LoadState = 'loading' | 'failed' | 'ok'
interface Part { tried: boolean, failed: boolean, load: () => Promise<void> }

/** parts: 自分のみ・全員完了の一覧（初めの読み込みは自分でする）。onTasks: 共有の業務を取り込めた */
export function useHomeLoad(parts: readonly Ref<Part | null>[], onTasks: () => void) {
  const busy = ref(true)
  async function shared() {
    const [ok] = await Promise.all([pullTasks(), pullChecklists()])
    if (ok) onTasks()
  }
  async function run(jobs: readonly Promise<unknown>[]) {
    busy.value = true
    try { await Promise.all(jobs) } finally { busy.value = false }
  }
  const state = computed((): LoadState => {
    if (busy.value || parts.some(p => p.value && !p.value.tried)) return 'loading'
    if (!shopCode.value) return 'ok'
    return pullFailed.tasks || pullFailed.checklists || parts.some(p => p.value?.failed) ? 'failed' : 'ok'
  })
  const retry = () => { if (!busy.value) void run([shared(), ...parts.map(p => p.value?.load())].map(x => Promise.resolve(x))) }
  let off = () => {}
  onMounted(() => { void run([shared()]); const stop = onReconnect(() => { if (state.value === 'failed') retry() }); off = () => { stop() } })
  onUnmounted(() => off())
  return { state, retry }
}
