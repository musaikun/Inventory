<script setup lang="ts">
/**
 * カレンダーの日の1行（DayTimeline）。形はホームと同じ: 名前 → 種類・時刻・担当の1行 → メモ、右に○か ›。線で区切り、カードにしない（UX-001）。
 * ○は押したその場で済み・取り消しにできる行だけ。できない行は › で中身を開く（User 2026-12-25）。済んでいて戻せない行は、押せない緑の印
 */
import { computed } from 'vue'
import LineIcon from './LineIcon.vue'
import type { TlRow } from '../services/dayTimeline.js'

const props = defineProps<{ x: TlRow, tap: boolean }>()
const emit = defineEmits<{ open: [], check: [] }>()
const work = computed(() => props.x.ref.type === 'task' || props.x.ref.type === 'list')
const can = computed(() => props.tap && work.value && props.x.state !== 'plan' && !props.x.event)
const done = computed(() => work.value && props.x.state === 'done')
// 棚卸は結果を開ける。発注・入出庫の記録は、ここに出ているものが全部
const opens = computed(() => props.x.ref.type !== 'record' || props.x.ref.rec.kind === 'stock')
const sub = computed(() => [props.x.kind === 'タスク' || ['record', 'live'].includes(props.x.ref.type) ? '' : props.x.kind, props.x.sub].filter(Boolean).join(' ・ '))
</script>

<template>
  <component :is="opens ? 'button' : 'div'" :type="opens ? 'button' : undefined" :class="['dt-ct', { done }]" @click="opens && emit('open')">
    <b>{{ x.title }}</b>
    <small v-if="sub || x.state === 'missed'"><em v-if="x.state === 'missed'">やり残し</em>{{ sub }}</small>
    <small v-if="x.note" :class="x.event ? '' : 'dt-note'">{{ x.note }}</small>
    <small v-if="x.during" class="dt-during">{{ x.during }}</small>
  </component>
  <button v-if="can" type="button" :class="['dt-dot', { done }]" :aria-label="`${x.title}${done ? 'の済みを戻す' : 'を済みにする'}`" @click="emit('check')"><i><LineIcon name="check" size="13" stroke="3.2" /></i></button>
  <span v-else-if="done" class="dt-dot done" role="img" aria-label="済み"><i><LineIcon name="check" size="13" stroke="3.2" /></i></span>
  <span v-else-if="opens" class="dt-to" aria-hidden="true" @click="emit('open')"><LineIcon name="right" /></span>
</template>

<style scoped>
.dt-ct { flex: 1; min-width: 0; display: grid; align-content: center; gap: 1px; min-height: 52px; padding: 5px 0; border: 0; background: none; color: var(--text); font: inherit; text-align: left; }
button { cursor: pointer; } button.dt-ct:active { background: #dfeaee; }
b { font-size: 15px; font-weight: 700; line-height: 1.4; overflow-wrap: anywhere; }
.done b { color: #526570; text-decoration: line-through; }
small { font-size: 13px; line-height: 1.4; color: #3f5a62; overflow-wrap: anywhere; }
em { margin-right: 6px; font-style: normal; font-weight: 700; color: #b42318; }
.dt-note { display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; white-space: pre-wrap; }
.dt-dot { flex: none; display: grid; place-items: center; width: 44px; height: 48px; margin-right: -10px; padding: 0; border: 0; background: none; }
.dt-dot i { display: grid; place-items: center; width: 24px; height: 24px; box-sizing: border-box; border: 1.75px solid #7f9aa3; border-radius: 50%; background: #fff; color: transparent; }
.dt-dot.done i { border-color: #15803d; background: #15803d; color: #fff; }
.dt-to { flex: none; display: grid; place-items: center; width: 24px; height: 48px; color: #6f868e; cursor: pointer; }
</style>
