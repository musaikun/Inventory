<script setup lang="ts">
import { useLayerWhile } from '../composables/useEscapeKey.js'
import { nextTick, ref } from 'vue'
import { TASK_ORDERS } from '../services/homeToday.js'
import { HOME_FILTERS, MINE } from '../services/homeFilter.js'
/** ホームの「表示」: 絞り込みと、今日のタスクの並び順（以前の「並び替え」・User 2026-12-26） */
const props = defineProps<{ filter: number; task: number; counts: readonly number[]; solo?:boolean }>()
const emit = defineEmits<{ choose: [group: number, value: number] }>()
const groups = [
  { title: '絞り込み', note: '翌日には「すべて」に戻ります', options: HOME_FILTERS },
  { title: 'タスクの並び順', note: '', options: TASK_ORDERS },
]
// 一人の店では担当の区別を出さない
const off = (g:number, i:number) => !!props.solo && (g ? i===1 || i===4 : i===MINE)
const open = ref(false)
const trigger = ref<HTMLButtonElement>()
const panel = ref<HTMLElement>()
const hover = ref('')
let start: {x:number; y:number; id:number} | null = null
let slid = false   // 滑らせて離したか
let lifted = 0   // 離した時刻。離した位置（＝開いたメニューの幕）へ直後に届く click では閉じない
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
  slid = Math.hypot(e.clientX-start.x,e.clientY-start.y)>12
  if (hover.value) {
    const [g=0,i=0] = hover.value.split('-').map(Number)
    choose(g,i)
  } else if (slid) close()
  start=null
  lifted=Date.now()
}
// 押して離しただけなら開いたまま（選ぶか、外を押すまで）。押したまま滑らせて離すと、その場で選ぶ
function cancel() { start=null; hover.value='' }
// 押して離しただけのときだけ、離した位置へ届く click を止める。滑らせた後は click が来ないので触らない
function touchEnd(e:TouchEvent) { if (!slid && e.cancelable) e.preventDefault() }
function outside() { if (Date.now()-lifted>450) close() }
function keyboard() {
  open.value=true
  void nextTick(()=>panel.value?.querySelector('button')?.focus())
}
</script>
<template>
  <div class="order" @keydown.esc.stop="close">
    <button ref="trigger" type="button" :class="['trigger', { on: filter }]" :aria-label="filter ? `表示（${HOME_FILTERS[filter]}）` : '表示'" :aria-expanded="open"
      @pointerdown="down" @pointermove="move" @pointerup="up" @pointercancel="cancel" @touchmove.prevent @touchend="touchEnd" @contextmenu.prevent @click="!$event.detail && keyboard()">
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M7 12h10M10 17h4" /></svg>表示
    </button>
    <div v-if="open" class="shade" @click.self="outside">
      <section ref="panel" aria-label="表示">
        <p>押して選択・押したまま滑らせて選択</p>
        <div v-for="(group,g) in groups" :key="group.title">
          <b>{{ group.title }}</b>
          <div class="choices">
            <button v-for="(label,i) in group.options" v-show="!off(g,i)" :key="label" type="button"
              :aria-pressed="(g ? props.task : props.filter) === i" :data-order="g+'-'+i"
              :class="{hover:hover===g+'-'+i}" @click="choose(g,i)">{{ label }}<span v-if="!g">{{ counts[i] ?? 0 }}</span></button>
          </div>
          <small v-if="group.note">{{ group.note }}</small>
        </div>
      </section>
    </div>
  </div>
</template>
<style scoped>
/* .trigger に touch-action:none は付けない。勢いよく払った直後の「＋」のタップを Chrome が1回無視する。スクロールは touchmove で止める */
button{font:inherit;font-size:14px;font-weight:700;color:#155b6c;background:#edf6f8;border:0;border-radius:12px;min-height:44px;cursor:pointer}
.trigger{display:grid;place-content:center;justify-items:center;height:56px;width:56px;padding:0;border-radius:16px;font-size:12px;background:white;box-shadow:0 6px 18px #06222b47;user-select:none;-webkit-touch-callout:none}
.trigger.on{background:#0e7490;color:#fff}
.shade{position:fixed;inset:0;background:#092c3e55;display:flex;align-items:flex-end;justify-content:center;padding:10px 10px calc(84px + env(safe-area-inset-bottom));z-index:4}
section{background:#fff;color:#183644;padding:16px;border-radius:20px;width:min(100%,380px);max-height:100%;overflow:auto;font-size:14px;display:grid;gap:14px;box-sizing:border-box}
section p{margin:0;text-align:center;font-size:12.5px;font-weight:700;color:#0b647c}
.choices{display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-top:8px}
.choices button{display:flex;align-items:center;gap:6px;padding:0 12px;text-align:left}
.choices span{margin-left:auto;font-weight:600;font-variant-numeric:tabular-nums}
small{display:block;margin-top:6px;font-size:12.5px;color:#3f5a62}
button[aria-pressed=true]{background:#076779;color:white}
.hover{outline:3px solid #0cb2bf;outline-offset:-3px}
</style>
