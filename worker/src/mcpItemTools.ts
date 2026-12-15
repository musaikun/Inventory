// MCP の品目の道具（docs/mcp-server.md）: 品目を1つ足す・まとめて取り込む（User 2026-12-15）。
// AI は手元のデータ（表・文書・会話）を、ここで決めた形（name・unit・category・price・code・caseSize・reorderPoint）に
// 整えて渡す。足すだけで、今ある品目は変えない・消さない。取り込みは、まず試し（dryRun）で結果を見せてから登録する。
// 保存は端末の差分の保存と同じ道（handleConfigPatch）で、重なったら読み直して足し直す。変更の記録（品目の作成）も残す。
import { handleConfigGet, handleConfigPatch } from './storeHandler.js'
import { _configLogFor } from './storeDataRoutes.js'
import { planItems, addItemsToConfig } from './mcpItemPlan.js'
import type { ItemPlan } from './mcpItemPlan.js'
import { ToolInputError, MAX_ROWS, _obj, _str, _list, _money } from './mcpToolKit.js'
import type { ToolCtx, ToolDef } from './mcpToolKit.js'
import { getField } from './unknownField.js'

/** AI に見せる1品目の形（add_item と import_items で同じ） */
const ITEM_SCHEMA = {
  type: 'object',
  properties: {
    name: { type: 'string', minLength: 1, maxLength: 200, description: '品目名（必須）。店で呼んでいる名前。例: 「キャベツ」「生ビール 樽 19L」' },
    unit: { type: 'string', maxLength: 50, description: '数える単位。例: 個・本・kg・袋。今ある単位（get_store・試しの結果の units）にそろえる' },
    category: { type: 'string', maxLength: 50, description: '分類。例: 野菜・酒。今ある分類（試しの結果の categories）にそろえる。無ければ新しく作る' },
    price: { type: 'number', exclusiveMinimum: 0, description: '単価（円・1単位あたり）。金額を扱える鍵のときだけ入る' },
    code: { type: 'string', maxLength: 50, description: '商品コード（仕入先の品番など）' },
    caseSize: { type: 'integer', minimum: 1, description: 'ケース入数（1ケースに単位がいくつ入るか）' },
    reorderPoint: { type: 'number', minimum: 0, description: '発注点（在庫がこの数以下で「要補充」）' },
  },
  required: ['name'],
  additionalProperties: false,
}

const _actor = (c: ToolCtx) => ({ id: `ai_${c.key.id}`, name: `${c.key.name}（AI）` })

/** 設定を読んで計画を組み、足すものがあれば保存する。保存の直前に読み直して計画し直す（その間の他の変更を消さない） */
async function _addItems(c: ToolCtx, input: unknown[], dryRun: boolean): Promise<ItemPlan> {
  const db = c.env.DB, code = c.key.shopCode, money = _money(c)
  if (dryRun) return planItems(_obj(await handleConfigGet(db, code)), input, { money })
  let plan: ItemPlan | null = null
  const r = await handleConfigPatch(db, code, {}, async prev => {
    plan = planItems(_obj(prev), input, { money })
    return addItemsToConfig(_obj(prev), plan.add, { shop: code, nowIso: new Date(c.nowMs).toISOString() })
  }, { logFor: _configLogFor(db, code, _actor(c)) })
  if (!('ok' in r) || !plan) throw new ToolInputError(_str(getField(r, 'error')) || '品目を保存できませんでした')
  return plan
}

const _count = (p: ItemPlan, k: string) => p.rows.filter(r => r.result === k).length
function _summary(p: ItemPlan, dryRun: boolean) {
  return {
    dryRun,
    added: dryRun ? 0 : p.add.length, willAdd: dryRun ? p.add.length : 0,
    exists: _count(p, 'exists'), duplicate: _count(p, 'duplicate'), invalid: _count(p, 'invalid'),
    ...(p.rows.some(r => r.priceSkipped) ? { note: '単価は金額を扱える鍵ではないため入れていません' } : {}),
    categories: p.categories, units: p.units,
    rows: p.rows.slice(0, MAX_ROWS),
  }
}

export const ITEM_TOOLS: ToolDef[] = [
  {
    name: 'add_item',
    title: '品目を足す',
    description: '品目を1つ店に足す（店の全員の品目リストに出る）。名前のゆれ（ひらがな・カタカナ・全角半角）で同じ品目がもうあれば足さない。'
      + '今ある品目の変更・削除はできない。作った人は鍵の名前で記録に残る。利用者が頼んだときだけ使う。',
    inputSchema: ITEM_SCHEMA,
    readOnly: false,
    scope: 'items.add',
    async run(c, a) {
      const p = await _addItems(c, [a], false)
      const row = p.rows[0]
      return { ok: row?.result === 'add', ...row, categories: p.categories, units: p.units }
    },
  },
  {
    name: 'import_items',
    title: '品目をまとめて取り込む',
    description: '手元のデータ（表・CSV・PDF・メモ・写真の読み取りなど）を、items の形（1行1品目）に整えて、まとめて店に足す。'
      + '既定は試し（dryRun: true）で、何も保存せずに 足す／もうある／重複／入れられない を1行ずつ返す。'
      + '試しの結果を利用者に見せ、よければ dryRun: false で同じ items を送って登録する。'
      + '分類・単位は結果の categories・units（店に今あるもの）にそろえる。合計・小計・見出しの行は品目ではないので入れない。'
      + '今ある品目は変えない・消さない。1回に300品目まで。',
    inputSchema: {
      type: 'object',
      properties: {
        items: { type: 'array', minItems: 1, maxItems: MAX_ROWS, items: ITEM_SCHEMA, description: '足す品目（1行1品目）' },
        dryRun: { type: 'boolean', description: 'true（既定）= 試すだけで保存しない。false = 登録する' },
      },
      required: ['items'],
      additionalProperties: false,
    },
    readOnly: false,
    scope: 'items.add',
    async run(c, a) {
      const items = _list(a.items)
      if (!items.length || items.length > MAX_ROWS) throw new ToolInputError(`items は1〜${MAX_ROWS}品目で指定してください`)
      const dryRun = a.dryRun !== false
      return _summary(await _addItems(c, items, dryRun), dryRun)
    },
  },
]
