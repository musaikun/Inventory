<script setup lang="ts">
/** チェック表（項目の並び）を作る・直すシート。「何を追加しますか」・チェック表の詳細・業務管理の一覧から開く。形は業務の登録・編集と同じ（SheetForm） */
import { ref } from 'vue'
import SheetForm from './SheetForm.vue'
import ItemsEdit from './ItemsEdit.vue'
import { useEscapeKey } from '../composables/useEscapeKey.js'
import { askConfirm } from '../composables/askConfirm.js'
import { saveChecklistTemplate, TEMPLATE_NAME_MAX, type TaskTemplate } from '../composables/useTemplates.js'
import { newItemId } from '../composables/useChecklists.js'
import { errorText } from '../utils/errorText.js'

// template: 直すもの（無ければ新しく作る）。消すのは詳細の帯から
const props = withDefaults(defineProps<{ template?: TaskTemplate | null }>(), { template: null })
const emit = defineEmits<{ close: [], saved: [t: TaskTemplate] }>()
const id = props.template?.id ?? null
const name = ref(props.template?.name ?? ''), items = ref((props.template?.data?.items ?? []).map(x => ({ id: x.id || newItemId(), text: x.text })))
const list = ref<InstanceType<typeof ItemsEdit> | null>(null), err = ref(''), busy = ref(false)
const key = () => JSON.stringify([name.value, items.value.map(x => x.text)])
const snap = key()
/** 作りかけ・直しかけなら確かめる（外を触っただけで消えないように・User 2026-11-08） */
async function close() {
  if (busy.value) return
  if ((key() !== snap || list.value?.draft.trim()) && !await askConfirm({ title: id ? '変更を保存せずに閉じますか？' : '作りかけのチェック表を捨てて閉じますか？', ok: '捨てて閉じる', cancel: '入力に戻る', danger: true })) return
  emit('close')
}
async function save() {
  if (busy.value) return
  list.value?.add()   // 書きかけの項目も入れる
  busy.value = true; err.value = ''
  try {
    const t = await saveChecklistTemplate(id, name.value, items.value)
    emit('saved', t)
    emit('close')
  } catch (e) { err.value = errorText(e, '保存できませんでした') } finally { busy.value = false }
}
useEscapeKey(() => { void close() })
</script>

<template>
  <SheetForm icon="list-checks" :title="id ? 'チェック表を編集' : 'チェック表を追加'" :ok="id ? '保存' : '登録'" :busy="busy" :disabled="!name.trim() || !(items.length || list?.draft.trim())" :err="err" @close="close" @submit="save">
    <label>チェック表の名前<input v-model="name" type="text" class="wf-t" :maxlength="TEMPLATE_NAME_MAX" placeholder="例&#x3000;閉店チェック" autocomplete="off" enterkeyhint="done" /></label>
    <div class="wf-q">項目<ItemsEdit ref="list" v-model="items" /></div>
  </SheetForm>
</template>
