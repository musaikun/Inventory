<script setup lang="ts">
// 長押しでまとめて の画面（InventoryTable から分けた → REF-001）。
// 先に何をするか選ぶシート → 品目を押して選ぶ間の下の帯。状態は useBulkPick.ts が持つ。
import { BULK, type BulkAction, type BulkPicking } from '../composables/useBulkPick.js'

defineProps<{
  /** 長押しした品目（操作を選ぶシートを出している） */
  menuItem: string | null
  /** 選んでいる最中 */
  picking: BulkPicking | null
  /** 決めるボタンの文言（「を 0 にする」など） */
  verb: string
}>()
const emit = defineEmits<{
  pick: [action: BulkAction]
  'close-menu': []
  cancel: []
  run: []
}>()
</script>

<template>
  <Teleport to="body">
    <div v-if="menuItem" class="modal-overlay pt-fade" @click.self="emit('close-menu')">
      <div class="modal-sheet bk-sheet" role="dialog" aria-modal="true" aria-label="まとめて">
        <div class="sheet-handle"></div>
        <div class="bk-h"><b>まとめて</b><small>「{{ menuItem }}」と、このあと選ぶ品目に</small></div>
        <button v-for="a in BULK" :key="a.k" type="button" class="bk-b" @click="emit('pick', a.k)">{{ a.label }}</button>
        <button type="button" class="bk-cancel" @click="emit('close-menu')">やめる</button>
      </div>
    </div>
    <div v-if="picking" class="bk-bar" role="region" aria-label="まとめて選ぶ">
      <span class="bk-tip">品目を押して選ぶ</span>
      <div class="bk-acts">
        <button type="button" class="bk-x" @click="emit('cancel')">やめる</button>
        <button type="button" class="bk-go" :disabled="!picking.picked.size" @click="emit('run')">{{ picking.picked.size }}品目{{ verb }}</button>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.bk-sheet { display: grid; gap: 8px; }
.bk-h { display: grid; gap: 2px; margin: 2px 0 6px; }
.bk-h b { font-size: 16px; color: #12303a; }
.bk-h small { font-size: 12px; color: #4c6a72; }
.bk-b { min-height: 50px; border: 1.5px solid #d6e6ea; border-radius: 12px; background: #fff; font: inherit; font-size: 15px; font-weight: 800; color: #12303a; cursor: pointer; }
.bk-b:active { background: #f2f3f2; }
.bk-cancel { min-height: 44px; border: none; background: none; font: inherit; font-size: 14px; font-weight: 700; color: #4c6a72; cursor: pointer; }
.bk-bar { position: fixed; left: 0; right: 0; bottom: 0; z-index: 90; display: grid; gap: 6px; padding: 10px 14px calc(10px + env(safe-area-inset-bottom, 0px)); background: #fff; border-top: 1px solid #d6e6ea; box-shadow: 0 -6px 18px rgba(0,0,0,.08); animation: pt-up var(--pt-dur, .26s) var(--pt-ease, ease); }
.bk-tip { font-size: 12px; font-weight: 700; color: #4c6a72; text-align: center; }
.bk-acts { display: flex; gap: 8px; }
.bk-x { flex: none; min-height: 50px; padding: 0 16px; border: none; border-radius: 12px; background: #eef4f6; color: #3d545d; font: inherit; font-size: 15px; font-weight: 800; cursor: pointer; }
.bk-go { flex: 1; min-height: 50px; border: none; border-radius: 12px; background: var(--accent); color: var(--on-accent); font: inherit; font-size: 15px; font-weight: 800; cursor: pointer; }
.bk-go:disabled { opacity: .45; cursor: default; }
</style>
