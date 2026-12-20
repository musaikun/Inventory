<script setup lang="ts">
/**
 * 品目リストの取込確認のうち、規格から読んだ入数の候補（D-050④）。
 * 候補として出し、人が確かめる: 使う／使わない・数は直せる。品目へ入れるのは取り込んだあと。
 */
import type { ShownPackHint } from '../composables/useItemImportPreview.js'

defineProps<{
  hints: readonly ShownPackHint[]
  off: Readonly<Record<string, boolean>>   // 品目 → true（使わない）
  unit: (name: string) => string
}>()
const emit = defineEmits<{
  edit: [name: string, key: 'caseSize' | 'count' | 'innerSize', value: string]
  toggle: [name: string]
}>()

function onInput(name: string, key: 'caseSize' | 'count' | 'innerSize', e: Event): void {
  if (e.target instanceof HTMLInputElement) emit('edit', name, key, e.target.value)
}
</script>

<template>
  <section class="pk-sec" aria-label="規格から読んだ入数">
    <h3>規格から入数を読み取りました（{{ hints.length }}品目）</h3>
    <p class="pk-note">合っていれば、そのまま取り込みます。違うものは数を直すか、「使わない」にしてください。読めなかった品目は、在庫の画面でケースで入れるときに訊きます。</p>
    <div v-for="h in hints" :key="h.name" :class="['pk-row', { off: off[h.name] }]">
      <div class="pk-h"><b>{{ h.name }}</b><small>規格「{{ h.text }}」</small></div>
      <div class="pk-v">
        1ケース ＝
        <template v-if="h.inner">
          <input type="number" min="1" :value="h.count" :aria-label="`${h.name}の1ケースの${h.inner.name}の数`" @input="onInput(h.name, 'count', $event)" />{{ h.inner.name }} ×
          <input type="number" min="1" :value="h.innerSize" :aria-label="`${h.name}の1${h.inner.name}の数`" @input="onInput(h.name, 'innerSize', $event)" /> ＝
          <b>{{ h.caseSize }}</b>{{ unit(h.name) }}
        </template>
        <template v-else><input type="number" min="2" :value="h.caseSize" :aria-label="`${h.name}のケース入数`" @input="onInput(h.name, 'caseSize', $event)" />{{ unit(h.name) }}</template>
        <button type="button" class="pk-off" :aria-pressed="!!off[h.name]" @click="emit('toggle', h.name)">{{ off[h.name] ? '使う' : '使わない' }}</button>
      </div>
    </div>
  </section>
</template>

<style scoped>
.pk-sec { display: grid; gap: 8px; margin: 12px 0; padding: 12px; border-radius: 14px; background: #f1f8fa; border: 1px solid #cde3e9; }
.pk-sec h3 { margin: 0; font-size: 14px; font-weight: 900; color: #12303a; }
.pk-note { margin: 0; font-size: 12px; color: #4c6a72; line-height: 1.6; }
.pk-row { display: grid; gap: 4px; padding: 8px 10px; border-radius: 10px; background: #fff; border: 1px solid #d6e6ea; }
.pk-row.off { opacity: .5; }
.pk-h { display: flex; align-items: baseline; gap: 8px; } .pk-h b { font-size: 13.5px; } .pk-h small { font-size: 11px; color: #94a3b8; }
.pk-v { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; font-size: 13px; font-weight: 800; color: #0e7490; }
.pk-v input { width: 56px; min-height: 32px; border: 1.5px solid #cbd5e1; border-radius: 8px; padding: 0 6px; font: inherit; text-align: right; }
.pk-off { margin-left: auto; border: 1.5px solid #d6e6ea; border-radius: 8px; background: #fff; padding: 4px 10px; font: inherit; font-size: 12px; font-weight: 800; color: #4c6a72; cursor: pointer; }
</style>
