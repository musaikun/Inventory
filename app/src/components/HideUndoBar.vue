<script setup>
// 直前の非表示を戻す帯（Undo）。App.vue から移した（TS-001 段階A）。
// 非表示は引き切った左スワイプなら確認なしに決まる。速さはそのままにしたいので、
// 確認を足す代わりに**戻り道**を出す。誤って隠しても、指を離した場所のすぐ下で戻せる。
// 出るのは直前の1件だけ（それ以前は「非表示中」の一覧が最後に隠した順で持つ）。
// 親が offer(name) で出す。「元に戻す」で undo(name) を出す。戻すのは親（品目の表示と同期）。見た目は style.css。
import { ref } from 'vue'

const emit = defineEmits(['undo'])

const hideUndo = ref(null)     // { name } 直前に非表示にした品目
const HIDE_UNDO_MS = 9000
let _hideUndoTimer = null
function offer(name) {
  hideUndo.value = { name }
  clearTimeout(_hideUndoTimer)
  _hideUndoTimer = setTimeout(() => { hideUndo.value = null }, HIDE_UNDO_MS)
}
function dismissHideUndo() { clearTimeout(_hideUndoTimer); hideUndo.value = null }
function runHideUndo() {
  const name = hideUndo.value?.name
  dismissHideUndo()
  if (!name) return
  emit('undo', name)
}

defineExpose({ offer })
</script>

<template>
  <Transition name="undo">
    <div v-if="hideUndo" class="undo-bar">
      <span class="undo-msg">「{{ hideUndo.name }}」を一覧から非表示にしました</span>
      <button class="undo-btn" @click="runHideUndo">元に戻す</button>
      <button class="undo-x" aria-label="閉じる" @click="dismissHideUndo">✕</button>
    </div>
  </Transition>
</template>
