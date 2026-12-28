<script setup lang="ts">
import LineIcon from './LineIcon.vue'
import { computed } from 'vue'
const props = defineProps({
  integer: { type: Boolean, default: false }, // true=小数点キーを無効化（発注数など整数入力）
})
const emit = defineEmits(['digit', 'dot', 'backspace', 'clear'])

// 整数モードでは小数点キーを空欄（無効）にする。レイアウトは崩さない。
const rows = computed(() => [
  ['7', '8', '9'],
  ['4', '5', '6'],
  ['1', '2', '3'],
  ['C', props.integer ? '' : '.', '0', '⌫'],
])

function press(key: string) {
  if      (key === '')  return                // 整数モードの小数点跡地（無効）
  else if (key === '⌫') emit('backspace')
  else if (key === 'C') emit('clear')
  else if (key === '.') emit('dot')
  else                  emit('digit', key)
}
</script>

<template>
  <div class="numpad">
    <div v-for="(row, ri) in rows" :key="ri" class="numpad-row">
      <button
        v-for="(key, ki) in row"
        :key="ki"
        :class="['numpad-btn', { 'is-del': key === '⌫', 'is-dot': key === '.', 'is-clear': key === 'C', 'is-blank': key === '' }]"
        :disabled="key === ''"
        type="button"
        :aria-label="key === '⌫' ? '1文字消す' : undefined"
        @click="press(key)"
      ><LineIcon v-if="key === '⌫'" name="delete" /><template v-else>{{ key }}</template></button>
    </div>
  </div>
</template>

<style scoped>
.numpad {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin: 8px 0 4px;
}

.numpad-row {
  display: flex;
  gap: 6px;
}

.numpad-btn {
  flex: 1;
  height: 54px;
  font-size: 22px;
  font-weight: 600;
  border: 1.5px solid var(--border);
  border-radius: 12px;
  background: #f6fafb;
  color: var(--text);
  cursor: pointer;
  transition: background 0.1s, transform 0.08s;
  display: flex;
  align-items: center;
  justify-content: center;
  -webkit-tap-highlight-color: transparent;
  user-select: none;
}

.numpad-btn:active {
  background: #d6e6ea;
  transform: scale(0.95);
}

.is-del {
  background: #fef2f2;
  color: var(--danger);
  border-color: #fecaca;
  font-size: 20px;
}

.is-clear {
  background: #fff7ed;
  color: #d97706;
  border-color: #fed7aa;
  font-size: 16px;
  font-weight: 800;
  letter-spacing: 0.02em;
}

.is-dot {
  font-size: 28px;
  font-weight: 800;
  line-height: 1;
}

.is-blank {
  background: transparent;
  border-color: transparent;
  cursor: default;
}
.is-blank:active { background: transparent; transform: none; }
</style>
