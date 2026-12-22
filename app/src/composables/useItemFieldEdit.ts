// 品目の情報の1項目をその場で直す（「編集する」ボタンはやめた・User 2026-12-05）。空にすれば消える（名前を除く）。
// 名前を変えても、前の棚卸・入出庫・期限はその品目の記録として続く。
import type { Ref } from 'vue'
import { notify, askText } from './askConfirm.js'
import { can, denyMessage } from './useAuth.js'

interface FieldDef { title: string; max: number; hint?: string; key?: string; cur?: (n: string) => unknown; num?: boolean }

interface Options {
  config: {
    order: string[]
    units?: Record<string, unknown>; lotSizes?: Record<string, unknown>; categories?: Record<string, unknown>
    prices?: Record<string, unknown>; codes?: Record<string, unknown>
    itemAdded?: Record<string, { at?: string | number; session?: unknown } | undefined>
    manualItems?: string[]
  }
  detailTarget: Ref<string | null>
  locked: Ref<boolean>
  updateConfigItem: (name: string, to: string, price: number | null | undefined, category: string | null | undefined, unit: string | null | undefined) => string | false
  patchItem: (name: string, patch: Record<string, string>) => unknown
  say: (msg: string) => void
}

export function useItemFieldEdit(o: Options) {
  const { config } = o
  const FIELD: Record<string, FieldDef> = {
    name: { title: '名前', max: 60 },
    unit: { title: '単位', max: 10, hint: '例：個・本・袋', key: 'unit', cur: n => config.units?.[n] },
    lot: { title: 'ケース入数', max: 20, hint: '例：12', key: 'lotSize', cur: n => config.lotSizes?.[n] },
    category: { title: '分類', max: 30, hint: '例：野菜', key: 'category', cur: n => config.categories?.[n] },
    price: { title: '単価（円）', max: 10, hint: '例：120', key: 'price', cur: n => config.prices?.[n], num: true },
    code: { title: '商品コード', max: 40, hint: '', key: 'code', cur: n => config.codes?.[n] },
  }

  async function onField(k: string): Promise<void> {
    const name = o.detailTarget.value
    const f = FIELD[k]
    if (!name || !f || o.locked.value) return
    if (!can('item.edit')) { notify(denyMessage('item.edit')); return }
    if (k === 'name') {
      const v: string | null = await askText({ title: '名前を直す', body: '名前を変えても、前の棚卸・入出庫・期限はこの品目の記録として続きます。', initial: name, maxLength: f.max,
        validate: (x: string) => (x !== name && config.order.includes(x) ? '同じ名前の品目があります' : '') })
      if (v == null || v === name) return
      const p0 = config.prices?.[name], c0 = config.categories?.[name]   // 設定の値は外から来たので、数・文字にして渡す
      const to = o.updateConfigItem(name, v, p0 == null ? null : Number(p0), typeof c0 === 'string' ? c0 : '', undefined)
      if (to) { o.detailTarget.value = to; o.say(`名前を「${to}」にしました`) }
      return
    }
    const v: string | null = await askText({ title: f.title, initial: String(f.cur?.(name) ?? ''), placeholder: f.hint, maxLength: f.max, allowEmpty: true,
      validate: (x: string) => (f.num && !(Number(x) >= 0) ? '数字で入れてください' : '') })
    if (v == null || !f.key) return
    o.patchItem(name, { [f.key]: v })
  }

  // 登録の由来。手で足したものはいつ足したか（棚卸・発注の最中なら添える）、ほかは取り込み
  function originOf(name: string): string {
    const a = config.itemAdded?.[name]
    if (a?.at) {
      const d = new Date(a.at)
      return `手入力 ${d.getMonth() + 1}/${d.getDate()}${a.session ? '（棚卸・発注中）' : ''}`
    }
    return (config.manualItems ?? []).includes(name) ? '手入力' : '取り込み'
  }

  return { onField, originOf }
}
