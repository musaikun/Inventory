// 自分のみ・複数人のサブタスクの✓（UX-001）。続けて押しても落とさないよう、手元で先に付けて、終わりの形だけを順に送る
import { computed, ref } from 'vue'

export interface Step { id: string, text: string, done: boolean }
interface Tick { id: string, day: string, ids: string[] }

/** now: 出している業務（id・✓の日・保存済みの形。無ければ null）。send: 保存できたら true */
export function useTicks(now: () => { id: string, day: string, steps: readonly Step[] } | null, send: (t: Tick) => Promise<boolean>) {
  const local = ref<Tick | null>(null)
  let sending: Promise<void> | null = null
  const steps = computed((): Step[] => {
    const t = now(), mine = local.value
    return t ? t.steps.map(s => (mine?.id === t.id && mine.day === t.day ? { ...s, done: mine.ids.includes(s.id) } : s)) : []
  })
  async function _flush() {
    try {
      let want: Tick | null = local.value
      while (want) {
        const sent: Tick = want
        if (!await send(sent)) break
        want = local.value?.ids === sent.ids ? null : local.value
      }
    } finally { sending = null; local.value = null }
  }
  function tick(id: string) {
    const t = now()
    if (!t) return
    local.value = { id: t.id, day: t.day, ids: steps.value.filter(s => s.done !== (s.id === id)).map(s => s.id) }
    sending ??= _flush()
  }
  return { steps, tick, /** 送り終わるのを待つ */ settled: async () => { await sending }, reset: () => { local.value = null } }
}
