<script setup lang="ts">
/**
 * ホームの「今日のタスク」（UX-001・モック docs/mocks/ux-01-home.html）。
 * 共有・自分のみ（非公開）・全員完了を1つの一覧に。見出しは 済み / 全部。
 * 引き受けられるものはまとめて開閉（初めは開く）、済んだものは下で開閉する。共有の行の中身は slot（HomeTop の HomeTaskCard）
 */
import { computed, ref } from 'vue'
import type { HomeRow } from '../services/homeStatus.js'
import { arrangeToday, type TodayGroup, type TodayRow } from '../services/homeToday.js'
import { LATE } from '../services/homeFilter.js'
import type { PersonalItem } from '../composables/usePersonalTasks.js'
import type { GroupItem } from '../composables/useGroupTasks.js'

const props = defineProps<{
  shared: readonly TodayRow[]                 // 共有の業務（済んだものも）
  rowOf: ReadonlyMap<string, HomeRow>         // key → 行の中身（まだのものだけ）
  mine: readonly { t: PersonalItem, done: boolean, sub: string }[]
  team: readonly GroupItem[]
  order: number
  filter?: number                             // 「表示」の絞り込み（services/homeFilter）。渡される行は絞り込み済み
  now: string
  today: string
  solo: boolean
  busy: boolean
  error: string
  load?: 'loading' | 'failed' | 'ok'   // 読み込み中・取得できない・取得済み（0件と言えるのは取得済みだけ）
}>()
const emit = defineEmits<{
  retry: []
  'open-shared': [id: string]
  'toggle-mine': [t: PersonalItem], 'open-mine': [t: PersonalItem]
  'toggle-team': [t: GroupItem], 'open-team': [t: GroupItem]
}>()
const title = computed(() => (props.filter === LATE ? '遅れ・期限超過' : '今日のタスク'))
const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`
const rows = computed((): TodayRow[] => [
  ...props.shared,
  ...props.mine.map(({ t, done }): TodayRow => ({ key: `my:${t.id}`, id: t.id, src: 'mine', title: t.text, time: '', method: 0, owner: '自分のみ', created: '', done, offer: false })),
  ...props.team.map((t): TodayRow => ({ key: `team:${t.id}`, id: t.id, src: 'team', title: t.text, time: '', method: 3, owner: '複数人', created: '', done: t.percent === 100, offer: false })),
])
const grouped = computed(() => props.order === 1 || props.order === 4)
const offers = computed(() => (grouped.value ? [] : arrangeToday(rows.value.filter(r => r.offer), props.order).flatMap(g => g.rows)))
const blocks = computed((): (TodayGroup & { k: string })[] => [
  ...arrangeToday(grouped.value ? rows.value : rows.value.filter(r => !r.offer), props.order).map(g => ({ ...g, k: g.title || 'all' })),
  ...(offers.value.length ? [{ k: 'offer', title: '引き受けられるタスク', done: 0, total: offers.value.length, rows: offers.value }] : []),
])
const done = computed(() => rows.value.filter(r => r.done))
const offerOpen = ref(true), doneOpen = ref(false)
// 今の時刻の線（時刻順のときだけ・その行の前）
const nowKey = computed(() => (props.order ? '' : blocks.value.find(b => b.k === 'all')?.rows.find(r => { const x = props.rowOf.get(r.key); return x && !x.tag && r.time && r.time >= props.now })?.key ?? ''))
const mineOf = (id: string) => props.mine.find(x => x.t.id === id)
const teamOf = (id: string) => props.team.find(x => x.id === id)
const teamSub = (t: GroupItem) => [`全員完了 ${t.percent}%`, t.day === props.today ? (t.rule ? '繰り返し' : '') : `${md(t.day)}まで`, t.mine?.done && t.percent < 100 ? '自分は完了' : ''].filter(Boolean).join(' ・ ')
const mineSub = (x: { sub: string }) => [props.solo || props.order === 1 ? '' : '非公開', x.sub].filter(Boolean).join(' ・ ')
function check(r: TodayRow) {
  if (props.busy) return
  const m = mineOf(r.id), g = teamOf(r.id)
  if (r.src === 'mine' && m) emit('toggle-mine', m.t)
  else if (r.src === 'team' && g) emit('toggle-team', g)
}
function open(r: TodayRow) {
  const m = mineOf(r.id), g = teamOf(r.id)
  if (r.src === 'shared') emit('open-shared', r.id)
  else if (r.src === 'mine' && m) emit('open-mine', m.t)
  else if (g) emit('open-team', g)
}
const subOf = (r: TodayRow) => { const m = mineOf(r.id), g = teamOf(r.id); return r.src === 'mine' && m ? mineSub(m) : r.src === 'team' && g ? teamSub(g) : '' }
// 自分の分を付けた全員完了と、閲覧だけのもの（作った人・管理者）には○を出さない
const markable = (r: TodayRow) => r.src === 'mine' || !!(teamOf(r.id)?.mine && !teamOf(r.id)?.mine?.done)
</script>

<template>
  <section class="ht-box td" :aria-label="title">
    <header class="ht-bxh"><b>{{ title }}</b><span v-if="rows.length">{{ filter === LATE ? `${rows.length}件` : `${done.length} / ${rows.length} 完了` }}</span></header>
    <p v-if="error" class="err" role="alert">{{ error }}</p>
    <p v-if="load === 'failed'" class="miss" role="alert"><span>最新の業務を取得できませんでした</span><button type="button" @click="emit('retry')">再読み込み</button></p>
    <template v-for="b in blocks" :key="b.k">
      <button v-if="b.k === 'offer'" type="button" class="cap" :aria-expanded="offerOpen" @click="offerOpen = !offerOpen">＋ {{ b.title }}<span>{{ b.total }}件 {{ offerOpen ? '⌃' : '⌄' }}</span></button>
      <div v-else-if="b.title" class="cap">{{ b.title }}<span>{{ b.done }} / {{ b.total }}</span></div>
      <template v-if="b.k !== 'offer' || offerOpen">
        <template v-for="r in b.rows" :key="r.key">
          <div v-if="r.key === nowKey" class="ht-now" aria-hidden="true">{{ now }}</div>
          <slot v-if="r.src === 'shared'" :row="rowOf.get(r.key)" />
          <div v-else :class="['ht-card', r.src]" :data-key="r.key">
            <button v-if="markable(r)" type="button" class="ht-ck" :disabled="busy" :aria-label="`${r.title}を済みにする`" @click="check(r)">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l5 5 9-10" /></svg>
            </button>
            <button type="button" class="ht-nm" :aria-label="`${r.title}を開く`" @click="open(r)">
              <span class="ht-t1"><b>{{ r.title }}</b></span>
              <span v-if="subOf(r)" class="ht-t2">{{ subOf(r) }}</span>
            </button>
          </div>
        </template>
      </template>
    </template>
    <span v-if="!blocks.length && load === 'loading'" class="ht-none" role="status">読み込み中…</span>
    <span v-else-if="!blocks.length && load !== 'failed'" class="ht-none">{{ rows.length ? (filter ? 'ここに出すタスクはすべて完了しました' : '今日のタスクはすべて完了しました') : '今日のタスクはありません' }}</span>
    <template v-if="done.length">
      <button type="button" class="cap" :aria-expanded="doneOpen" @click="doneOpen = !doneOpen">完了済み<span>{{ done.length }}件 {{ doneOpen ? '⌃' : '⌄' }}</span></button>
      <template v-if="doneOpen">
        <button v-for="r in done" :key="r.key" type="button" class="ht-card fin" :data-key="r.key" :aria-label="`${r.title}を開く`" @click="open(r)">
          <span class="yes" aria-hidden="true">✓</span><span class="ht-nm"><span class="ht-t1"><b>{{ r.title }}</b></span></span><span class="ht-go" aria-hidden="true">›</span>
        </button>
      </template>
    </template>
  </section>
</template>

<style scoped src="./HomeTop.css"></style>
<style scoped>
.cap { display: flex; align-items: center; justify-content: space-between; width: 100%; box-sizing: border-box; min-height: 36px; padding: 6px 5px; border: 0; border-top: 1px solid var(--ln);
  background: none; font: inherit; font-size: 13px; font-weight: 700; color: #155b6c; text-align: left; }
button.cap { min-height: 44px; cursor: pointer; }
.cap span { font-weight: 600; font-variant-numeric: tabular-nums; }
.yes { flex: none; width: 26px; text-align: center; font-weight: 900; color: #15803d; }
.fin b { color: #526570; }
.miss { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin: 0; padding: 0 5px; font-size: 13px; color: #a43a35; }
.miss button { flex: none; min-height: 44px; padding: 0 12px; border: 0; background: none; font: inherit; font-weight: 700; color: #155b6c; cursor: pointer; }
.err { margin: 0; padding: 4px 5px; font-size: 13px; color: #a43a35; }
</style>
