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

/** 次にすること（AI が利用者の手を借りずに、直す→試す→登録 を回せるように） */
function _next(p: ItemPlan, dryRun: boolean): string {
  const invalid = _count(p, 'invalid'), add = p.add.length
  const asks = p.rows.some(r => r.newCategory || r.newUnit || r.similar) ? '新しい分類・単位（newCategory・newUnit）は candidates にそろえられないか、似た名前（similar）は同じ品目でないかを確かめる。' : ''
  if (dryRun && invalid) return `invalid の${invalid}行を rows[].error（field・expected）に従って直し、もう一度 dryRun: true で送る。元のデータから分からない行だけ items から外し、利用者に伝える。${asks}`
  if (dryRun && add) return `${asks}足す${add}品目を利用者に短く見せ、よければ同じ items を dryRun: false で送る（利用者がもう「登録して」と頼んでいるならそのまま送ってよい）。`
  if (dryRun) return '足す品目はありません（もうある・重複だけ）。利用者にそう伝える。'
  if (invalid) return `${add}品目を足した。invalid の${invalid}行は登録していない。直せる行だけ直して、その行だけをもう一度送る。`
  return `${add}品目を足した。足した品目は search_items で確かめられる。`
}

function _summary(p: ItemPlan, dryRun: boolean) {
  return {
    dryRun,
    added: dryRun ? 0 : p.add.length, willAdd: dryRun ? p.add.length : 0,
    exists: _count(p, 'exists'), duplicate: _count(p, 'duplicate'), invalid: _count(p, 'invalid'),
    next: _next(p, dryRun),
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
      + '分類・単位は表記のゆれだけ違う今あるものに自動でそろえる。入れられないときは error（直す欄・期待する形）を見て直し、呼び直す。'
      + '今ある品目の変更・削除はできない。作った人は鍵の名前で記録に残る。利用者が頼んだときだけ使う。2品目以上なら import_items を使う。',
    inputSchema: ITEM_SCHEMA,
    readOnly: false,
    scope: 'items.add',
    async run(c, a) {
      const p = await _addItems(c, [a], false)
      const row = p.rows[0]
      if (row?.result === 'invalid') throw new ToolInputError(row.reason ?? '入れられません', 'fix.field の欄を fix.expected の形に直して呼び直す', { fix: row.error })
      const next = row?.result === 'add' ? '足した。' + (row.newCategory || row.newUnit ? '新しい分類・単位を作ったので、利用者にそう伝える。' : '')
        : `もうある品目（${row?.existing ?? ''}）なので足していない。${row?.hidden ? '非表示になっているので、出したいなら利用者が pantops で表示に戻す。' : ''}`
      return { ok: row?.result === 'add', ...row, next, categories: p.categories, units: p.units }
    },
  },
  {
    name: 'import_items',
    title: '品目をまとめて取り込む',
    description: '品目をまとめて店に足す。元は何でもよい: 添付のファイル（CSV・Excel・PDF）、メールの本文、メモ、写真の読み取り、会話で言われた名前。'
      + 'それを items の形（1行1品目・name は必須）に整えて送る。合計・小計・見出し・送料の行は品目ではないので入れない。'
      + '進め方: (1) dryRun: true（既定）で送る。何も保存せず、行ごとに add／exists（もうある）／duplicate（この中で重複）／invalid（入れられない）を返す。'
      + '(2) invalid は rows[].error の field・expected に従って自分で直し、もう一度試す。結果の next に次にすることが書いてある。'
      + '(3) 分類・単位は結果の categories・units（店に今あるもの）にそろえる。表記のゆれだけなら自動でそろう（aligned）。'
      + '(4) invalid が無くなったら、足す品目を利用者に見せ、dryRun: false で同じ items を送って登録する。'
      + '今ある品目は変えない・消さない（exists の行は何もしない）。1回に300品目まで。多ければ分けて送る。',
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
