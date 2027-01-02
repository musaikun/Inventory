<script setup lang="ts">
/** 登録と同時に付ける添付を選ぶ（送るのは登録の後・taskUploads.ts） */
import { nextTick, ref } from 'vue'
import { TASK_FILES_MAX, taskFileAccept, taskFileWords, readyTaskFile } from '../composables/taskUploads.js'

const files = defineModel<File[]>({ required: true })
const error = ref('')
async function pick(e: Event) {
  const input = e.target
  if (!(input instanceof HTMLInputElement)) return
  error.value = ''
  const picked = [...input.files ?? []]
  input.value = ''
  for (const f of picked) {
    const ready = await readyTaskFile(f)
    const r = files.value.length >= TASK_FILES_MAX ? `添付は${TASK_FILES_MAX}件までです` : ready
    if (typeof r === 'string') { error.value = `${f.name}：${r}`; continue }
    files.value = [...files.value, r]
    await nextTick()   // 親が受け取ってから次を足す
  }
}
</script>

<template>
  <div class="fp">
    <label v-if="files.length < TASK_FILES_MAX">添付（{{ taskFileWords }}、各5MBまで）
      <input type="file" multiple :accept="taskFileAccept" @change="pick" />
    </label>
    <div v-for="(f, i) in files" :key="i" class="one">
      <span>{{ f.name }}</span>
      <button type="button" :aria-label="`${f.name}を外す`" @click="files = files.filter((_, n) => n !== i)">外す</button>
    </div>
    <small v-if="error" role="alert">{{ error }}</small>
  </div>
</template>

<style scoped>
.fp, label { display: grid; gap: 6px; min-width: 0; }
input { display: block; max-width: 100%; font-size: 14px; }
input::file-selector-button { background: #f4f5f4; border: 0; border-radius: 10px; min-height: 44px; padding: 0 12px; color: #272827; font: inherit; }
.one { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.one span { min-width: 0; overflow-wrap: anywhere; }
.one button { flex: none; min-height: 44px; border: 0; background: none; color: #a43a35; font: inherit; }
small { color: #a43a35; font-size: 13px; }
</style>
