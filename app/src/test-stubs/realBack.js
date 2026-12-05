// テスト用: 端末の戻る。合成の popstate ではなく、本当に履歴を1つ戻す（nav.js は履歴の並びを読む）。
// 戻った先が読み飛ばす履歴なら nav がもう1つ戻るので、落ち着くまで待つ。
// いちばん下の履歴で戻った（実機ならアプリを離れる）ときは popstate が来ないので、待ちすぎない。
export async function realBack() {
  await new Promise((r) => {
    const t = setTimeout(r, 50)
    window.addEventListener('popstate', () => { clearTimeout(t); r() }, { once: true })
    window.history.back()
  })
  for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r, 0))
}
