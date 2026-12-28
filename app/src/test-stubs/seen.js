/** 画面の文字を、線のアイコンも名前で読む（<LineIcon name="right" /> → [right]）。開閉・成功失敗の印を確かめるため */
export function seen(el) {
  if (!el) return undefined
  const c = el.cloneNode(true)
  for (const i of c.querySelectorAll('[data-ic]')) i.replaceWith(`[${i.dataset.ic}]`)
  return c.textContent.replace(/\s+/g, ' ').trim()
}
