/**
 * アプリの中で訊く確認（User 2026-11-14）。ブラウザ標準の confirm() は、見た目が端末まかせで
 * ボタンが「OK／キャンセル」に固定され、何を押すと何が起きるのかをボタンに書けなかった。
 * 画面は `ConfirmSheet.vue`（App に1つだけ置く）。
 *
 * 標準の confirm() と違い、訊いている間も裏の処理は進む。呼ぶ側は、答えが返ったあとに
 * 前提（セッション・画面）が変わっていないかを確かめてから続けること。
 */
import { ref } from 'vue'

const INPUT_MODES = ['text', 'numeric', 'decimal'] as const
type InputMode = typeof INPUT_MODES[number]
const _mode = (m: unknown): InputMode | undefined => INPUT_MODES.find(x => x === m)

export interface ConfirmOpts { title: string, body?: string, ok?: string, cancel?: string, danger?: boolean, extra?: ExtraChoice }
/** 3つめの選択肢（「一時保存して閉じる」など）。押すと取りやめとして閉じてから run を呼ぶ */
export interface ExtraChoice { label: string, run: () => void }
export interface TextOpts extends ConfirmOpts {
  placeholder?: string, initial?: string, maxLength?: number, allowEmpty?: boolean, validate?: ((v: string) => string) | null
  inputmode?: string   // 文字の欄の鍵盤（text・numeric・decimal）
}
/** 出している確認・お知らせ・文字の問い（シートが読む・書く）。resolve は答えを返す */
export interface ConfirmState {
  title: string, body: string, ok: string, cancel: string, danger: boolean, extra?: ExtraChoice
  input?: boolean, value?: string, error?: string, placeholder?: string, maxLength?: number, allowEmpty?: boolean
  validate?: ((v: string) => string) | null
  inputmode?: InputMode
  resolve: (answer: boolean | string | null) => void
}

export const confirmState = ref<ConfirmState | null>(null)

/**
 * @returns OK なら true。既に別の確認を出している間は false（重ねて訊かない）
 */
export function askConfirm(opts: ConfirmOpts): Promise<boolean> {
  if (confirmState.value) return Promise.resolve(false)
  return new Promise(resolve => {
    confirmState.value = { ok: 'OK', cancel: 'キャンセル', body: '', danger: false, ...opts, resolve: a => resolve(a === true) }
  })
}

/**
 * 短い文字を1つ訊く（標準の prompt() の置き換え）。名前を付ける場面など。
 * `validate` が文を返す間は閉じずに、その文を入力欄の下に出す（標準の prompt は、だめな名前を
 * 入れると閉じてから別のお知らせが出て、入れ直しに最初から開き直す必要があった）。
 * @param {{ title: string, body?: string, placeholder?: string, initial?: string, ok?: string, cancel?: string, maxLength?: number, allowEmpty?: boolean, validate?: (v: string) => string }} opts
 * @returns {Promise<string|null>} 入れた文字（前後の空白は除く）。取りやめ・重ねて訊いた場合は null
 */
export function askText(opts: TextOpts): Promise<string | null> {
  if (confirmState.value) return Promise.resolve(null)
  return new Promise(resolve => {
    confirmState.value = {
      ok: 'OK', cancel: 'キャンセル', body: '', danger: false, placeholder: '', maxLength: 40, validate: null,
      ...opts, inputmode: _mode(opts.inputmode), input: true, value: opts.initial ?? '', error: '', resolve: a => resolve(typeof a === 'string' ? a : null),
    }
  })
}

/** 答えを返して閉じる（シートのボタン・戻る操作・画面の切り替わり） */
export function answerConfirm(ok: unknown): void {
  const s = confirmState.value
  if (!s) return
  if (s.input) {
    // 文字を訊いている: OK は中身を確かめてから。空・だめな名前では閉じない
    let v: string | null = null
    if (ok) {
      v = String(s.value ?? '').trim()
      const err = !v ? (s.allowEmpty ? '' : '入力してください') : (s.validate?.(v) || '')   // allowEmpty: 空で消せる欄（品目の単位など）
      if (err) { s.error = err; return }
    }
    confirmState.value = null
    s.resolve(v)
  } else {
    confirmState.value = null
    s.resolve(!!ok)
  }
  // 待たせていたお知らせがあれば続けて出す
  const next = _notices.shift()
  if (next) _showNotice(next)
}

/** 3つめの選択肢を押した */
export function answerExtra(): void {
  const extra = confirmState.value?.extra
  answerConfirm(false)
  extra?.run()
}

/**
 * 知らせるだけ（標準の alert() の置き換え）。ボタンは「OK」1つ。答えを待たずに呼んでよい。
 * 確認を出している最中なら、それが閉じてから出す（知らせを落とさない）。
 * @param {string | { title: string, body?: string, ok?: string }} msg 文字列なら1行目を題、残りを本文にする
 */
export function notify(msg: string | { title: string, body?: string, ok?: string }): Promise<void> {
  const o = typeof msg === 'string' ? splitMessage(msg) : msg
  return new Promise(resolve => {
    const n: ConfirmState = { ok: 'OK', body: '', ...o, cancel: '', danger: false, resolve: () => resolve() }
    if (confirmState.value) _notices.push(n)
    else _showNotice(n)
  })
}
const _notices: ConfirmState[] = []
function _showNotice(n: ConfirmState) { confirmState.value = n }

/** 「題\n本文…」の形の文を { title, body } に分ける */
export function splitMessage(msg: unknown): { title: string, body: string } {
  const [title = '', ...rest] = String(msg ?? '').split('\n')
  return { title, body: rest.join('\n').replace(/^\n+/, '') }
}
