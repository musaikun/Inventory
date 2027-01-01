<script setup lang="ts">
/**
 * 登録・編集のサブタスク（UX-001・User 2027-01-01）。帯の「サブタスク」を押すと、すぐ書ける。
 * 作ってあるチェック表から入れることも、書いたサブタスクをチェック表として登録することもできる（登録するのは写し。あとで直しても互いに変わらない）
 */
import { onBeforeUnmount, onMounted, ref } from 'vue'
import LineIcon from './LineIcon.vue'
import ItemsEdit from './ItemsEdit.vue'
import { CL_ITEMS_MAX } from '../composables/useChecklists.js'
import { checklistTemplates, type TaskTemplate } from '../composables/useTemplates.js'
import { saveStepsAsChecklist, useStepsToChecklist } from '../composables/stepsToChecklist.js'
import { copyItems, type FormItem, type TaskForm } from '../composables/taskFormState'

const props = defineProps<{ form: TaskForm }>()
const { items } = props.form
const picking = ref(false), root = ref<HTMLElement | null>(null), edit = ref<InstanceType<typeof ItemsEdit> | null>(null)
const canSave = useStepsToChecklist(items)
const said = ref(''), added = ref<FormItem[]>([])   // 知らせと、チェック表から今入れた分（その分だけ取り消せる）
onMounted(() => { if (!items.value.length) root.value?.querySelector<HTMLInputElement>('.ie-a input')?.focus() })
function pick(t: TaskTemplate) {
  edit.value?.add()
  const add = copyItems(t.data?.items)
  picking.value = false; added.value = []
  if (items.value.length + add.length > CL_ITEMS_MAX) { said.value = `サブタスクは${CL_ITEMS_MAX}個までです`; return }
  added.value = add
  items.value = [...items.value, ...add]
  said.value = `「${t.name}」から${add.length}個入れました`
}
function undo() { const ids = new Set(added.value.map(x => x.id)); items.value = items.value.filter(x => !ids.has(x.id)); added.value = []; said.value = '' }
async function keep() {
  edit.value?.add()
  const n = await saveStepsAsChecklist(items.value, props.form.name.value.trim())
  if (n) { added.value = []; said.value = `チェック表「${n}」に登録しました` }
}
const flush = () => edit.value?.add()
onBeforeUnmount(flush)   // 書きかけのまま、ほかの設定へ移っても残す
defineExpose({ flush })
</script>

<template>
  <div ref="root" class="wi" data-row="list">
    <ItemsEdit ref="edit" v-model="items" word="サブタスク" :hide="picking">
      <div class="wi-m">
        <button v-if="checklistTemplates.length" type="button" :aria-expanded="picking" @click="picking = !picking"><LineIcon name="list-checks" size="18" />チェック表から入れる</button>
        <button type="button" :disabled="!canSave" @click="keep"><LineIcon name="save" size="18" />チェック表として登録</button>
      </div>
      <p role="status">{{ said || (items.length ? `${items.length}個` : '') }}<button v-if="added.length" type="button" @click="undo">取り消す</button></p>
      <div v-if="picking" class="wf-sg n2" role="group" aria-label="入れるチェック表">
        <button v-for="t in checklistTemplates" :key="t.id" type="button" @click="pick(t)">{{ t.name }}<br /><small>{{ t.data?.items?.length ?? 0 }}個</small></button>
      </div>
    </ItemsEdit>
  </div>
</template>

<style scoped>
.wi { min-width: 0; }
.wi-m { display: flex; flex-wrap: wrap; gap: 0 18px; }
.wi-m button, p button { display: inline-flex; align-items: center; gap: 6px; min-height: 44px; padding: 0; border: 0; background: none; color: var(--icon); font-size: 14px; font-weight: 700; }
.wi-m button:disabled { color: #6b7f87; cursor: default; }
p { display: flex; align-items: center; justify-content: space-between; gap: 0 14px; min-height: 44px; margin: -10px 0; font-size: 14px; font-weight: 700; }
p button { text-decoration: underline; }
</style>
