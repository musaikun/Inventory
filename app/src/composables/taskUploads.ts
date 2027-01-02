// やることの添付を送る前の確かめと、登録と同時に選んだ添付の送信（UX-001）。
// 添付は端末に保存しない（この画面を開いている間だけ持つ）。Worker の決まりは worker/src/taskFiles.ts
import { computed } from 'vue'
import { shopCode } from './storeShopCode.js'
import { apiFetch } from '../utils/api.js'
import { audioFiles } from './taskFeatures.js'
import { AUDIO_TYPES, DOC_TYPES, TASK_FILE_BYTES, TASK_FILES_MAX } from '../../../shared/taskFiles.js'
import { isPhotoName, stripPhotoMeta, PHOTO_UNREADABLE } from '../../../shared/photoMeta.js'

export { TASK_FILES_MAX }
/** 選べる形。音声は、対応した Worker のときだけ */
const _types = computed(() => (audioFiles.value ? [...DOC_TYPES, ...AUDIO_TYPES] : DOC_TYPES))
export const taskFileAccept = computed(() => _types.value.map(x => `.${x}`).join())
export const taskFileWords = computed(() => (audioFiles.value ? '画像・音声・PDF・文書' : '画像・PDF・文書'))

/** 送れないファイルなら理由。送れるなら '' */
export function taskFileError(file: File): string {
  if (!file.size || file.size > TASK_FILE_BYTES) return '空ではない5MB以内のファイルを選んでください'
  if (!_types.value.some(x => file.name.toLowerCase().endsWith(`.${x}`))) return `${taskFileWords.value}のファイルを選んでください`
  return ''
}

/** 選んだファイルを送れる形にする（写真の位置情報などは端末で取り除く）。送れないなら理由の文 */
export async function readyTaskFile(file: File): Promise<File | string> {
  const why = taskFileError(file)
  if (why || !isPhotoName(file.name)) return why || file
  try {
    const bytes = stripPhotoMeta(new Uint8Array(await file.arrayBuffer()))
    return bytes ? new File([bytes], file.name, { type: file.type }) : PHOTO_UNREADABLE
  } catch { return PHOTO_UNREADABLE }
}

export type FileOwner = '' | 'personal' | 'group' | 'routine'   // なし = 共有の業務
/** 1件ずつ送り、送れなかったものを返す。途中で店が変わったら残りは送らない */
export async function uploadTaskFiles(taskId: string, files: readonly File[], of: FileOwner = ''): Promise<File[]> {
  const code = shopCode.value
  const left: File[] = []
  for (const file of files) {
    if (!code || shopCode.value !== code) { left.push(file); continue }
    const body = new FormData()
    body.append('file', file)
    try { await apiFetch(`/store/${code}/tasks/${encodeURIComponent(taskId)}/files${of ? `?of=${of}` : ''}`, { method: 'POST', body, cache: 'no-store' }) }
    catch { left.push(file) }
  }
  return left
}
