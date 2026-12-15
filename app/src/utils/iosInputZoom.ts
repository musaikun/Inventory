// iPhone・iPad の Safari は、文字が16px未満の入力欄に触れると画面ごと拡大する。
// 拡大の禁止（user-scalable=no）は外した（UX-02・指で広げる拡大を許す）。iOS の Safari は maximum-scale を
// 指の拡大には使わず、触れたときの自動の拡大を止めるのにだけ使う。なので iOS のときだけ maximum-scale=1 を足す。
// Android の Chrome は触れても拡大しないので、index.html の viewport のまま（指で広げられる）。

/** iOS（iPadOS は Mac と名乗るので、触れる点の数で見分ける） */
export function isIos(nav: Pick<Navigator, 'userAgent' | 'platform' | 'maxTouchPoints'>): boolean {
  return /iPad|iPhone|iPod/.test(nav.userAgent) || (nav.platform === 'MacIntel' && nav.maxTouchPoints > 1)
}

export function iosViewport(content: string): string {
  return /maximum-scale/.test(content) ? content : `${content}, maximum-scale=1`
}

export function installIosInputZoom(doc: Document = document, nav: Navigator = navigator): void {
  if (!isIos(nav)) return
  const meta = doc.querySelector('meta[name="viewport"]')
  if (meta) meta.setAttribute('content', iosViewport(meta.getAttribute('content') ?? ''))
}
