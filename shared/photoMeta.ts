// 写真の付加情報（位置情報・撮影日時・機種など）を、画質を変えずに取り除く（UX-001・User 2026-12-25）。
// 端末（送る前）と Worker（保存する前）が同じこのファイルを読む。純関数。
// 残すのは表示に要るものだけ（色・透過と、JPEG・HEIC の向き。スマホの写真は JPEG か HEIC）。写真として読めなければ null（消せたと言えないので、受け付けない）。

const PHOTO = /\.(?:jpe?g|png|webp|heic)$/i
export const isPhotoName = (name: string): boolean => PHOTO.test(name)
export const PHOTO_UNREADABLE = 'この写真は読み取れませんでした。スクリーンショットなど、別の形で保存したものを選んでください'

type Bytes = Uint8Array<ArrayBuffer>
const u16 = (b: Bytes, i: number) => ((b[i] ?? 0) << 8) | (b[i + 1] ?? 0)
const u32 = (b: Bytes, i: number) => u16(b, i) * 65536 + u16(b, i + 2)
const le32 = (b: Bytes, i: number) => (b[i] ?? 0) + (b[i + 1] ?? 0) * 256 + (b[i + 2] ?? 0) * 65536 + (b[i + 3] ?? 0) * 16777216
const ascii = (b: Bytes, i: number, n: number) => String.fromCharCode(...b.subarray(i, i + n))

function join(parts: readonly Bytes[]): Bytes {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) { out.set(p, at); at += p.length }
  return out
}

/** Exif の向き（1〜8）。無ければ 1。t は TIFF の先頭 */
function orientation(b: Bytes, t: number, end: number): number {
  const little = ascii(b, t, 2) === 'II'
  const r16 = (i: number) => (little ? (b[i] ?? 0) + (b[i + 1] ?? 0) * 256 : u16(b, i))
  const ifd = t + (little ? le32(b, t + 4) : u32(b, t + 4))
  for (let k = 0, n = ifd + 2 <= end ? r16(ifd) : 0; k < n; k++) {
    const e = ifd + 2 + k * 12
    if (e + 12 > end) return 1
    if (r16(e) === 0x0112) { const v = r16(e + 8); return v >= 1 && v <= 8 ? v : 1 }
  }
  return 1
}
/** 向きだけを持つ Exif（APP1） */
const orientationSegment = (v: number): Bytes => new Uint8Array([
  0xff, 0xe1, 0, 34, 0x45, 0x78, 0x69, 0x66, 0, 0, 0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 1, 0x12, 0, 3, 0, 0, 0, 1, 0, v, 0, 0, 0, 0, 0, 0])

/** 残すマーカー: 注釈（FE）は捨て、APPn は JFIF・色（ICC）・Adobe だけ。それ以外のマーカーは残す */
function keepJpegSegment(b: Bytes, i: number, m: number): boolean {
  if (m === 0xfe) return false
  if (m < 0xe0 || m > 0xef) return true
  return m === 0xe0 && ascii(b, i + 4, 4) === 'JFIF' || m === 0xe2 && ascii(b, i + 4, 11) === 'ICC_PROFILE' || m === 0xee && ascii(b, i + 4, 5) === 'Adobe'
}
/** 画素の並びの終わり（次のマーカーの位置）。0xFF の次が 00・D0〜D7 なら続き。見つからなければ -1 */
function scanEnd(b: Bytes, i: number): number {
  const goesOn = (n: number) => { const c = b[n + 1] ?? 0; return b[n + 1] === 0 || (c >= 0xd0 && c <= 0xd7) }
  let next = b.indexOf(0xff, i)
  while (next >= 0 && goesOn(next)) next = b.indexOf(0xff, next + 2)
  return next
}
/** 画像の終わり（EOI）より後ろは捨てる（連写・HDR 用の2枚目や動画が、位置情報を持ったまま付いていることがある） */
function jpeg(b: Bytes): Bytes | null {
  const parts: Bytes[] = []
  let i = 2, turn = 1, scanned = false
  while (i < b.length) {
    if (b[i] !== 0xff) return null
    while (b[i + 1] === 0xff) i++
    const m = b[i + 1]
    if (m === undefined) return null
    if (m === 0xd9) {
      if (!scanned) return null
      parts.push(b.subarray(i, i + 2))
      return join([b.subarray(0, 2), ...(turn > 1 ? [orientationSegment(turn)] : []), ...parts])
    }
    const end = i + 2 + u16(b, i + 2)
    if (end < i + 4 || end > b.length) return null
    if (m === 0xe1 && ascii(b, i + 4, 4) === 'Exif') turn = orientation(b, i + 10, end)
    if (keepJpegSegment(b, i, m)) parts.push(b.subarray(i, end))
    i = end
    if (m !== 0xda) continue
    scanned = true
    const next = scanEnd(b, i)
    if (next < 0) return null
    parts.push(b.subarray(i, next))
    i = next
  }
  return null
}

// 表示に要る補助チャンク。ほかの補助（eXIf・tEXt・iTXt など）は捨てる
const PNG_KEEP = ['tRNS', 'gAMA', 'cHRM', 'sRGB', 'iCCP', 'sBIT', 'pHYs', 'bKGD', 'cICP', 'mDCV', 'cLLI', 'acTL', 'fcTL', 'fdAT']
function png(b: Bytes): Bytes | null {
  const parts: Bytes[] = [b.subarray(0, 8)]
  for (let i = 8; i + 12 <= b.length;) {
    const end = i + 12 + u32(b, i), type = ascii(b, i + 4, 4)
    if (end > b.length) return null
    if (/^[A-Z]/.test(type) || PNG_KEEP.includes(type)) parts.push(b.subarray(i, end))
    if (type === 'IEND') return join(parts)
    i = end
  }
  return null
}

const WEBP_KEEP = ['VP8X', 'VP8 ', 'VP8L', 'ALPH', 'ANIM', 'ANMF', 'ICCP']
function webp(b: Bytes): Bytes | null {
  const parts: Bytes[] = []
  const stop = 8 + le32(b, 4)
  if (stop > b.length + 1) return null
  let i = 12
  while (i + 8 <= stop) {
    const size = le32(b, i + 4), end = i + 8 + size + size % 2, type = ascii(b, i, 4)
    if (i + 8 + size > b.length) return null
    if (WEBP_KEEP.includes(type)) {
      const c = b.slice(i, end)
      if (type === 'VP8X') c[8] = (c[8] ?? 0) & ~0x0c   // Exif・XMP がある印を下ろす
      parts.push(c)
    }
    i = end
  }
  if (!parts.length) return null
  const out = join([b.slice(0, 12), ...parts])
  new DataView(out.buffer).setUint32(4, out.length - 8, true)
  return out
}

interface Box { type: string, body: number, end: number }
function boxes(b: Bytes, from: number, to: number): Box[] | null {
  const out: Box[] = []
  for (let i = from; i < to;) {
    if (i + 8 > to) return null
    let size = u32(b, i), head = 8
    if (size === 1) { size = u32(b, i + 8) * 4294967296 + u32(b, i + 12); head = 16 }
    if (size === 0) size = to - i
    if (size < head || i + size > to) return null
    out.push({ type: ascii(b, i + 4, 4), body: i + head, end: i + size })
    i += size
  }
  return out
}
/** iinf から、付加情報（Exif・XMP など）の項目の番号と種類 */
function metaItems(b: Bytes, iinf: Box): Map<number, string> | null {
  const list = boxes(b, iinf.body + (b[iinf.body] === 0 ? 6 : 8), iinf.end)
  if (!list) return null
  const ids = new Map<number, string>()
  for (const x of list) {
    const v = b[x.body] ?? 0, wide = v >= 3
    if (x.type !== 'infe' || v < 2) return null
    const type = ascii(b, x.body + (wide ? 10 : 8), 4)
    if (type === 'Exif' || type === 'mime' || type === 'uri ') ids.set(wide ? u32(b, x.body + 4) : u16(b, x.body + 4), type)
  }
  return ids
}
/** 項目が0件の Exif（読む側が壊れた Exif と扱わないように） */
const EMPTY_EXIF = [0, 0, 0, 0, 0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 0, 0, 0, 0, 0]
/** 一番外の箱: ftyp・meta・mdat 以外の中身を0にし、meta を返す。動画つき（moov）・meta が無ければ null */
function heicTop(b: Bytes): Box | null {
  const top = boxes(b, 0, b.length)
  const meta = top?.find(x => x.type === 'meta')
  if (!top || !meta) return null
  for (const x of top) {
    if (x.type === 'moov') return null   // 動画つき。位置情報の置き場所を追いきれない
    if (!['ftyp', 'meta', 'mdat'].includes(x.type)) b.fill(0, x.body, x.end)
  }
  return meta
}
/** meta の中: uuid・udta の中身を0にし、項目の一覧（iinf）・置き場所（iloc）・中に持つ中身（idat）を返す */
function heicMeta(b: Bytes, meta: Box): { iloc: Box, idat: Box | undefined, ids: Map<number, string> } | null {
  const inner = boxes(b, meta.body + 4, meta.end)
  const iinf = inner?.find(x => x.type === 'iinf'), iloc = inner?.find(x => x.type === 'iloc'), idat = inner?.find(x => x.type === 'idat')
  if (!inner || !iinf || !iloc) return null
  const ids = metaItems(b, iinf)
  if (!ids) return null
  for (const x of inner) if (x.type === 'uuid' || x.type === 'udta') b.fill(0, x.body, x.end)
  return { iloc, idat, ids }
}
/** 中の位置がずれないよう、付加情報の中身をその場で0にする（向きは別の箱にあるので残る） */
function heic(src: Bytes): Bytes | null {
  const b = src.slice()
  const meta = heicTop(b)
  const found = meta && heicMeta(b, meta)
  if (!found) return null
  return clearItems(b, found) ? b : null
}
/** iloc が指す付加情報の項目の中身を0にする（Exif は項目0件の Exif にする）。読めなければ false */
function clearItems(b: Bytes, { iloc, idat, ids }: { iloc: Box, idat: Box | undefined, ids: Map<number, string> }): boolean {
  const v = b[iloc.body] ?? 0
  if (v > 2) return false
  let i = iloc.body + 4
  const sizes = u16(b, i)
  const [off, len, base, idx] = [sizes >> 12, (sizes >> 8) & 15, (sizes >> 4) & 15, v ? sizes & 15 : 0]
  i += 2
  const read = (n: number) => { let x = 0; for (let k = 0; k < n; k++) x = x * 256 + (b[i + k] ?? 0); i += n; return x }
  for (let left = read(v < 2 ? 2 : 4); left > 0; left--) {
    if (i >= iloc.end) return false
    const id = read(v < 2 ? 2 : 4), method = v ? read(2) & 15 : 0
    read(2)
    const from = read(base)
    for (let n = read(2); n > 0; n--) {
      if (i >= iloc.end) return false
      read(idx)
      const at = from + read(off), size = read(len)
      if (!ids.has(id)) continue
      const start = method === 1 ? (idat?.body ?? NaN) + at : method === 0 ? at : NaN
      if (!size || !(start + size <= b.length)) return false
      b.fill(0, start, start + size)
      if (ids.get(id) === 'Exif' && size >= EMPTY_EXIF.length) b.set(EMPTY_EXIF, start)
    }
  }
  return true
}

/** 種類は名前ではなく中身で決める（.jpg という名前の HEIC がある） */
export function stripPhotoMeta(b: Bytes): Bytes | null {
  if (b[0] === 0xff && b[1] === 0xd8) return jpeg(b)
  if (u32(b, 0) === 0x89504e47 && u32(b, 4) === 0x0d0a1a0a) return png(b)
  if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP') return webp(b)
  if (ascii(b, 4, 4) === 'ftyp') return heic(b)
  return null
}
