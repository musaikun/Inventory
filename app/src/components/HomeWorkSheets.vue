<script setup lang="ts">
/** ホームの上に開く業務の画面（SessionListPage から分けた）: 業務の詳細と業務管理（WorkStack）、登録・編集（WorkAdd）、長押しのメニュー */
import { ref } from 'vue'
import WorkStack from './WorkStack.vue'
import WorkAdd from './WorkAdd.vue'
import TaskMenu from './TaskMenu.vue'
import UndoBar from './UndoBar.vue'
import type { RegistrationTargets } from '../composables/registrationTargets.js'
import type { WorkOpen } from '../composables/workDock.js'
import { isRecord } from '../composables/configShape'

const menuOf = ref<string | null>(null)   // 長押しのメニュー（task id）
const works = ref<InstanceType<typeof WorkStack> | null>(null), adder = ref<InstanceType<typeof WorkAdd> | null>(null)
const open = (x: WorkOpen) => works.value?.open(x)
const text = (v: unknown) => (typeof v === 'string' && v ? v : undefined)

// ホームのカードを押したら、ホームの上にその詳細を開く（一覧を通さない・User 2026-12-06）
function openItem(r: unknown) {
  if (!isRecord(r)) return
  const id = text(r.id), list = text(r.clId)
  if (r.type === 'records') open({ type: 'hub', tab: 'table' })
  else if (r.type === 'menu') menuOf.value = id ?? null
  else if (r.type === 'list' && list) open({ type: 'routine', id: list, date: text(r.date), slot: text(r.slot) })
  else if (id && (r.type === 'task' || r.type === 'event' || r.type === 'progress')) open({ type: 'task', id })
}

defineExpose({
  openItem,
  chooseAdd: (targets: RegistrationTargets) => adder.value?.choose(targets),
  openAdd: (req: Record<string, unknown>) => adder.value?.open(req),
  openHub: (tab = '') => open({ type: 'hub', tab }),
  openTask: (id: string) => open({ type: 'task', id }),
})
</script>

<template>
  <WorkStack ref="works" @add="r => adder?.open(r)" />
  <TaskMenu
    v-if="menuOf" :key="menuOf" :task-id="menuOf" @close="menuOf = null" @edit="t => { menuOf = null; adder?.open({ editTaskOf: t }) }"
    @open="t => { menuOf = null; open({ type: 'task', id: t.id }) }"
  />
  <UndoBar />
  <WorkAdd ref="adder" @sheet="id => open({ type: 'template', id })" />
</template>
