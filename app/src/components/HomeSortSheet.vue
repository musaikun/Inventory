<script setup lang="ts">
/**
 * 品目整理のシート（HomeTop から分けた）。導線作成／並びを作成／非表示の入口と、並び替えを導線へ移すかの問い。
 * 品目リスト整理 = 棚卸の導線（店に1つ）と、品目並び替え（仕入先など2つまで）の2つに分ける（User決定 2026-10-30）
 */
import { ref, computed } from 'vue'
import LineIcon from './LineIcon.vue'
import { useLayerWhile } from '../composables/useEscapeKey.js'
import { can } from '../composables/useAuth.js'
import { useSortSetup } from '../composables/useSortSetup.js'
import { useConfig } from '../composables/useConfig.js'
import { useRouteMigrate, markMigrateAsked } from '../composables/useRouteMigrate'

/** '' | 'sort'（導線か並び替えか）| 'cls'（品目並び替え）| 'migrate' */
const sheet = defineModel<string>({ required: true })
const emit = defineEmits<{ go: [key: string] }>()

const { axesProgress, freeSlot, openSortAxis, addSortAxis, routeStats, openRoute } = useSortSetup()
const { moveAxisToRoute, config: _cfg, hideCandidateCount } = useConfig()
const { hasRoute, migrateFrom } = useRouteMigrate()
const routeLabel = computed(() => {
  const p = routeStats.value.places
  return p.length > 3 ? `${p.slice(0, 3).join(' → ')} → …（${p.length}か所）` : p.join(' → ')
})
function answerMigrate(move: boolean) {
  if (move && migrateFrom.value) moveAxisToRoute(migrateFrom.value.idx)
  markMigrateAsked()
  sheet.value = 'sort'
}
const hiddenCount = computed(() => (_cfg.hiddenItems ?? []).length)
function pickSheet(fn: () => void) { sheet.value = ''; fn() }
const SHEET_TITLES: Record<string, string> = { sort: '品目整理', cls: '並びを作成', migrate: '導線にしますか？' }
const sheetTitle = computed(() => SHEET_TITLES[sheet.value] || '')
// 端末の戻るで閉じる（積み忘れると終了の確認が出た・User報告 2026-12-05）
useLayerWhile(() => sheet.value, () => { sheet.value = '' })
const newAxis = ref('')   // 分類がまだ無いときの名前の入力
function addFirstAxis() {
  const n = newAxis.value.trim()
  if (n) pickSheet(() => addSortAxis(n))
}
</script>

<template>
  <Teleport to="body">
    <div v-if="sheet" class="ht-sh-bg pt-fade" @click.self="sheet = ''">
      <section class="ht-sh pt-sheet" :aria-label="sheetTitle">
        <div class="ht-sh-h">
          <button v-if="sheet === 'cls'" type="button" class="ht-sh-back" aria-label="戻る" @click="sheet = 'sort'"><LineIcon name="left" /></button>
          <b>{{ sheetTitle }}</b><button type="button" aria-label="閉じる" @click="sheet = ''"><LineIcon name="close" /></button>
        </div>
        <template v-if="sheet === 'migrate'">
          <p class="ht-sh-ex">
            これからは、棚卸で歩く順番は<b>導線</b>、仕入先などのまとまりは<b>分ける</b>で作ります。<br>
            今の並び替え「{{ migrateFrom?.name }}」は、棚卸で歩く順番ですか？
          </p>
          <button type="button" class="ht-sh-b route" @click="answerMigrate(true)"><b>導線にする</b><small>場所・分け方・並び順はそのまま移ります</small></button>
          <button type="button" class="ht-sh-b" @click="answerMigrate(false)"><b>並び替えのまま</b><small>導線は別に作ります</small></button>
        </template>
        <template v-else-if="sheet === 'sort'">
          <template v-if="can('sort')">
          <button type="button" class="ht-sh-b route" @click="pickSheet(() => openRoute())">
            <b><LineIcon name="route" tone /> 導線作成</b>
            <small v-if="hasRoute">{{ routeLabel }}</small>
            <small v-else>棚卸で歩く順番。場所ごとに品目を入れ、その順で数えます</small>
            <small v-if="!hasRoute && routeStats.total" class="more">まだ決まっていません</small>
            <span v-if="hasRoute" class="ht-sh-bar" aria-hidden="true"><span :style="{ width: (routeStats.total ? routeStats.done / routeStats.total * 100 : 0) + '%' }"></span></span>
            <small v-if="hasRoute && routeStats.more" class="more">2か所以上の途中 {{ routeStats.more }}品目</small>
          </button>
          <button v-if="hasRoute && routeStats.missing" type="button" class="ht-sh-alert" @click="pickSheet(() => openRoute({ unassigned: true }))">
            導線に入っていない品目 {{ routeStats.missing }}<span>入れる <LineIcon name="right" /></span>
          </button>
          <button type="button" class="ht-sh-b" @click="sheet = 'cls'">
            <b><LineIcon name="sort" tone /> 並びを作成</b>
            <small v-if="axesProgress.length">{{ axesProgress.map(a => `${a.name} ${a.assigned} / ${a.total}`).join(' ・ ') }}</small>
            <small v-else>仕入先・用途などでまとめて並べます</small>
          </button>
          </template>
          <button v-if="can('item.edit')" type="button" class="ht-sh-b" @click="pickSheet(() => emit('go', 'hidden'))">
            <b>非表示</b>
            <small>候補 {{ hideCandidateCount }} ・ 非表示中 {{ hiddenCount }}</small>
          </button>
        </template>
        <form v-else-if="sheet === 'cls' && !axesProgress.length" class="ht-sh-new" @submit.prevent="addFirstAxis">
          <p class="ht-sh-ex">品目を仕入先や用途などでまとめて並べます。2つまで作れます。</p>
          <label class="ht-sh-lb">分類の名前<input v-model="newAxis" type="text" maxlength="20" placeholder="例：仕入先" class="ht-sh-in" /></label>
          <button type="submit" class="ht-sh-b add" :disabled="!newAxis.trim()"><b>作成する</b></button>
        </form>
        <template v-else-if="sheet === 'cls'">
          <button v-for="a in axesProgress" :key="a.idx" type="button" class="ht-sh-b" @click="pickSheet(() => openSortAxis(a.idx))">
            <b>{{ a.name }}</b>
            <span class="ht-sh-bar" aria-hidden="true"><span :style="{ width: (a.total ? a.assigned / a.total * 100 : 0) + '%' }"></span></span>
            <small :class="{ ok: a.assigned >= a.total }">{{ a.assigned >= a.total ? 'そろっています' : `${a.assigned} / ${a.total} 品目` }}</small>
          </button>
          <button v-if="freeSlot >= 0" type="button" class="ht-sh-b add" @click="pickSheet(() => addSortAxis())"><b><LineIcon name="plus" /> 並びを作成</b></button>
        </template>
      </section>
    </div>
  </Teleport>
</template>

<style scoped>
.ht-sh-bg { position: fixed; inset: 0; z-index: 60; background: rgba(6,34,43,.42); display: flex; align-items: flex-end; }
.ht-sh { width: 100%; box-sizing: border-box; background: var(--surface, #fff); border-radius: 22px 22px 0 0; padding: 14px 16px calc(22px + env(safe-area-inset-bottom)); display: grid; gap: 10px; }
.ht-sh-h { display: flex; align-items: center; }
.ht-sh-h b { flex: 1; font-size: 16px; }
.ht-sh-h button { border: none; background: none; font-size: 16px; color: var(--text-muted); cursor: pointer; min-width: 40px; min-height: 40px; }
.ht-sh-b { display: grid; gap: 4px; text-align: left; border: none; border-radius: 14px; background: #f2fafc; padding: 14px; font: inherit; color: var(--text); cursor: pointer; }
.ht-sh-b b { font-size: 15px; }
.ht-sh-b small { font-size: 11.5px; font-weight: 700; color: var(--text-muted); }
.ht-sh-b small.ok { color: #17663a; }
.ht-sh-b.add { background: none; border: 1.5px dashed #cecfce; color: #2f302f; }
.ht-sh-b.route { background: #eff3fa; box-shadow: inset 0 0 0 2px var(--accent); }
.ht-sh-b.route b { color: var(--accent-ink); }
.ht-sh-b.route .ht-sh-bar span { background: var(--accent); }
.ht-sh-b small.more { color: #b45309; }
.ht-sh-alert { display: flex; justify-content: space-between; align-items: center; border: none; border-radius: 12px; background: #fef2f2; color: #b91c1c; font: inherit; font-size: 13px; font-weight: 800; padding: 11px 14px; cursor: pointer; margin-top: -4px; }
.ht-sh-h .ht-sh-back { font-size: 24px; line-height: 1; min-width: 32px; text-align: left; padding: 0; }
.ht-sh-new { display: grid; gap: 10px; }
.ht-sh-ex { margin: 0; font-size: 13px; line-height: 1.7; color: var(--text); background: #f2fafc; border-radius: 12px; padding: 12px; }
.ht-sh-lb { display: grid; gap: 4px; font-size: 12px; font-weight: 800; color: var(--text-muted); }
.ht-sh-in { font-size: 16px; padding: 10px 12px; border: 1.5px solid #c9dde3; border-radius: 10px; }
.ht-sh-new .ht-sh-b.add { text-align: center; }
.ht-sh-new .ht-sh-b.add:disabled { opacity: .45; cursor: default; }
.ht-sh-bar { height: 6px; border-radius: 3px; background: #dbeef2; overflow: hidden; }
.ht-sh-bar span { display: block; height: 100%; background: var(--accent-ink); }
</style>
