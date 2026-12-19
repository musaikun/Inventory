// MCP の道具（docs/mcp-server.md）。AI 用の鍵で入った AI が使える操作の一覧と、その中身。
// 方針（User 2026-12-11・proposals）: 何でもできる入口にしない。読む道具と、業務を足す・直す（mcpTaskTools.ts・mcpChecklistTools.ts。User 2026-12-16）、
// 品目を足す2つ（mcpItemTools.ts）、入庫を記録する1つ（mcpStockTools.ts）、品目の画像（mcpImageTools.ts）、担当を選ぶための名前（list_staff）。
// 消す・完了にする・出庫・品目の中身の変更・スタッフ・店の削除は渡さない。単価・在庫金額は money の鍵だけに見せる。
// 中身は今の経路と同じ処理（handle…）を呼び、店の境界（shop_code）は鍵の店に固定する。
import { handleConfigGet, handleHistoryGet, handleMovementsGet, handleTasksGet } from './storeHandler.js'
import { stripConfigMoney, stripSnapshotMoney } from './moneyGuard.js'
import { ToolInputError, ToolScopeError, MAX_ROWS, _obj, _str, _list, foldName, _money, _today, _int, _date } from './mcpToolKit.js'
import type { ToolCtx, ToolDef } from './mcpToolKit.js'
import { TASK_TOOLS, taskView } from './mcpTaskTools.js'
import { CHECKLIST_TOOLS } from './mcpChecklistTools.js'
import { ITEM_TOOLS } from './mcpItemTools.js'
import { IMAGE_TOOLS } from './mcpImageTools.js'
import { STOCK_TOOLS } from './mcpStockTools.js'
import type { AiKeyCtx } from './aiKeys.js'
import type { AiScope } from './aiScopes.js'
import type { StoreRow } from './d1Rows.js'

export { ToolInputError, ToolScopeError, foldName }
export type { ToolCtx }

/** 品目の一覧（並び順・非表示・単位・分類・単価）を設定から組む */
async function _items(c: ToolCtx) {
  const raw = await handleConfigGet(c.env.DB, c.key.shopCode)
  const cfg = _obj(_money(c) ? raw : stripConfigMoney(raw))
  const hidden = new Set(_list(cfg.hiddenItems).map(_str))
  const units = _obj(cfg.units), cats = _obj(cfg.categories), prices = _obj(cfg.prices)
  const names = [...new Set([..._list(cfg.order).map(_str), ...hidden].filter(Boolean))]
  return names.map(name => ({
    name,
    unit: _str(units[name]) || null,
    category: _str(cats[name]) || null,
    ...(_money(c) ? { price: typeof prices[name] === 'number' ? prices[name] : null } : {}),
    hidden: hidden.has(name),
  }))
}

const TOOLS: ToolDef[] = [
  {
    name: 'get_store',
    title: '店の概要',
    description: '鍵の店の名前・プラン・品目の数・今日の日付（日本時間）を返す。最初に呼んで、どの店かを確かめる。',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    readOnly: true,
    scope: 'read',
    async run(c) {
      const row = await c.env.DB.prepare('SELECT store_name, plan FROM stores WHERE shop_code = ?').bind(c.key.shopCode)
        .first<Pick<StoreRow, 'store_name' | 'plan'>>()
      const items = await _items(c)
      return {
        shopCode: c.key.shopCode, storeName: row?.store_name ?? null, plan: row?.plan === 'pro' ? 'pro' : 'free',
        itemCount: items.filter(i => !i.hidden).length, hiddenItemCount: items.filter(i => i.hidden).length,
        today: _today(c), keyName: c.key.name, scopes: c.key.scopes,
      }
    },
  },
  {
    name: 'search_items',
    title: '品目をさがす',
    description: '品目を名前・分類でさがす。名前はひらがな・カタカナ・全角半角のゆれを吸収して部分一致で比べる。'
      + '在庫や入出庫を名前で引く前に、ここで正しい品目名を確かめる。単価は金額を見られる鍵のときだけ返す。',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: '品目名の一部（空なら全部）' },
        category: { type: 'string', description: '分類の名前（完全一致）' },
        includeHidden: { type: 'boolean', description: '非表示にした品目も含める（既定 false）' },
        limit: { type: 'integer', minimum: 1, maximum: 300, description: '最大件数（既定 50）' },
      },
      additionalProperties: false,
    },
    readOnly: true,
    scope: 'read',
    async run(c, a) {
      const q = foldName(a.query), cat = _str(a.category), limit = _int(a.limit, 'limit', 1, MAX_ROWS, 50)
      const hits = (await _items(c)).filter(i => (a.includeHidden === true || !i.hidden)
        && (!q || foldName(i.name).includes(q)) && (!cat || i.category === cat))
      return { total: hits.length, items: hits.slice(0, limit) }
    },
  },
  {
    name: 'get_last_count',
    title: '最後の棚卸の数',
    description: '最後に完了した棚卸の日付と、品目ごとの数を返す。items を渡すとその品目だけ（名前のゆれは吸収）。'
      + '単価・小計・在庫金額は金額を見られる鍵のときだけ。今の数ではなく、棚卸をした時点の数であることに注意。',
    inputSchema: {
      type: 'object',
      properties: { items: { type: 'array', items: { type: 'string' }, maxItems: 50, description: '品目名（省略で全部）' } },
      additionalProperties: false,
    },
    readOnly: true,
    scope: 'read',
    async run(c, a) {
      const list = await handleHistoryGet(c.env.DB, c.key.shopCode)
      const snap = _obj(_money(c) ? list[0] : stripSnapshotMoney(list[0]))
      if (!list.length) return { found: false, message: 'まだ完了した棚卸がありません' }
      const want = new Set(_list(a.items).map(foldName).filter(Boolean))
      const rows = _list(snap.items).map(_obj).filter(it => !want.size || want.has(foldName(it.item)))
        .map(it => ({
          name: _str(it.item), qty: typeof it.qty === 'number' ? it.qty : null, unit: _str(it.unit) || null,
          ...(_money(c) ? { unitPrice: it.unitPrice ?? null, subtotal: it.subtotal ?? null } : {}),
        }))
      return {
        found: true, date: snap.date ?? null, savedAt: snap.savedAt ?? null,
        ...(_money(c) ? { totalValue: snap.totalValue ?? null } : {}),
        itemCount: rows.length, truncated: rows.length > MAX_ROWS, items: rows.slice(0, MAX_ROWS),
      }
    },
  },
  {
    name: 'list_movements',
    title: '入庫・出庫の記録',
    description: '入庫・出庫の記録を新しい順に、1行1品目で返す（取り消したものは除く）。最後の棚卸から後の動きを見るのに使う。',
    inputSchema: {
      type: 'object',
      properties: {
        sinceDays: { type: 'integer', minimum: 1, maximum: 90, description: '何日前から（既定 14）' },
        item: { type: 'string', description: '品目名の一部で絞る' },
        type: { type: 'string', enum: ['in', 'out'], description: 'in=入庫 / out=出庫' },
      },
      additionalProperties: false,
    },
    readOnly: true,
    scope: 'read',
    async run(c, a) {
      const days = _int(a.sinceDays, 'sinceDays', 1, 90, 14), q = foldName(a.item), type = a.type
      if (type !== undefined && type !== 'in' && type !== 'out') throw new ToolInputError('type は in か out です')
      const rows: Record<string, unknown>[] = []
      for (const m of await handleMovementsGet(c.env.DB, c.key.shopCode, days)) {
        if (m.deletedAt || (type && m.type !== type)) continue
        for (const l of m.lines) {
          if (q && !foldName(l.item).includes(q)) continue
          rows.push({ date: m.date, type: m.type, item: l.item, qty: l.qty, unit: l.unit || null, note: m.note || null, by: m.by })
        }
      }
      return { sinceDays: days, count: rows.length, truncated: rows.length > MAX_ROWS, movements: rows.slice(0, MAX_ROWS) }
    },
  },
  {
    name: 'list_tasks',
    title: 'やることの一覧',
    description: '店のやること（カレンダー）を返す。既定は「今日の分」と「日付の過ぎた未完了」。管理者だけのやることは返さない。',
    inputSchema: {
      type: 'object',
      properties: {
        from: { type: 'string', description: 'この日から（YYYY-MM-DD）' },
        to: { type: 'string', description: 'この日まで（YYYY-MM-DD）' },
        includeDone: { type: 'boolean', description: '完了したものも含める（既定 false）' },
      },
      additionalProperties: false,
    },
    readOnly: true,
    scope: 'read',
    async run(c, a) {
      const today = _today(c)
      const from = _date(a.from, 'from'), to = _date(a.to, 'to') ?? (from ? null : today)
      const rows = (await handleTasksGet(c.env.DB, c.key.shopCode, 60, { admin: false }))
        .filter(t => !t.deletedAt && !t.kind && (a.includeDone === true || !t.doneAt))
        .filter(t => (from ? t.date >= from || t.date === '' : true) && (to ? t.date <= to : true))
        .map(t => ({ ...taskView(t), doneBy: t.doneBy, lastLog: t.lastNote }))
      return { today, count: rows.length, truncated: rows.length > MAX_ROWS, tasks: rows.slice(0, MAX_ROWS) }
    },
  },
  ...TASK_TOOLS,
  ...CHECKLIST_TOOLS,
  ...ITEM_TOOLS,
  ...STOCK_TOOLS,
  ...IMAGE_TOOLS,
]

const SCOPE_WORD: Record<AiScope, string> = { read: '読む', money: '金額も読む', 'tasks.add': '業務を足す', 'tasks.edit': '業務を直す', 'items.add': '品目を足す', 'stock.in': '入庫を記録する', 'items.image': '品目の画像を付ける' }

/**
 * 道具の一覧（tools/list）。許可に関わらず全部を出す（User 2026-12-15: 許可を広げたらつなぎ直さずに使える）。
 * AI のクライアントは一覧を覚えて使い回すので、許可で一覧を変えると、広げても道具が増えない。使えるかは呼んだときに見る（findTool・-32003）。
 * 読む以外の道具の説明には要る許可を書く（今の許可は get_store の scopes）。annotations は MCP の決まりの名前
 */
export function listTools() {
  return TOOLS.map(t => ({
    name: t.name, title: t.title, inputSchema: t.inputSchema,
    description: t.scope === 'read' ? t.description
      : `${t.description}（pantops の許可「${SCOPE_WORD[t.scope]}」（${t.scope}）が要る。今の許可は get_store の scopes。無ければ管理者がメニュー「AI とつなぐ」で印を付ける）`,
    annotations: { title: t.title, readOnlyHint: t.readOnly, destructiveHint: t.destructive === true, idempotentHint: t.readOnly, openWorldHint: t.openWorld === true },
  }))
}

/** 道具はあるが鍵の許可に無いとき、要るまとまり（追加の許可を求める 403 に使う）。道具が無ければ null */
export function missingScope(key: AiKeyCtx, name: unknown): AiScope | null {
  const t = TOOLS.find(x => x.name === name)
  return t && !key.scopes.includes(t.scope) ? t.scope : null
}

/** 道具を探す。鍵に無い道具は無いのと同じに扱う（null） */
export function findTool(key: AiKeyCtx, name: unknown): ToolDef | null {
  return TOOLS.find(t => t.name === name && key.scopes.includes(t.scope)) ?? null
}
