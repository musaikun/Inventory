<script setup lang="ts">
/** 詳細の中の項目の並び（チェック表の項目・業務の一覧）。○のある行は押して付け外し、› のある行は開く。ホームの行と同じ見た目 */
import LineIcon from './LineIcon.vue'

export interface WorkItem { id: string, text: string, sub?: string, state?: 'done' | 'skip' | '', go?: boolean, tick?: boolean, /** 赤で先に出す（遅れ・抜け） */ warn?: string, note?: string, /** 右の押すボタン（元に戻す） */ act?: string }
defineProps<{ title?: string, label?: string, count?: string, items: readonly WorkItem[], none?: string, skippable?: boolean, busy?: boolean }>()
const emit = defineEmits<{ pick: [id: string], skip: [id: string], act: [id: string] }>()
</script>

<template>
  <section class="wp-sec" :aria-label="title || label">
    <h3 v-if="title">{{ title }}<small v-if="count">{{ count }}</small></h3>
    <div v-for="it in items" :key="it.id" class="wi" :data-id="it.id">
      <component :is="it.tick || it.go ? 'button' : 'div'" :type="it.tick || it.go ? 'button' : undefined" :class="['wi-n', it.state]" :aria-pressed="it.tick ? !!it.state : undefined" @click="(it.tick || it.go) && emit('pick', it.id)">
        <span><b>{{ it.text }}</b><small v-if="it.warn || it.sub"><em v-if="it.warn">{{ it.warn }}</em>{{ it.sub }}</small><small v-if="it.note" class="wi-m">{{ it.note }}</small></span>
        <i v-if="it.tick || it.state" :class="['wi-c', it.state]" aria-hidden="true"><LineIcon :name="it.state === 'skip' ? 'minus' : 'check'" size="13" stroke="3.2" /></i>
        <i v-else-if="it.go" class="wi-go" aria-hidden="true"><LineIcon name="right" /></i>
      </component>
      <button v-if="it.tick && !it.state && skippable" type="button" class="wi-s" :aria-label="`${it.text}を今日はなしにする`" @click="emit('skip', it.id)">なし</button>
      <button v-if="it.act" type="button" class="wi-a" :disabled="busy" @click="emit('act', it.id)">{{ it.act }}</button>
    </div>
    <p v-if="!items.length && none">{{ none }}</p>
  </section>
</template>

<style scoped>
h3 small { font-size: 14px; font-weight: 700; font-variant-numeric: tabular-nums; }
.wi { display: flex; align-items: center; border-bottom: 1px solid #cfdde2; }
.wi-n { flex: 1; min-width: 0; display: flex; align-items: center; gap: 10px; min-height: 52px; padding: 4px 0; border: 0; background: none; color: inherit; font: inherit; text-align: left; }
.wi-n::before { content: ''; flex: none; width: 7px; height: 7px; border-radius: 50%; background: var(--icon); }
button.wi-n { cursor: pointer; } button.wi-n:active { background: #dfeaee; }
.wi-n > span { flex: 1; min-width: 0; display: grid; overflow-wrap: anywhere; }
.wi-n b { font-size: 15px; font-weight: 700; line-height: 1.4; }
.wi-n small { font-size: 13px; line-height: 1.4; color: #3f5a62; }
.wi-n em { margin-right: 6px; font-style: normal; font-weight: 700; color: #b42318; }
.wi-m { white-space: pre-line; }
.wi-n.done b { text-decoration: line-through; color: #526570; }
.wi-c { flex: none; display: grid; place-items: center; width: 24px; height: 24px; box-sizing: border-box; border: 1.75px solid #7f9aa3; border-radius: 50%; background: #fff; color: transparent; }
.wi-c.done { border-color: #15803d; background: #15803d; color: #fff; }
.wi-c.skip { border-color: #7f9aa3; background: #7f9aa3; color: #fff; }
.wi-go { flex: none; display: grid; place-items: center; width: 24px; color: #6f868e; }
.wi-s { flex: none; min-width: 48px; min-height: 48px; margin-left: 6px; border: 0; background: none; color: #3f5a62; font: inherit; font-size: 13px; cursor: pointer; }
.wi-a { flex: none; min-height: 44px; padding: 0 4px; border: 0; background: none; color: var(--icon); font: inherit; font-size: 14px; font-weight: 700; cursor: pointer; }
.wi-a:disabled { opacity: .5; }
p { margin: 0; padding: 14px 0; font-size: 14px; color: #3f5a62; }
</style>
