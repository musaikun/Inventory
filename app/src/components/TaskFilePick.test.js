// 添付を選ぶ: 写真は付加情報を除いてから持つ。読めない写真は理由を出す
import { it, expect, afterEach } from 'vitest'
import { createApp, h, nextTick, ref } from 'vue'
import TaskFilePick from './TaskFilePick.vue'

let app, host
afterEach(() => { app?.unmount(); host?.remove() })
const PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='), c => c.charCodeAt(0))
const NOTE = new Uint8Array([0, 0, 0, 6, ...new TextEncoder().encode('tEXtGPS\x0035'), 0, 0, 0, 0])

it('まとめて選んでも全部入り、写真の付加情報は除かれる', async () => {
  const files = ref([])
  host = document.body.appendChild(document.createElement('div'))
  app = createApp({ render: () => h(TaskFilePick, { modelValue: files.value, 'onUpdate:modelValue': v => { files.value = v } }) }); app.mount(host)
  const input = host.querySelector('input')
  Object.defineProperty(input, 'files', { value: [
    new File([PNG.slice(0, 33), NOTE, PNG.slice(33)], '写真.png'), new File(['x'], '壊れ.jpg'), new File(['pdf'], '発注書.pdf')] })
  input.dispatchEvent(new Event('change'))
  for (let i = 0; i < 20 && files.value.length < 2; i++) { await new Promise(r => setTimeout(r, 5)); await nextTick() }
  expect(files.value.map(f => f.name)).toEqual(['写真.png', '発注書.pdf'])
  expect(new Uint8Array(await files.value[0].arrayBuffer())).toEqual(PNG)
  expect(host.textContent).toContain('壊れ.jpg：この写真は読み取れませんでした')
})

it('音声は、対応した Worker のときだけ選べる', async () => {
  const { audioFiles } = await import('../composables/taskFeatures.js'), { taskFileError, taskFileAccept, taskFileWords } = await import('../composables/taskUploads.js')
  const voice = new File(['x'], '引き継ぎ.M4A')
  expect([taskFileError(voice), taskFileAccept.value.includes('.m4a')]).toEqual(['画像・PDF・文書のファイルを選んでください', false])
  audioFiles.value = true
  expect([taskFileError(voice), taskFileAccept.value.includes('.m4a'), taskFileWords.value]).toEqual(['', true, '画像・音声・PDF・文書'])
  expect(taskFileError(new File(['x'], '作業.mp4'))).toContain('選んでください')
  audioFiles.value = false
})
