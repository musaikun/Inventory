// AI が渡した画像の URL を、pantops の Worker が取り寄せる（MCP の set_item_images・docs/mcp-server.md）。
// AI のアプリは画像のバイト列を道具の引数にできない（文字で書き出すには大きすぎる）ので、URL を受け取ってこちらで取りに行く。
// 守り（SSRF・中身の偽り）:
// - https だけ・既定の番号（443）だけ・ユーザー名とパスワードの付いた URL は受けない
// - 名前は点を含むドメインだけ。IP アドレスの直書き（10進・16進の数字だけの名前も）・localhost・.local などの内向きの名前は受けない
// - 転送（3xx）はたどるが3回まで。転送先も同じ決まりで確かめる（手で1回ずつ）
// - 5秒で打ち切る。大きさは申告（Content-Length）と、読みながら数えた実の大きさの両方で上限を見る
// - 形式は中身で見る（JPEG・WebP だけ。申告の Content-Type は信用しない）
import { IMAGE_MAX_BYTES, sniffImageType } from './imageHandler.js'

export const IMAGE_FETCH_TIMEOUT_MS = 5000
const MAX_REDIRECTS = 3
const URL_MAX = 2048
const INNER = /(^|\.)(localhost|local|internal|intranet|lan|home|corp|localdomain|home\.arpa)$/i

export type FetchedImage = { ok: true, bytes: Uint8Array, type: 'image/jpeg' | 'image/webp' } | { ok: false, reason: string, expected: string }

/** URL の形だけを確かめる（取り寄せる前・転送先ごと）。受けられないなら理由 */
export function checkImageUrl(raw: unknown): { url: URL } | { reason: string, expected: string } {
  const expected = 'https:// で始まり、画像そのもの（JPEG か WebP）を指す公開の URL'
  if (typeof raw !== 'string' || !raw || raw.length > URL_MAX) return { reason: 'URL がありません（または長すぎます）', expected }
  let u: URL
  try { u = new URL(raw) } catch { return { reason: 'URL の形ではありません', expected } }
  if (u.protocol !== 'https:') return { reason: 'https の URL だけ受けます', expected }
  if (u.username || u.password) return { reason: 'ユーザー名やパスワードの付いた URL は受けません', expected }
  if (u.port && u.port !== '443') return { reason: '番号（ポート）付きの URL は受けません', expected }
  const host = u.hostname.toLowerCase().replace(/\.$/, '')
  if (!host.includes('.') || host.startsWith('[') || /^[\d.]+$/.test(host) || /^0x[0-9a-f.]+$/i.test(host) || INNER.test(host)) {
    return { reason: 'IP アドレスや内向きの名前の URL は受けません', expected }
  }
  return { url: u }
}

async function _readCapped(res: Response, max: number): Promise<Uint8Array | null> {
  const declared = Number(res.headers.get('Content-Length') ?? '')
  if (Number.isFinite(declared) && declared > max) return null
  if (!res.body) return new Uint8Array(0)
  const reader = res.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > max) { await reader.cancel(); return null }
    chunks.push(value)
  }
  const out = new Uint8Array(total)
  let at = 0
  for (const c of chunks) { out.set(c, at); at += c.byteLength }
  return out
}

function _notJpegOrWebp(bytes: Uint8Array): string {
  const head = String.fromCharCode(...bytes.slice(0, 16))
  if (head.startsWith('\u0089PNG')) return 'PNG です。JPEG か WebP の画像の URL にしてください'
  if (head.startsWith('GIF8')) return 'GIF です。JPEG か WebP の画像の URL にしてください'
  if (/^\s*</.test(head)) return '画像ではなくページ（HTML）です。画像そのものの URL（右クリックの「画像のアドレス」など）にしてください'
  return 'JPEG か WebP の画像ではありません'
}

/** URL の画像を取り寄せて確かめる。fetcher はテストで差し替える */
export async function fetchImage(raw: unknown, fetcher: typeof fetch = fetch): Promise<FetchedImage> {
  const max = IMAGE_MAX_BYTES.f
  let target = checkImageUrl(raw)
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    if ('reason' in target) return { ok: false, ...target }
    let res: Response
    try {
      res = await fetcher(target.url.href, { headers: { Accept: 'image/webp,image/jpeg' }, redirect: 'manual', signal: AbortSignal.timeout(IMAGE_FETCH_TIMEOUT_MS) })
    } catch {
      return { ok: false, reason: 'URL の画像を取り寄せられませんでした（つながらない・5秒で返らない）', expected: '誰でも開ける公開の URL' }
    }
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('Location')
      if (!loc) return { ok: false, reason: `転送（${res.status}）の行き先がありません`, expected: '画像そのものの URL' }
      target = checkImageUrl(new URL(loc, target.url).href)
      continue
    }
    if (res.status !== 200) return { ok: false, reason: `URL が ${res.status} を返しました`, expected: '誰でも開ける公開の URL（ログインが要らないもの）' }
    const bytes = await _readCapped(res, max)
    if (!bytes) return { ok: false, reason: `画像が大きすぎます（${Math.round(max / 1024)}KB まで）`, expected: '小さめの画像（長い辺 800px 程度）の URL' }
    if (bytes.length === 0) return { ok: false, reason: '中身が空です', expected: '画像そのものの URL' }
    const type = sniffImageType(bytes)
    if (!type) return { ok: false, reason: _notJpegOrWebp(bytes), expected: 'JPEG か WebP の画像そのものの URL' }
    return { ok: true, bytes, type }
  }
  return { ok: false, reason: `転送が${MAX_REDIRECTS}回を超えました`, expected: '画像そのものの URL' }
}
