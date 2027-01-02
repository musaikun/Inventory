<script setup lang="ts">
/** 業務の登録・編集の担当。「誰でも・自分・人を選ぶ・未定」。人を選ぶを押すと、その下に名前が並ぶ（登録では2人以上も選べる）。自分だけの業務は、ほかの人に見せないこともできる */
import { computed, ref } from 'vue'
import { staffNames } from '../composables/useAuth.js'
import { groupDetails, ownDetails } from '../composables/taskFeatures.js'
import { isMeId } from '../composables/useDeviceId.js'

// none: 未定にできるか。many: 2人以上を選べるか。hide: 「ほかの人に見せない」を出せるか。was: 直す前の担当（一覧にいない人・全員完了の名前を、違う言葉で出さない）
const props = withDefaults(defineProps<{ who: string, none: boolean, was?: { who: string, name: string }, many?: boolean, ids?: readonly string[], hide?: boolean, own?: boolean }>(),
  { was: undefined, many: false, ids: () => [], hide: false, own: false })
const emit = defineEmits<{ who: [v: string], people: [ids: string[]], own: [on: boolean] }>()
const me = computed(() => staffNames.value.find(p => isMeId(p.id))?.id)
const mine = computed(() => (me.value ? `p:${me.value}` : ''))
const people = computed(() => {
  const list = staffNames.value.filter(p => props.many || p.id !== me.value).map(p => ({ id: p.id, name: p.name || '（名前なし）' }))
  const was = props.was
  if (was?.who.startsWith('p:') && was.who !== mine.value && !list.some(x => `p:${x.id}` === was.who)) list.push({ id: was.who.slice(2), name: was.name || '（名前なし）' })
  return list
})
const picked = computed(() => (props.ids.length ? [...props.ids] : props.who.startsWith('p:') ? [props.who.slice(2)] : []))
const choosing = ref(false)   // 「人を選ぶ」を押した（自分だけを選んでいる間も、名前の一覧を閉じない）
const person = computed(() => !props.own && (choosing.value || props.ids.length > 0 || !props.who || (props.who.startsWith('p:') && props.who !== mine.value)))
const kinds = computed(() => [
  { v: 'anyone', label: '誰でも' }, ...(mine.value ? [{ v: mine.value, label: '自分' }] : []), { v: '', label: '人を選ぶ' },
  ...(props.none ? [{ v: 'none', label: '未定' }] : []), ...(props.was?.who === 'all' || props.who === 'all' ? [{ v: 'all', label: '全員' }] : []),
])
const on = (v: string) => (v ? !person.value && props.who === v : person.value)
function pick(v: string) {
  if (on(v)) return
  choosing.value = !v
  emit('who', v)
}
function toggle(id: string) {
  if (!props.many) { emit('who', `p:${id}`); return }
  choosing.value = true
  emit('people', picked.value.includes(id) ? picked.value.filter(x => x !== id) : [...picked.value, id])
}
const all = computed(() => people.value.every(p => picked.value.includes(p.id)))
function toggleAll() { choosing.value = true; emit('people', all.value ? [] : people.value.map(p => p.id)) }
</script>

<template>
  <div :class="['wf-sg', { n4: kinds.length === 4, n2: kinds.length === 2 }]" role="group" aria-label="担当">
    <button v-for="x in kinds" :key="x.v" type="button" :aria-pressed="on(x.v)" @click="pick(x.v)">{{ x.label }}</button>
  </div>
  <template v-if="person">
    <div class="wf-sg n2" role="group" aria-label="担当する人">
      <button v-if="many && people.length > 2" type="button" :aria-pressed="all" @click="toggleAll">全員</button>
      <button v-for="p in people" :key="p.id" type="button" :aria-pressed="picked.includes(p.id)" @click="toggle(p.id)">{{ p.name }}</button>
    </div>
    <small v-if="many">{{ ids.length > 1 ? `選んだ全員が済むと完了です。対象者は登録したあとは変えられません。${groupDetails ? 'サブタスクの✓は1人ずつ付けます' : '時刻・サブタスク・メモは付きません'}` : '2人以上も選べます' }}</small>
  </template>
  <label v-else-if="hide && who === mine" class="wf-tg"><span>ほかの人に見せない<small>{{ own && !ownDetails ? '時刻・サブタスク・メモは付きません' : '自分だけの業務として残します' }}</small></span><input type="checkbox" :checked="own" @change="emit('own', !own)" /></label>
</template>
