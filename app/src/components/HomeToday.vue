<script setup lang="ts">
/**
 * ホームの「今日のタスク」（UX-001・モック docs/mocks/ux-01-home.html）。
 * 共有・自分のみ（非公開）・全員完了を1つの一覧に。先頭は要確認・作業中・本日の予定（slot top）、自分の分。見出しは自分の分の 済み / 全部。
 * 引き受けられる・担当者未定・自分以外・完了済みは、その下で開閉する。共有の行の中身は slot（HomeTop の HomeTaskCard）
 */
import { computed } from 'vue'
import type { HomeRow } from '../services/homeStatus.js'
import { byTime, type TodayRow, type TodayWho } from '../services/homeToday.js'
import type { LoadState } from '../composables/useHomeLoad.js'
import HomeOwnRow from './HomeOwnRow.vue'
import HomePanel from './HomePanel.vue'
import HomeSection from './HomeSection.vue'
import type { HomeKind, KindView } from '../composables/useHomeKinds.js'

const props = defineProps<{
  list: readonly TodayRow[]                   // 済んだものも
  rowOf: ReadonlyMap<string, HomeRow>         // key → 共有の行の中身（まだのものだけ）
  now: string
  split: boolean                              // 担当で分ける（人のいる店だけ）
  busy: boolean
  error: string
  news?: ReadonlySet<string>                  // まだ開いていない業務の id（区分の見出しの「新」）
  load?: LoadState
  v: KindView                                 // 選んでいるか・残りの数
}>()
const emit = defineEmits<{ retry: [], next: [k: HomeKind], open: [r: TodayRow], check: [r: TodayRow] }>()
const rows = computed((): TodayRow[] => props.list.map(r => (props.split ? r : { ...r, who: 'me' })))
const left = (who: TodayWho) => byTime(rows.value.filter(r => r.who === who && !r.done && !r.working))
const PARTS = [{ k: 'me', title: '' }, { k: 'offer', title: '引き受けられる' }, { k: 'none', title: '担当者未定' }, { k: 'others', title: '自分以外' }] as const
const parts = computed(() => PARTS.map(p => ({ ...p, rows: left(p.k) })).filter(p => p.rows.length))
const own = computed(() => rows.value.filter(r => r.who === 'me'))
const onlyWorking = computed(() => own.value.length > 0 && own.value.every(r => r.done || r.working))   // 残りが無いときの言葉は HomePanel
const busyNote = (list: readonly TodayRow[]) => { const n = list.filter(r => r.busy).length; return n ? `作業中 ${n}` : '' }
const done = computed(() => rows.value.filter(r => r.done))
// 今の時刻の線（自分の分の、その行の前）
const nowKey = computed(() => parts.value.find(p => p.k === 'me')?.rows.find(r => { const x = props.rowOf.get(r.key); return x && !x.tag && r.time && r.time >= props.now })?.key ?? '')
const badge = (list: readonly TodayRow[]) => ({ late: list.some(r => r.late), fresh: list.some(r => props.news?.has(r.id)) })
</script>

<template>
  <!-- 保存・取得の失敗は、どの種類を開いていても出す -->
  <p v-if="error" class="err" role="alert">{{ error }}</p>
  <p v-if="load === 'failed'" class="miss" role="alert"><span>最新の業務を取得できませんでした</span><button type="button" @click="emit('retry')">再読み込み</button></p>
  <HomePanel k="today" class="td" title="今日のタスク" :v="v" counted @next="k => emit('next', k)">
    <template #top><slot name="top" /></template>
    <span v-if="v.left && onlyWorking" class="ht-none">自分のタスクは、ほかにありません</span>
    <component
      :is="p.title ? HomeSection : 'div'" v-for="p in parts" :key="p.k"
      v-bind="p.title ? { class: `w-${p.k}`, k: p.k, title: p.title, n: p.rows.length, note: busyNote(p.rows), ...badge(p.rows) } : { class: 'own' }"
    >
      <template v-for="r in p.rows" :key="r.key">
        <div v-if="r.key === nowKey" class="ht-now" aria-hidden="true">{{ now }}</div>
        <slot v-if="r.src === 'shared'" :row="rowOf.get(r.key)" />
        <HomeOwnRow v-else :r="r" :busy="busy" @open="emit('open', r)" @check="emit('check', r)" />
      </template>
    </component>
    <HomeSection v-if="done.length" k="done" class="fins" title="完了済み" :n="done.length" v-bind="badge(done)">
      <HomeOwnRow v-for="r in done" :key="r.key" :r="r" @open="emit('open', r)" />
    </HomeSection>
  </HomePanel>
</template>

<style scoped src="./HomeTop.css"></style>
<style scoped>
.miss { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin: 0; padding: 0 2px 0 14px; border-radius: 18px; background: var(--surface); font-size: 13px; color: #a43a35; }
.miss button { flex: none; min-height: 44px; padding: 0 12px; border: 0; background: none; font: inherit; font-weight: 700; color: #303130; cursor: pointer; }
.err { margin: 0; padding: 10px 14px; border-radius: 18px; background: var(--surface); font-size: 13px; color: #a43a35; }
</style>
