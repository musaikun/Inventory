// MCP の品目の画像の道具（set_item_images・docs/mcp-server.md）。User 2026-12-15「AIが品目の設定で画像を登録できるようにして」。
// AI は画像のバイト列を引数にできないので、画像そのものの公開の URL を渡す。pantops が取り寄せて確かめ（imageFetch.ts）、
// R2 に置いて品目の画像（config.images）に付ける。品目のほかの欄は変えない。
// 今ある画像は既定では変えない（replace: true のときだけ差し替える。前の画像のファイルは消さずに残し、変更の記録に前の参照が残る）。
// 保存は端末の差分の保存と同じ道（handleConfigPatch）で、変更の記録（品目の変更・AI の名前）も残る。
import { handleConfigGet, handleConfigPatch } from './storeHandler.js'
import { _configLogFor } from './storeDataRoutes.js'
import { fetchImage } from './imageFetch.js'
import { storeFullImage } from './imageHandler.js'
import { isIpBlocked, recordIpFail } from './rateLimiter.js'
import { ToolInputError, _obj, _str, _list, foldName } from './mcpToolKit.js'
import type { ToolCtx, ToolDef } from './mcpToolKit.js'
import { getField } from './unknownField.js'

/** 1回で付けられる画像の数（1枚ごとに取り寄せるので少なめ） */
export const MAX_IMAGES_PER_CALL = 10

type RowErr = { field: string, expected: string, got?: unknown }
export interface ImageRow {
  index: number
  item: string
  /** set: 付けた ／ replaced: 差し替えた ／ kept: 画像がもうあるので変えていない ／ invalid: 直して送り直す ／ limit: 今は付けられない */
  result: 'set' | 'replaced' | 'kept' | 'invalid' | 'limit'
  reason?: string
  error?: RowErr
  candidates?: string[]
}

/** 品目名を店の品目に合わせる（そのまま → 名前のゆれ・foldName）。1つに決まらなければ候補 */
export function resolveItem(order: string[], raw: string): { name: string } | { candidates: string[] } {
  if (order.includes(raw)) return { name: raw }
  const f = foldName(raw)
  const same = order.filter(n => foldName(n) === f)
  if (same.length === 1) return { name: same[0] ?? raw }
  const near = same.length ? same : order.filter(n => f && (foldName(n).includes(f) || f.includes(foldName(n))))
  return { candidates: near.slice(0, 5) }
}

const _invalid = (index: number, item: string, reason: string, error: RowErr, extra: Partial<ImageRow> = {}): ImageRow => ({ index, item, result: 'invalid', reason, error, ...extra })

/** 取り寄せる前に決まる行（品目が無い・重複・もう画像がある）。取り寄せる行は name と url を持つ */
export function planImages(config: Record<string, unknown>, input: unknown[], replace: boolean): { rows: ImageRow[], todo: { index: number, name: string, url: unknown }[] } {
  const order = _list(config.order).map(_str).filter(Boolean)
  const images = _obj(config.images)
  const rows: ImageRow[] = [], todo: { index: number, name: string, url: unknown }[] = []
  const seen = new Set<string>()
  input.forEach((raw, index) => {
    const item = _str(getField(raw, 'item')).trim()
    if (!item) { rows.push(_invalid(index, item, '品目名がありません', { field: 'item', expected: '店にある品目の名前（search_items で探せる）', got: getField(raw, 'item') })); return }
    const hit = resolveItem(order, item)
    if (!('name' in hit)) { rows.push(_invalid(index, item, 'その名前の品目が店にありません', { field: 'item', expected: '店にある品目の名前', got: item }, { candidates: hit.candidates })); return }
    if (seen.has(hit.name)) { rows.push(_invalid(index, item, '同じ品目がこの中に先にあります', { field: 'item', expected: '1品目に1枚', got: item })); return }
    seen.add(hit.name)
    if (Object.hasOwn(images, hit.name) && !replace) { rows.push({ index, item: hit.name, result: 'kept', reason: '画像がもう付いています（差し替えるなら replace: true）' }); return }
    todo.push({ index, name: hit.name, url: getField(raw, 'imageUrl') })
  })
  return { rows, todo }
}

/** 取り寄せて R2 に置く。置けたものは ref を返す（店ごとの1時間の上限も見る） */
async function _fetchAll(c: ToolCtx, todo: { index: number, name: string, url: unknown }[]): Promise<{ rows: ImageRow[], stored: { index: number, name: string, ref: string, id: string }[] }> {
  const db = c.env.DB, code = c.key.shopCode, bucket = c.env.IMAGES
  const rows: ImageRow[] = [], stored: { index: number, name: string, ref: string, id: string }[] = []
  for (const t of todo) {
    if (await isIpBlocked(db, `ai_image:${code}`, 'ai_image')) { rows.push({ index: t.index, item: t.name, result: 'limit', reason: '1時間に付けられる画像の数を超えました。しばらくしてから送り直す' }); continue }
    await recordIpFail(db, `ai_image:${code}`, 'ai_image', { quiet: true })
    const got = await fetchImage(t.url)
    if (!got.ok) { rows.push(_invalid(t.index, t.name, got.reason, { field: 'imageUrl', expected: got.expected, got: typeof t.url === 'string' ? t.url.slice(0, 200) : t.url })); continue }
    const id = await storeFullImage(bucket, code, got.bytes, got.type)
    stored.push({ index: t.index, name: t.name, ref: `${code}/${id}`, id })
  }
  return { rows, stored }
}

const _actor = (c: ToolCtx) => ({ id: `ai_${c.key.id}`, name: `${c.key.name}（AI）` })

/** 品目の画像に付ける。保存の直前に読み直し、その間に品目が消えた・画像が付いたときは付けない */
async function _save(c: ToolCtx, stored: { index: number, name: string, ref: string, id: string }[], replace: boolean): Promise<ImageRow[]> {
  const db = c.env.DB, code = c.key.shopCode
  let rows: ImageRow[] = []
  const r = await handleConfigPatch(db, code, {}, async prev => {
    const p = _obj(prev), order = _list(p.order).map(_str), images = { ..._obj(p.images) }
    rows = stored.map(s => {
      if (!order.includes(s.name)) return _invalid(s.index, s.name, 'その品目は今は店にありません（消された）', { field: 'item', expected: '店にある品目の名前', got: s.name })
      const had = Object.hasOwn(images, s.name)
      if (had && !replace) return { index: s.index, item: s.name, result: 'kept', reason: '画像がもう付いています（差し替えるなら replace: true）' }
      images[s.name] = s.ref
      return { index: s.index, item: s.name, result: had ? 'replaced' : 'set' }
    })
    return { ...p, images }
  }, { logFor: _configLogFor(db, code, _actor(c)) })
  const used = new Set(rows.filter(x => x.result === 'set' || x.result === 'replaced').map(x => x.index))
  const unused = stored.filter(s => !('ok' in r) || !used.has(s.index))
  if (unused.length) await c.env.IMAGES.delete(unused.map(s => `${code}/${s.id}_f`))
  if (!('ok' in r)) throw new ToolInputError(_str(getField(r, 'error')) || '画像を保存できませんでした', '少し待ってから同じ内容で呼び直す')
  return rows
}

function _next(rows: ImageRow[]): string {
  const n = (k: ImageRow['result']) => rows.filter(r => r.result === k).length
  const done = n('set') + n('replaced'), bad = n('invalid')
  const parts = [`${done}品目に画像を付けた。`]
  if (bad) parts.push(`invalid の${bad}行は rows[].error（field・expected）と candidates に従って直し、その行だけ送り直す。画像の URL は、ページではなく画像そのもの（JPEG・WebP）にする。`)
  if (n('kept')) parts.push(`kept の${n('kept')}行は画像がもう付いているので変えていない。差し替えるのは利用者が頼んだときだけ（replace: true）。`)
  if (n('limit')) parts.push('limit の行は1時間の上限を超えた。時間をおいて送り直す。')
  return parts.join('')
}

export const IMAGE_TOOLS: ToolDef[] = [
  {
    name: 'set_item_images',
    title: '品目の画像を付ける',
    description: '今ある品目に画像を付ける（品目設定の画像。一覧と品目の詳しい画面に出る）。画像そのものの公開の URL（https・JPEG か WebP・700KB まで）を渡すと、pantops が取り寄せて保存する。'
      + `1回に${MAX_IMAGES_PER_CALL}品目まで。品目名のゆれ（ひらがなとカタカナ・全角半角・大文字小文字・空白）は吸収する。画像がもうある品目は、replace: true のときだけ差し替える。`
      + '品目のほかの欄（名前・単位・単価など）は変えない。行ごとに result（set・replaced・kept・invalid・limit）と、直すときの error を返す。利用者が頼んだときだけ使う。',
    inputSchema: {
      type: 'object',
      properties: {
        images: {
          type: 'array', minItems: 1, maxItems: MAX_IMAGES_PER_CALL,
          items: {
            type: 'object',
            properties: {
              item: { type: 'string', minLength: 1, maxLength: 200, description: '店にある品目の名前（search_items で探せる）' },
              imageUrl: { type: 'string', minLength: 1, maxLength: 2048, description: '画像そのものの公開の URL（https。ページの URL ではなく画像のアドレス）' },
            },
            required: ['item', 'imageUrl'],
            additionalProperties: false,
          },
        },
        replace: { type: 'boolean', description: '画像がもう付いている品目も差し替えるか（既定 false）。利用者が差し替えを頼んだときだけ true' },
      },
      required: ['images'],
      additionalProperties: false,
    },
    readOnly: false,
    destructive: true,   // replace: true で今の画像を差し替える
    openWorld: true,     // 渡された URL の画像を取り寄せる
    scope: 'items.image',
    async run(c, a) {
      const input = _list(a.images)
      if (!input.length || input.length > MAX_IMAGES_PER_CALL) {
        throw new ToolInputError(`images は1〜${MAX_IMAGES_PER_CALL}件で送ってください（受け取った数: ${input.length}）`, `${MAX_IMAGES_PER_CALL}件ずつに分けて呼び直す`)
      }
      const replace = a.replace === true
      const plan = planImages(_obj(await handleConfigGet(c.env.DB, c.key.shopCode)), input, replace)
      const fetched = await _fetchAll(c, plan.todo)
      const saved = fetched.stored.length ? await _save(c, fetched.stored, replace) : []
      const rows = [...plan.rows, ...fetched.rows, ...saved].sort((x, y) => x.index - y.index)
      return { set: rows.filter(r => r.result === 'set').length, replaced: rows.filter(r => r.result === 'replaced').length, rows, next: _next(rows) }
    },
  },
]
