<script setup lang="ts">
// 振り分け画面の確認・入力のダイアログ（グループ・分類先の追加・名前の変更・削除・品目の非表示）。
// REF-001 で AxisAssignFocus から分けた。下に置く脇役のボタン（削除など）は slot で渡す。
import { ref, onMounted } from 'vue'

const props = withDefaults(defineProps<{
  title: string
  label?: string
  dialogClass?: string
  sub?: string
  /** 対象の名前（品目名など）を枠で見せる */
  name?: string
  /** 名前を打つ欄を出す（中身は v-model:text） */
  input?: boolean
  /** 開いたら打つ欄へ焦点を移す */
  autofocus?: boolean
  maxlength?: number
  placeholder?: string
  err?: string
  /** 誤りを読み上げさせる（role="alert"） */
  errAlert?: boolean
  cancelLabel: string
  okLabel: string
  okDisabled?: boolean
  danger?: boolean
}>(), {
  label: undefined, dialogClass: '', sub: '', name: '', maxlength: undefined, placeholder: undefined, err: '',
})
const text = defineModel<string>('text', { default: '' })
const emit = defineEmits<{ ok: [], cancel: [], input: [] }>()

const inputEl = ref<HTMLInputElement | null>(null)
onMounted(() => { if (props.autofocus) inputEl.value?.focus() })
</script>

<template>
  <div class="af-dialog-bg pt-fade" @click.self="emit('cancel')">
    <div :class="['af-dialog', 'pt-dialog', dialogClass]" role="dialog" aria-modal="true" :aria-label="label">
      <div class="af-dialog-title">{{ title }}</div>
      <div v-if="sub" class="af-dialog-sub">{{ sub }}</div>
      <div v-if="name" class="af-dialog-name">{{ name }}</div>
      <input
        v-if="input" ref="inputEl" v-model="text" class="af-dialog-input" type="text"
        :maxlength="maxlength" :placeholder="placeholder" @input="emit('input')" @keyup.enter="emit('ok')"
      />
      <div v-if="err" class="af-dialog-err" :role="errAlert ? 'alert' : undefined">{{ err }}</div>
      <div class="af-dialog-acts">
        <button class="af-dialog-cancel" @click="emit('cancel')">{{ cancelLabel }}</button>
        <button :class="['af-dialog-ok', { danger }]" :disabled="okDisabled" @click="emit('ok')">{{ okLabel }}</button>
      </div>
      <slot />
    </div>
  </div>
</template>

<style scoped>
input { user-select: text; -webkit-user-select: text; -webkit-touch-callout: default; }
.af-dialog-bg { position: fixed; inset: 0; z-index: 70; background: rgba(15,23,42,0.45); display: flex; align-items: center; justify-content: center; padding: 22px; }
.af-dialog { width: 100%; max-width: 340px; background: #fff; border-radius: 16px; padding: 20px 18px 16px; box-shadow: 0 14px 40px rgba(0,0,0,0.28); text-align: center; }
.af-dialog-title { font-size: 15px; font-weight: 800; color: #12303a; }
.af-dialog-sub { margin-top: 8px; font-size: 12px; color: #4c6a72; }
.af-dialog-name { font-size: 14px; font-weight: 700; color: #3d5a62; background: #edf5f7; border-radius: 8px; padding: 8px 12px; margin: 12px 0 0; word-break: break-all; }
.af-dialog-input { width: 100%; box-sizing: border-box; margin-top: 14px; border: 1.5px solid var(--primary-border, #c5c9c7); border-radius: 12px; padding: 13px 14px; font-size: 15px; }
.af-dialog-err { margin-top: 8px; font-size: 12px; font-weight: 700; color: #dc2626; }
.af-dialog-acts { display: flex; gap: 10px; margin-top: 16px; }
.af-dialog-acts button { flex: 1; border-radius: 10px; font-size: 14px; font-weight: 800; padding: 12px; cursor: pointer; }
.af-dialog-cancel { border: 1px solid #d6e6ea; background: #fff; color: #4c6a72; }
.af-dialog-ok { border: none; background: var(--accent); color: var(--on-accent); }
.af-dialog-ok.danger { background: #dc2626; }
.af-dialog-ok:disabled { background: #bfd6dc; cursor: not-allowed; }
.af-dialog-ok:active:not(:disabled), .af-dialog-cancel:active { transform: scale(.98); }
/* 主な2つの下に置く脇役（削除など）。同じ並びに入れると重さが同じに見えてしまう */
:slotted(.af-dialog-sub-act) { display: block; width: 100%; margin-top: 4px; border: none; background: none;
  color: #dc2626; font-size: 12.5px; font-weight: 700; padding: 11px 4px 2px; cursor: pointer; }
</style>
