// 外から来る名前（品目名・ゲストの名前）をキーにする表。
// 原型を持たない物にするので、constructor・__proto__ のような Object の項目の名前も普通のキーとして読み書きでき、
// 無い名前を「有る」と読まない（BUG-008）。JSON・DO の保存（構造化複製）は普通の物と同じに書き出す

/** 表を原型の無い物へ写す。物でなければ空の表 */
export function ownTable(v?: unknown): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  Object.setPrototypeOf(out, null)
  if (v && typeof v === 'object') Object.assign(out, v)
  return out
}
