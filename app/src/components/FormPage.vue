<script lang="ts">
let gone = -Infinity   // 前の入力のページが外れた時刻。入れ替わりなら、滑らせずにその場で替える
</script>
<script setup lang="ts">
/**
 * 登録・編集・設定のページの枠（共通ルール・User 2027-01-01 → docs/ux/design-principles.md「中身が変わっても、ボタンの位置を動かさない」）。
 * 上から 見出し → 固定の欄（#top）→ 中身（ここだけが替わり、ここだけが流れる）→ 下の帯（#dock と「キャンセル」「登録／保存」）。
 * 中身がどう変わっても、上の欄と下の帯は動かない。知らせ（#msg・err）は帯の上に浮かせ、ほかを押し下げない
 */
import { onBeforeUnmount } from 'vue'
import LineIcon from './LineIcon.vue'

withDefaults(defineProps<{ icon: string, title: string, ok?: string, cancel?: string, disabled?: boolean, busy?: boolean, err?: string, locked?: boolean }>(), { ok: '', cancel: 'キャンセル', err: '' })
const emit = defineEmits<{ close: [], submit: [] }>()
const still = performance.now() - gone < 50
onBeforeUnmount(() => { gone = performance.now() })
</script>

<template>
  <Teleport to="body">
    <form :class="['wf', 'pt-page', { still }]" role="dialog" aria-modal="true" :aria-label="title" @submit.prevent="emit('submit')">
      <header><LineIcon :name="icon" size="21" /><h2>{{ title }}</h2><slot name="head" /></header>
      <div v-if="$slots.top" class="wf-top" :inert="locked || undefined"><slot name="top" /></div>
      <div class="wf-in" :inert="locked || undefined"><slot /></div>
      <div class="wf-dk">
        <div class="wf-msg"><p v-if="err" class="wf-err" role="alert">{{ err }}</p><slot v-else name="msg" /></div>
        <div v-if="$slots.dock" class="wf-ti" :inert="locked || undefined"><slot name="dock" /></div>
        <footer>
          <button type="button" :disabled="busy" @click="emit('close')">{{ cancel }}</button>
          <button v-if="ok" type="submit" class="wf-ok" :disabled="busy || disabled">{{ ok }}</button>
        </footer>
      </div>
    </form>
  </Teleport>
</template>

<style src="./formPage.css"></style>
