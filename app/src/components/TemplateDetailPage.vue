<script setup lang="ts">
/** お気に入り・チェック表の詳細（UX-001・User 2027-01-01）。中身と、同じ中身の今ある業務。お気に入りはここから登録できる。チェック表は、業務の「サブタスクを追加」の中で使う */
import { computed, ref, watch } from 'vue'
import WorkPage from './WorkPage.vue'
import WorkItems, { type WorkItem } from './WorkItems.vue'
import ChecklistEditSheet from './ChecklistEditSheet.vue'
import { canEditTemplate, isFavorite, removeTemplate, renameTemplate, templates, KIND_LABEL, TEMPLATE_NAME_MAX } from '../composables/useTemplates.js'
import { worksOf } from '../composables/workLinks.js'
import { askConfirm, askText } from '../composables/askConfirm.js'
import { can } from '../composables/useAuth.js'
import { isRecord } from '../composables/configShape.js'
import { routineLine } from '../services/routineList.js'
import { whenLabel } from '../services/checklistSchedule.js'
import { localDateKey } from '../utils/localDate.js'
import { errorText } from '../utils/errorText.js'
import type { DockTile, WorkOpen } from '../composables/workDock.js'

const props = defineProps<{ id: string }>()
const emit = defineEmits<{ close: [], open: [x: WorkOpen], add: [req: Record<string, unknown>] }>()
const t = computed(() => templates.value.find(x => x.id === props.id))
watch(t, v => { if (!v) emit('close') })
const fav = computed(() => !!t.value && isFavorite(t.value))
const today = localDateKey()
const works = computed(() => (t.value ? worksOf(t.value) : []))
const workItems = computed((): WorkItem[] => works.value.map(w => ({
  id: `${w.type}:${w.id}`, text: w.name, go: true,
  sub: w.cl ? routineLine(w.cl, today) : w.task?.progress ? '進行中' : w.task?.date ? `${Number(w.task.date.slice(5, 7))}/${Number(w.task.date.slice(8, 10))}` : 'いつか',
})))
function pick(key: string) { const w = works.value.find(x => `${x.type}:${x.id}` === key); if (w) emit('open', { type: w.type, id: w.id }) }
const items = computed((): WorkItem[] => (t.value?.data?.items ?? []).map((x, i) => ({ id: x.id || String(i), text: x.text })))
const rows = computed(() => {
  const d = t.value?.data, out: { k: string, v: string }[] = []
  if (!fav.value || !d) return out
  out.push({ k: '種類', v: KIND_LABEL[t.value?.kind === 'checklist' ? 'routine' : t.value?.kind ?? ''] ?? '業務' })
  const repeats = typeof d.repeat === 'string' && d.repeat !== 'none'
  if (repeats) out.push({ k: '繰り返し', v: whenLabel(d) })
  else if (typeof d.dueTime === 'string' && d.dueTime) out.push({ k: '時刻', v: d.dueTime.replace(/^0/, '') })
  if (isRecord(d.assign)) out.push({ k: '担当', v: d.assign.mode === 'person' ? String(d.assign.name || '（名前なし）') : d.assign.mode === 'all' ? '全員' : '誰でも' })
  if (typeof d.note === 'string' && d.note) out.push({ k: 'メモ', v: d.note })
  return out
})

const editing = ref(false), err = ref('')
async function run(fn: () => Promise<unknown>) { err.value = ''; try { await fn() } catch (e) { err.value = errorText(e, '保存できませんでした。電波の届くところでもう一度押してください') } }
async function edit() {
  const x = t.value
  if (!x) return
  if (!fav.value) { editing.value = true; return }
  const name = await askText({ title: 'お気に入りの名前', body: '名前を変えると、前の名前で登録した業務とのつながりは外れます。時刻や担当は、業務の「お気に入り」から入れ直せます。', initial: x.name, maxLength: TEMPLATE_NAME_MAX, allowEmpty: false, ok: '保存' })
  if (name !== null) await run(() => renameTemplate(x.id, name))
}
async function drop() {
  const x = t.value
  if (!x || !await askConfirm({ title: fav.value ? `「${x.name}」をお気に入りから外しますか？` : `「${x.name}」を削除しますか？`, body: '登録した業務はそのまま残ります。', ok: fav.value ? '外す' : '削除', danger: true })) return
  await run(() => removeTemplate(x.id))
}
const tiles = computed((): DockTile[] => {
  const x = t.value, mine = canEditTemplate(x)
  return [
    ...(fav.value ? [{ k: 'use', label: 'これで登録', icon: 'plus', run: x && can('task.create') ? () => emit('add', { template: x }) : undefined }] : []),
    { k: 'edit', label: '編集', icon: 'pencil', run: mine ? edit : undefined },
    { k: 'drop', label: fav.value ? 'お気に入りから外す' : '削除する', icon: fav.value ? 'star' : 'trash', run: mine ? drop : undefined },
  ]
})
</script>

<template>
  <WorkPage v-if="t" :icon="fav ? 'star' : 'list-checks'" :kind="fav ? 'お気に入り' : 'チェック表'" :title="t.name" :rows="rows" :tiles="tiles" @close="emit('close')">
    <p v-if="err" class="err" role="alert">{{ err }}</p>
    <WorkItems v-if="items.length" title="項目" :count="`${items.length}項目`" :items="items" />
    <WorkItems :title="fav ? 'これで登録した業務' : '使っている業務'" :count="workItems.length ? `${workItems.length}件` : ''" :items="workItems" :none="fav ? '今ある業務はありません' : 'まだありません。業務の「サブタスクを追加」から入れられます'" @pick="pick" />
    <ChecklistEditSheet v-if="editing" :template="t" @close="editing = false" />
  </WorkPage>
</template>

<style scoped>
.err { margin: 8px 0 0; font-size: 13.5px; color: #a11d1d; }
</style>
