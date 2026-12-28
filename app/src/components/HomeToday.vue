<script setup lang="ts">
/**
 * ホームの「今日のタスク」（UX-001・モック docs/mocks/ux-01-home.html）。
 * 共有・自分のみ（非公開）・全員完了を1つの欄に。先頭は自分の分で、見出しも自分の分の 済み / 全部。
 * 引き受けられる・担当者未定・自分以外・完了済みは、その下で開閉する。共有の行の中身は slot（HomeTop の HomeTaskCard）
 */
import LineIcon from './LineIcon.vue'
import { computed } from 'vue'
import type { HomeRow } from '../services/homeStatus.js'
import { byTime, type TodayRow, type TodayWho } from '../services/homeToday.js'
import type { PersonalItem } from '../composables/usePersonalTasks.js'
import type { GroupItem } from '../composables/useGroupTasks.js'
import type { LoadState } from '../composables/useHomeLoad.js'
import HomeSection from './HomeSection.vue'

const props = defineProps<{
  shared: readonly TodayRow[]                 // 共有の業務（済んだものも）
  rowOf: ReadonlyMap<string, HomeRow>         // key → 行の中身（まだのものだけ）
  mine: readonly { t: PersonalItem, done: boolean, sub: string }[]
  team: readonly GroupItem[]
  now: string
  today: string
  split: boolean                              // 担当で分ける（人のいる店だけ）
  busy: boolean
  error: string
  alerts?: ReadonlySet<string>                // 対応が要る業務・まだ開いていない業務の id（欄の見出しの「!」「新」）
  news?: ReadonlySet<string>
  load?: LoadState                            // 0件と言えるのは取得済みだけ
}>()
const emit = defineEmits<{
  retry: []
  'open-shared': [id: string]
  'toggle-mine': [t: PersonalItem], 'open-mine': [t: PersonalItem]
  'toggle-team': [t: GroupItem], 'open-team': [t: GroupItem]
}>()
const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`
const rows = computed((): TodayRow[] => [
  ...props.shared,
  ...props.mine.map(({ t, done }): TodayRow => ({ key: `my:${t.id}`, id: t.id, src: 'mine', title: t.text, time: '', who: 'me', late: !done && t.repeat === 'once' && t.day < props.today, done })),
  ...props.team.map((t): TodayRow => ({ key: `team:${t.id}`, id: t.id, src: 'team', title: t.text, time: '', who: t.mine ? 'me' : 'others', late: t.percent < 100 && t.day < props.today, done: t.percent === 100 })),
].map(r => (props.split ? r : { ...r, who: 'me' })))
const left = (who: TodayWho) => byTime(rows.value.filter(r => r.who === who && !r.done))
const PARTS = [{ k: 'me', title: '' }, { k: 'offer', title: '引き受けられる' }, { k: 'none', title: '担当者未定' }, { k: 'others', title: '自分以外' }] as const
const parts = computed(() => PARTS.map(p => ({ ...p, rows: left(p.k) })).filter(p => p.rows.length))
const own = computed(() => rows.value.filter(r => r.who === 'me'))
const ownDone = computed(() => own.value.filter(r => r.done).length)
const done = computed(() => rows.value.filter(r => r.done))
// 今の時刻の線（自分の分の、その行の前）
const nowKey = computed(() => parts.value.find(p => p.k === 'me')?.rows.find(r => { const x = props.rowOf.get(r.key); return x && !x.tag && r.time && r.time >= props.now })?.key ?? '')
const badge = (list: readonly TodayRow[]) => ({ late: list.some(r => r.late), alert: list.some(r => props.alerts?.has(r.id)), fresh: list.some(r => props.news?.has(r.id)) })
const mineOf = (id: string) => props.mine.find(x => x.t.id === id)
const teamOf = (id: string) => props.team.find(x => x.id === id)
const teamSub = (t: GroupItem) => [`全員完了 ${t.percent}%`, t.day === props.today ? (t.rule ? '繰り返し' : '') : `${md(t.day)}まで`, t.mine?.done && t.percent < 100 ? '自分は完了' : ''].filter(Boolean).join(' ・ ')
const mineSub = (x: { sub: string }) => [props.split ? '非公開' : '', x.sub].filter(Boolean).join(' ・ ')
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
  <!-- 保存・取得の失敗は、欄を閉じていても出す -->
  <p v-if="error" class="err" role="alert">{{ error }}</p>
  <p v-if="load === 'failed'" class="miss" role="alert"><span>最新の業務を取得できませんでした</span><button type="button" @click="emit('retry')">再読み込み</button></p>
  <HomeSection k="today" class="td" title="今日のタスク" :n="rows.length" :text="own.length ? `${ownDone} / ${own.length} 完了` : '0'" v-bind="badge(rows)" :load="load">
    <span v-if="ownDone === own.length" class="ht-none">{{ own.length ? `${split ? '自分' : '今日'}のタスクはすべて完了しました` : '自分のタスクはありません' }}</span>
    <component
      :is="p.title ? HomeSection : 'div'" v-for="p in parts" :key="p.k"
      v-bind="p.title ? { class: `w-${p.k}`, k: p.k, title: p.title, n: p.rows.length, ...badge(p.rows), sub: true } : { class: 'own' }"
    >
      <template v-for="r in p.rows" :key="r.key">
        <div v-if="r.key === nowKey" class="ht-now" aria-hidden="true">{{ now }}</div>
        <slot v-if="r.src === 'shared'" :row="rowOf.get(r.key)" />
        <div v-else :class="['ht-card', r.src]" :data-key="r.key">
          <button type="button" class="ht-nm" :aria-label="`${r.title}を開く`" @click="open(r)">
            <span class="ht-t1"><b>{{ r.title }}</b></span>
            <span v-if="subOf(r)" class="ht-t2">{{ subOf(r) }}</span>
          </button>
          <button v-if="markable(r)" type="button" class="ht-ck" :disabled="busy" :aria-label="`${r.title}を済みにする`" @click="check(r)">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l5 5 9-10" /></svg>
          </button>
          <span v-else class="ht-to" aria-hidden="true" @click="open(r)"><LineIcon name="right" /></span>
        </div>
      </template>
    </component>
    <HomeSection v-if="done.length" k="done" class="fins" title="完了済み" :n="done.length" v-bind="badge(done)" sub>
      <button v-for="r in done" :key="r.key" type="button" class="ht-card fin" :data-key="r.key" :aria-label="`${r.title}を開く`" @click="open(r)">
        <span class="ht-nm"><span class="ht-t1"><b>{{ r.title }}</b></span></span><span class="yes" aria-hidden="true"><LineIcon name="check" /></span>
      </button>
    </HomeSection>
  </HomeSection>
</template>

<style scoped src="./HomeTop.css"></style>
<style scoped>
.yes { flex: none; width: 22px; text-align: center; font-weight: 900; color: #15803d; }
.fin b { color: #526570; text-decoration: line-through; }
.miss { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin: 0; padding: 0 2px 0 14px; border-radius: 18px; background: var(--surface); font-size: 13px; color: #a43a35; }
.miss button { flex: none; min-height: 44px; padding: 0 12px; border: 0; background: none; font: inherit; font-weight: 700; color: #303130; cursor: pointer; }
.err { margin: 0; padding: 10px 14px; border-radius: 18px; background: var(--surface); font-size: 13px; color: #a43a35; }
</style>
