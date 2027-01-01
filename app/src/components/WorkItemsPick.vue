<script setup lang="ts">
/** 業務に付けるチェック表。その場で項目を書くか、作ってある表から選ぶ。書いた項目は、ほかの業務でも使える表として残せる */
import { computed, ref } from 'vue'
import LineIcon from './LineIcon.vue'
import ItemsEdit from './ItemsEdit.vue'
import { checklistTemplates, canAddTemplate, type TaskTemplate } from '../composables/useTemplates.js'
import { setItems, type TaskForm } from '../composables/taskFormState'

const props = defineProps<{ form: TaskForm }>()
const { items, itemsName, keepItems } = props.form
const open = ref(false), edit = ref<InstanceType<typeof ItemsEdit> | null>(null)
// 表から選んだあとで項目を変えたら、その表とは別のものになる
const list = computed({ get: () => items.value, set: v => { items.value = v; itemsName.value = '' } })
const sum = computed(() => (items.value.length ? `${itemsName.value ? `${itemsName.value} ` : ''}${items.value.length}項目` : '付ける'))
function pick(t: TaskTemplate) {
  keepItems.value = false
  if (itemsName.value === t.name) setItems(props.form, [], ''); else setItems(props.form, t.data?.items, t.name)
}
defineExpose({ flush: () => edit.value?.add() })
</script>

<template>
  <div class="wi-p">
    <button type="button" class="wi-b" data-row="list" :aria-expanded="open" @click="open = !open"><LineIcon name="list-checks" size="20" /><b>チェック表</b><span>{{ sum }}</span><LineIcon :name="open ? 'up' : 'right'" size="18" /></button>
    <div v-if="open" class="wf-pn">
      <ItemsEdit ref="edit" v-model="list" />
      <label v-if="items.length && !itemsName && canAddTemplate" class="wf-tg">ほかの業務でも使えるように残す<input v-model="keepItems" type="checkbox" /></label>
      <template v-if="checklistTemplates.length">
        <small>作ってある表から</small>
        <div class="wf-sg n2">
          <button v-for="t in checklistTemplates" :key="t.id" type="button" :aria-pressed="itemsName === t.name" @click="pick(t)">{{ t.name }}<br /><small>{{ t.data?.items?.length ?? 0 }}項目</small></button>
        </div>
      </template>
    </div>
  </div>
</template>

<style scoped>
.wi-p { display: grid; gap: 8px; }
.wi-b { display: flex; align-items: center; gap: 10px; min-height: 50px; padding: 0 12px; border: 0; border-radius: 12px; background: #fff; box-shadow: 0 2px 0 #b9c8d6, 0 4px 10px rgba(18,48,58,.12); text-align: left; }
.wi-b :deep(svg) { flex: none; color: var(--icon); }
.wi-b b { flex: none; font-size: 15px; }
.wi-b span { flex: 1; min-width: 0; text-align: right; font-size: 14px; font-weight: 700; color: var(--icon); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
</style>
