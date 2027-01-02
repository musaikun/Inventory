// 業務の添付にできるファイル（UX-001）。端末（選ぶとき・送る前）と Worker（保存する前）が同じこのファイルを読む
export const TASK_FILES_MAX = 10
export const TASK_FILE_BYTES = 5 * 1024 * 1024
export const DOC_TYPES: readonly string[] = ['jpg', 'jpeg', 'png', 'webp', 'heic', 'pdf', 'txt', 'csv', 'docx', 'xlsx', 'pptx']
/** その場で再生できる音声（User 2027-01-02）。iPhone・Android・PC のどれでも鳴る形だけ */
const AUDIO: Readonly<Record<string, string>> = { m4a: 'audio/mp4', mp3: 'audio/mpeg', aac: 'audio/aac', wav: 'audio/wav' }
export const AUDIO_TYPES: readonly string[] = Object.keys(AUDIO)

const _ext = (name: string): string => /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase() ?? ''
/** 音声なら再生に使う種類、ほかは '' */
export const audioType = (name: string): string => { const x = _ext(name); return Object.hasOwn(AUDIO, x) ? AUDIO[x] ?? '' : '' }
export const isTaskFile = (name: string): boolean => DOC_TYPES.includes(_ext(name)) || !!audioType(name)
