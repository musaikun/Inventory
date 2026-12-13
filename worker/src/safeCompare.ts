// 秘密の値（トークン・ハッシュ）を、比べる時間から中身を推測されない形で比べる（Cloudflare の基準 W10）。
// 両方を SHA-256 で同じ長さにしてから全部の byte を比べる（長さの違いでも早く返さない）。
// Workers の crypto.subtle.timingSafeEqual は Node（テスト）に無いので、比べるのは自前のループで行う

/** 同じ長さの byte 列を、途中で止めずに比べる */
export function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  // i は長さの内なので値はある（! で伝える。?? の分岐を足すと比べる時間が値で変わりうる）
  for (let i = 0; i < a.length; i++) diff |= a[i]! ^ b[i]!
  return diff === 0
}

/** 文字列どうしを、時間が一定になる形で比べる。片方でも空・文字列でなければ false */
export async function safeEqualText(a: unknown, b: unknown): Promise<boolean> {
  if (typeof a !== 'string' || typeof b !== 'string' || !a || !b) return false
  const enc = new TextEncoder()
  const [ha, hb] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(a)),
    crypto.subtle.digest('SHA-256', enc.encode(b)),
  ])
  return bytesEqual(new Uint8Array(ha), new Uint8Array(hb))
}
