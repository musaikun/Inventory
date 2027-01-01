<script setup lang="ts">
/** 業務の登録・編集の担当。「誰でも・自分・人を選ぶ・未定」。人を選ぶを押すと、その下に名前が並ぶ */
import { computed } from 'vue'
import { staffNames } from '../composables/useAuth.js'
import { isMeId } from '../composables/useDeviceId.js'

// none: 未定にできるか。was: 直す前の担当（一覧にいない人・全員完了の名前を、違う言葉で出さない）
const props = defineProps<{ none: boolean, was?: { who: string, name: string } }>()
const who = defineModel<string>({ required: true })
const me = computed(() => staffNames.value.find(p => isMeId(p.id))?.id)
const mine = computed(() => (me.value ? `p:${me.value}` : ''))
const others = computed(() => {
  const list = staffNames.value.filter(p => p.id !== me.value).map(p => ({ v: `p:${p.id}`, name: p.name || '（名前なし）' }))
  const was = props.was
  if (was?.who.startsWith('p:') && was.who !== mine.value && !list.some(x => x.v === was.who)) list.push({ v: was.who, name: was.name || '（名前なし）' })
  return list
})
const person = computed(() => !who.value || (who.value.startsWith('p:') && who.value !== mine.value))
const kinds = computed(() => [
  { v: 'anyone', label: '誰でも' }, ...(mine.value ? [{ v: mine.value, label: '自分' }] : []), { v: '', label: '人を選ぶ' },
  ...(props.none ? [{ v: 'none', label: '未定' }] : []), ...(props.was?.who === 'all' || who.value === 'all' ? [{ v: 'all', label: '全員' }] : []),
])
const on = (v: string) => (v ? who.value === v : person.value)
</script>

<template>
  <div class="wf-q">担当
    <div :class="['wf-sg', { n4: kinds.length === 4, n2: kinds.length === 2 }]" role="group" aria-label="担当">
      <button v-for="x in kinds" :key="x.v" type="button" :aria-pressed="on(x.v)" @click="on(x.v) || (who = x.v)">{{ x.label }}</button>
    </div>
    <div v-if="person" class="wf-pn"><div class="wf-sg n2" role="group" aria-label="担当する人">
      <button v-for="p in others" :key="p.v" type="button" :aria-pressed="who === p.v" @click="who = p.v">{{ p.name }}</button>
    </div></div>
  </div>
</template>
