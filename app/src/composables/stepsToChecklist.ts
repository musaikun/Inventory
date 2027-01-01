/**
 * 手で入れたサブタスクを、チェック表（ひな形）として残す（User 2026-11-19）。
 * チェック表を選んで付けたサブタスクはそのまま使えるが、手で打ったサブタスクは次に同じ業務を足すときに打ち直しだった。
 * 名前は業務の名前を初めに入れて訊く。同じ名前のチェック表があれば、その場で伝える。
 */
import { computed, type Ref } from 'vue'
import { isRecord } from './configShape.js'
import { askText, notify } from './askConfirm.js'
import { checklistTemplates, canAddTemplate, findSheet, saveChecklistTemplate, TEMPLATE_NAME_MAX } from './useTemplates.js'

type Steps = readonly unknown[] | null | undefined

const _texts = (steps: Steps): string[] => (steps ?? []).map(s => String((isRecord(s) ? s['text'] : undefined) ?? '').trim()).filter(Boolean)

/** 項目の並びが同じか（空は同じとみなさない） */
export const sameSteps = (a: Steps, b: Steps): boolean => { const x = _texts(a).join('\n'); return !!x && x === _texts(b).join('\n') }

/** 同じ項目（同じ順）のチェック表がもうあるか。チェック表から付けたサブタスクには「残す」を出さない */
export function checklistWithSameSteps(steps: Steps) {
  return checklistTemplates.value.find(t => sameSteps(t.data?.items, steps)) ?? null
}

/** 「チェック表として登録」を出すか */
export function useStepsToChecklist(stepsRef: Readonly<Ref<Steps>>) {
  return computed(() => canAddTemplate.value && _texts(stepsRef.value).length > 0 && !checklistWithSameSteps(stepsRef.value))
}

/**
 * 名前を訊いて、サブタスクをチェック表として保存する。
 * @returns 保存したチェック表の名前。取りやめ・失敗は null
 */
export async function saveStepsAsChecklist(steps: Steps, defaultName: unknown = ''): Promise<string | null> {
  const items = _texts(steps).map(text => ({ text }))
  if (!items.length) return null
  const name = await askText({
    title: 'チェック表の名前',
    body: `サブタスク${items.length}個を、チェック表として登録します。次から「チェック表から入れる」で使えます。`,
    initial: String(defaultName ?? '').slice(0, TEMPLATE_NAME_MAX),
    maxLength: TEMPLATE_NAME_MAX,
    ok: '登録する',
    validate: (v: string) => (findSheet(v) ? '同じ名前のチェック表があります' : ''),
  })
  if (!name) return null
  try {
    await saveChecklistTemplate(null, name, items)
    return name
  } catch (e) {
    notify({ title: 'チェック表に登録できませんでした', body: String((isRecord(e) && e['message']) || '') })
    return null
  }
}
