// 棚卸・発注の画面（components/SessionScreen.vue）へ App が渡す値と関数の受け渡し（TS-001 段階A・User 決定 2026-12-13）。
// 80 個ほどを props・emit で渡すと App に受け渡しだけが残るので、provide/inject でまとめて渡す。
// 中身は App の setup の最後で provideSessionScreen に渡す1つのオブジェクト（名前は App と同じ）
import { provide, inject } from 'vue'

const SESSION_SCREEN = Symbol('sessionScreen')

export function provideSessionScreen(ctx) {
  provide(SESSION_SCREEN, ctx)
}

export function useSessionScreen() {
  const ctx = inject(SESSION_SCREEN, null)
  if (!ctx) throw new Error('SessionScreen は App の provideSessionScreen の下でだけ使う')
  return ctx
}
