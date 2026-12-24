<script setup lang="ts">
import { useLayerWhile } from '../composables/useEscapeKey.js'
import { nextTick, ref } from 'vue'
import { TASK_ORDERS } from '../services/homeToday.js'
const props = defineProps<{ section: number; task: number; solo?:boolean }>()
const emit = defineEmits<{ choose: [group: number, value: number] }>()
const groups = [
  { title: 'ホームの表示順', options: ['標準','タスク優先','ルーティン優先','進行中優先'] },
  { title: '今日のタスク', options: TASK_ORDERS },
]
const open = ref(false)
const trigger = ref<HTMLButtonElement>()
const panel = ref<HTMLElement>()
const hover = ref('')
let start: {x:number; y:number; id:number} | null = null
function close() {
  start = null
  hover.value = ''
  open.value = false
  trigger.value?.focus({preventScroll:true})
}
useLayerWhile(() => open.value, close)
function choose(g:number, i:number) {
  emit('choose', g, i)
  close()
}
function down(e:PointerEvent) {
  if (!e.isPrimary || e.button !== 0) return
  start = {x:e.clientX,y:e.clientY,id:e.pointerId}
  trigger.value?.setPointerCapture(e.pointerId)
  open.value = true
}
function move(e:PointerEvent) {
  if (!start || e.pointerId !== start.id) return
  const el = document.elementFromPoint(e.clientX,e.clientY)?.closest<HTMLElement>('[data-order]')
  hover.value = el && panel.value?.contains(el) ? el.dataset.order || '' : ''
}
function up(e:PointerEvent) {
  if (!start || e.pointerId !== start.id) return
  move(e)
  if (hover.value) {
    const [g=0,i=0] = hover.value.split('-').map(Number)
    choose(g,i)
  } else if (Math.hypot(e.clientX-start.x,e.clientY-start.y)>12) close()
  start=null
}
function keyboard() {
  open.value=true
  void nextTick(()=>panel.value?.querySelector('button')?.focus())
}
</script>
<template>
  <div class="order" @keydown.esc.stop="close">
    <button ref="trigger" type="button" class="trigger" aria-label="並び替え" :aria-expanded="open"
      @pointerdown="down" @pointermove="move" @pointerup="up" @pointercancel="close" @click="!$event.detail && keyboard()">
      <span aria-hidden="true">↑↓</span>並び替え
    </button>
    <div v-if="open" class="shade" @click.self="close">
      <section ref="panel" aria-label="並び替え">
        <div v-for="(group,g) in groups" :key="group.title">
          <b>{{ group.title }}</b>
          <div class="choices">
            <button v-for="(label,i) in group.options" v-show="!(solo && g===1 && (i===1 || i===4))" :key="label" type="button"
              :aria-pressed="(g ? props.task : props.section) === i" :data-order="g+'-'+i"
              :class="{hover:hover===g+'-'+i}" @click="choose(g,i)">{{ label }}</button>
          </div>
        </div>
      </section>
    </div>
  </div>
</template>
<style scoped>
button{font:inherit;font-size:14px;font-weight:700;color:#155b6c;background:#edf6f8;border:0;border-radius:12px;min-height:44px;cursor:pointer}
.trigger{display:grid;place-content:center;height:50px;width:56px;font-size:12px;background:white;box-shadow:0 4px 14px #06222b26;touch-action:none;user-select:none;-webkit-touch-callout:none}
.trigger span{font-size:18px}
.shade{position:fixed;inset:0;background:#092c3e55;display:flex;align-items:flex-end;justify-content:center;padding:10px 10px calc(84px + env(safe-area-inset-bottom));z-index:4}
section{background:#fff;color:#183644;padding:16px;border-radius:20px;width:min(100%,380px);max-height:100%;overflow:auto;font-size:14px}
.choices{display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-top:8px}
section>div+div{margin-top:16px}
button[aria-pressed=true]{background:#076779;color:white}
.hover{outline:3px solid #0cb2bf;outline-offset:-3px}
</style>
