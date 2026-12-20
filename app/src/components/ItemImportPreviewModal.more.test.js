/**
 * 品目リストの取込確認の細部。型を付けて分ける前に、計画へ渡す選択・取り込めなかったときの明細・
 * 警告の出し方・開け閉め・取込中の扱い・規格から読んだ入数の直し方を留める。
 *
 * 画面に出す計画は、指定したときだけ作り物に差し替える（別名の衝突・非表示・上限は
 * ファイルから作りにくいので）。差し替えないときは本物の useConfig が組む。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'

const hooks = vi.hoisted(() => ({
  plan: null, mapped: null, apply: null, calls: [], confirm: true, busy: null, busyCalls: [],
}))

vi.mock('../composables/useConfig.js', async (orig) => {
  const real = await orig()
  return {
    ...real,
    useConfig: () => {
      const c = real.useConfig()
      return {
        ...c,
        planCSVImport: (text, opts) => {
          hooks.calls.push({ kind: 'csv', opts })
          return hooks.plan ? hooks.plan(opts) : c.planCSVImport(text, opts)
        },
        planMappedImport: (text, mapping, opts) => {
          hooks.calls.push({ kind: 'mapped', opts })
          return hooks.mapped ? hooks.mapped(opts) : c.planMappedImport(text, mapping, opts)
        },
        applyImportPlan: (p) => (hooks.apply ? hooks.apply(p) : c.applyImportPlan(p)),
      }
    },
  }
})
vi.mock('../utils/masterImportWarning.js', () => ({
  confirmMasterImport: vi.fn(async () => hooks.confirm),
}))
vi.mock('../composables/useBusy.js', () => ({
  HEAVY_ROWS: 2,
  runBusy: (label, fn, opts) => {
    hooks.busyCalls.push(opts)
    if (hooks.busy) return hooks.busy
    fn()
    return Promise.resolve()
  },
}))

let app = null, host = null, events = null, cfg = null

async function mount(props) {
  const { default: Modal } = await import('./ItemImportPreviewModal.vue')
  host = document.createElement('div')
  document.body.appendChild(host)
  events = { imported: [], close: 0, mapColumns: [] }
  app = createApp({
    render: () => h(Modal, {
      ...props,
      onImported: (r) => events.imported.push(r),
      onClose: () => { events.close++ },
      onMapColumns: (p) => events.mapColumns.push(p),
    }),
  })
  app.mount(host)
  await settle()
}
const settle = async (n = 4) => { for (let i = 0; i < n; i++) await nextTick() }
const all = (sel) => [...host.querySelectorAll(sel)]
const text = (sel) => (sel ? host.querySelector(sel)?.textContent : host.textContent)?.replace(/\s+/g, ' ').trim()
/** 子の要素ごとの文字を空白でつなぐ（隣り合う span の間に空白が無いので） */
const cells = (el) => [...el.children].map(c => c.textContent.replace(/\s+/g, ' ').trim()).filter(Boolean).join(' ')
const btn = (t) => all('button').find(b => b.textContent.includes(t))
const box = (t) => all('label').find(l => l.textContent.includes(t))?.querySelector('input')
const warn = (t) => all('.warn').find(w => w.querySelector('.warn-title')?.textContent.includes(t))
async function check(input, on = true) {
  input.checked = on
  input.dispatchEvent(new Event('change', { bubbles: true }))
  await settle()
}

const HEAD = '品目名,単位,単価,カテゴリ,エイリアス'

/** 作り物の計画。summary は空で始め、必要なところだけ足す */
function fakePlan(summary = {}, extra = {}) {
  return {
    mode: 'merge', aliasPolicy: 'keep', order: [], units: {}, prices: {}, categories: {}, codes: {},
    categoryCodes: {}, prevMonths: {}, lotSizes: {}, reorderPoints: {}, dictionary: {}, tagsA: {}, tagsB: {},
    axisNames: ['', ''], restoredTags: 0, manualItems: [], hasReorderColumn: false, hide: [], unhide: [],
    packHints: [],
    ...extra,
    summary: {
      hiddenChanges: { hide: 0, unhide: 0 }, added: ['A'], updated: [], unchanged: [], removed: [],
      truncated: [], skipped: [], errors: [], unreadable: [], columnMismatch: [], metaRows: [],
      codeCollisions: [], deletedSkipped: [], truncatedNames: [], aliasConflicts: [],
      categoryCodeChanges: [], axisNameChanges: [], duplicates: 0, rows: 1, total: 1,
      reorderPointsFromFile: false, reorderPointsCleared: [],
      ...summary,
    },
  }
}
/** 今の品目リストを置き換える（既定の足し込みだと前のテストの品目が残る） */
const load = (csv) => cfg.loadFromCSV(csv, { mode: 'replace' })
const err = (props) => Object.assign(new Error('読めません'), props)

beforeEach(async () => {
  localStorage.clear()
  vi.resetModules()
  Object.assign(hooks, { plan: null, mapped: null, apply: null, calls: [], confirm: true, busy: null, busyCalls: [] })
  const { useConfig } = await import('../composables/useConfig.js')
  cfg = useConfig()
  const { setFreeLimitsEnforced } = await import('../utils/planLimits.js')
  setFreeLimitsEnforced(false)
})
afterEach(() => { app?.unmount(); host?.remove(); app = null; host = null })

describe('見出しと出どころ', () => {
  it('ファイル名・PDF由来の印・今の登録件数を出す。列指定なら1行目の扱いも', async () => {
    load(`${HEAD}\n既存A,箱,1,野菜,`)
    await mount({ origin: 'pdf', csvText: `${HEAD}\nトマト,箱,120,野菜,`, filename: 'a.pdf' })
    expect(cells(host.querySelector('.src-line'))).toBe('a.pdf PDF/Excel 読み取り（β） 現在の登録：1件')
    app.unmount(); host.remove()
    await mount({ origin: 'mapped', csvText: 'トマト,箱', mapping: { name: 0, unit: 1 }, hasHeader: false })
    expect(text('.header-tag')).toBe('1行目からデータ')
    expect(host.querySelector('.beta-tag')).toBeNull()
  })
})

describe('計画へ渡す選択', () => {
  it('別名の扱いは選ぶまで「今のまま」で組み、削除した品目を入れるかも渡す', async () => {
    hooks.plan = () => fakePlan({ deletedSkipped: ['X'] })
    await mount({ csvText: 'x' })
    expect(hooks.calls.at(-1).opts).toMatchObject({
      mode: 'merge', aliasPolicy: 'keep', keepMeta: false, splitByCode: false, restoreDeleted: false,
    })
    await check(box('前に削除した品目も入れる'))
    expect(hooks.calls.at(-1).opts.restoreDeleted).toBe(true)
  })

  it('列指定は、見出しの行と名前の扱いを渡す（指定が無ければ渡さない）', async () => {
    hooks.mapped = () => fakePlan()
    await mount({ origin: 'mapped', csvText: 'x', mapping: { name: 0 }, hasHeader: false, headerRow: 2, headerNamed: false })
    expect(hooks.calls.at(-1).opts).toMatchObject({ hasHeader: false, headerRow: 2, headerNamed: false })
    app.unmount(); host.remove()
    await mount({ origin: 'mapped', csvText: 'x', mapping: { name: 0 } })
    expect(hooks.calls.at(-1).opts).not.toHaveProperty('headerRow')
    expect(hooks.calls.at(-1).opts).not.toHaveProperty('headerNamed')
  })
})

describe('1件も取り込めないとき', () => {
  it('取り込めなかった行を行番号の順に並べ、20行まで出す', async () => {
    hooks.plan = () => { throw err({
      errors: Array.from({ length: 22 }, (_, i) => ({ line: 10 + i, columnLabel: '単価', reason: '数でない' })),
      skipped: [{ line: 3, name: '', reason: '品目名が空' }, { line: 40, name: 'B', reason: '小計' }],
    }) }
    await mount({ csvText: 'x' })
    expect(text('.msg.error')).toBe('✗ 読めません')
    expect(text('.detail-head')).toBe('取り込めなかった行（24行）')
    const rows = all('.skip-row').map(cells)
    expect(rows.length).toBe(20)
    expect(rows[0]).toBe('3行目 — 品目名が空')
    expect(rows[1]).toBe('10行目 単価 数でない')
    expect(text('.skip-list .more')).toBe('ほか4行')
  })

  it('見出しが無いと分かったときだけ、1行目も品目にする方法を言う', async () => {
    const { IMPORT_ERROR_NO_HEADER } = await import('../utils/itemImport.js')
    hooks.plan = () => { throw err({ code: IMPORT_ERROR_NO_HEADER }) }
    await mount({ csvText: 'x' })
    expect(text('.msg-hint')).toContain('「1行目からデータ」')
    app.unmount(); host.remove()
    hooks.plan = () => { throw err({}) }
    await mount({ csvText: 'x' })
    expect(host.querySelector('.msg-hint')).toBeNull()
  })

  it('列指定へ渡すのは1回だけ。渡したあとは Escape で閉じない。中身が空なら渡せない', async () => {
    hooks.mapped = () => { throw err({}) }
    await mount({ origin: 'mapped', csvText: 'x', mapping: { name: 0 }, filename: 'f.csv' })
    btn('列の指定をやり直す').click(); btn('列の指定をやり直す').click(); await settle()
    expect(events.mapColumns).toEqual([{ csvText: 'x', filename: 'f.csv' }])
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    expect(events.close).toBe(0)
    app.unmount(); host.remove()
    hooks.plan = () => { throw err({}) }
    await mount({ csvText: '' })
    expect(btn('列を指定')).toBeUndefined()
  })
})

describe('取り込む', () => {
  it('取込で落ちたら理由を出し、列指定へも渡せる。ボタンは押せるまま', async () => {
    hooks.plan = () => fakePlan()
    hooks.apply = () => { throw new Error('保存できません') }
    await mount({ csvText: 'x' })
    btn('取り込む').click(); await settle()
    expect(text('.msg.error')).toBe('✗ 保存できません')
    expect(btn('列を指定して取り込む')).toBeTruthy()
    expect(btn('取り込む').disabled).toBe(false)
    expect(events.imported).toEqual([])
  })

  it('取込中はボタンを押せず「取り込み中…」。品目が多いときだけ先に描く', async () => {
    load(`${HEAD}\n既存A,箱,1,野菜,\n既存B,箱,1,野菜,`)
    hooks.plan = () => fakePlan()
    hooks.busy = new Promise(() => {})
    await mount({ csvText: 'x' })
    const go = all('.actions .btn-primary')[0]
    go.click(); await settle()
    expect(go.disabled).toBe(true)
    expect(go.textContent.replace(/\s+/g, ' ')).toContain('取り込み中…')
    expect(hooks.busyCalls).toEqual([{ paintFirst: true }])
  })

  it('品目が少なければ、先に描かずに始める', async () => {
    load(`${HEAD}\n既存A,箱,1,野菜,`)
    hooks.plan = () => fakePlan()
    await mount({ csvText: 'x' })
    btn('取り込む').click(); await settle()
    expect(hooks.busyCalls).toEqual([{ paintFirst: false }])
  })

  it('全入れ替えは最後にもう一度訊き、やめたら何も変えない', async () => {
    const { confirmMasterImport } = await import('../utils/masterImportWarning.js')
    load(`${HEAD}\n既存A,箱,1,野菜,\n既存B,箱,1,野菜,`)
    hooks.confirm = false
    await mount({ csvText: `${HEAD}\n新規,個,50,野菜,` })
    const replace = all('input[type=radio]')[1]
    await check(replace)
    await check(box('上記を理解したうえで'))
    btn('全入れ替えする').click(); await settle()
    expect(confirmMasterImport).toHaveBeenLastCalledWith(2)
    expect(events.imported).toEqual([])
    expect(cfg.config.order).toEqual(['既存A', '既存B'])
    hooks.confirm = true
    btn('全入れ替えする').click(); await settle()
    expect(cfg.config.order).toEqual(['新規'])
  })

  it('取込方法を選び直したら、全入れ替えの確認をやり直させる', async () => {
    load(`${HEAD}\n既存A,箱,1,野菜,`)
    await mount({ csvText: `${HEAD}\n新規,個,50,野菜,` })
    const [merge, replace] = all('input[type=radio]')
    await check(replace)
    await check(box('上記を理解したうえで'))
    expect(btn('全入れ替えする').disabled).toBe(false)
    await check(merge); await check(replace)
    expect(box('上記を理解したうえで').checked).toBe(false)
    expect(btn('全入れ替えする').disabled).toBe(true)
    expect(text('.danger-warn')).toContain('先に「データの書き出し › 品目」でバックアップを取ることをおすすめします。')
  })
})

describe('別名の衝突（作り物の計画）', () => {
  it('どちらを優先するか選ぶまで取り込めない。ファイル内の取り合いだけなら先の行の言い方', async () => {
    hooks.plan = (opts) => fakePlan({ aliasConflicts: [{ alias: 'とま', from: 'A', to: 'B', line: 3, kind: 'file' }] },
      { aliasPolicy: opts.aliasPolicy })
    await mount({ csvText: 'x' })
    expect(text('.alias-warn .warn-body')).toContain('ファイルの中で取り合っている別名も含みます。')
    expect(cells(host.querySelector('.conflict-list li'))).toBe('とま 3行目 ファイル内で重複 A → B')
    expect(all('.alias-opt')[0].textContent).toContain('先に出てきた行を優先する')
    expect(text('.blocked-note')).toBe('エイリアスの扱いを選ぶと取り込めます。')
    expect(btn('取り込む').disabled).toBe(true)
    await check(all('.alias-opt input')[1])
    expect(hooks.calls.at(-1).opts.aliasPolicy).toBe('takeover')
    expect(host.querySelector('.blocked-note')).toBeNull()
    expect(btn('取り込む').disabled).toBe(false)
  })

  it('既存の別名との衝突なら「今のままにする」', async () => {
    hooks.plan = () => fakePlan({ aliasConflicts: [
      { alias: 'とま', from: 'A', to: 'B', line: 3, kind: 'file' },
      { alias: 'れた', from: 'C', to: 'D', line: 4, kind: 'existing' },
    ] })
    await mount({ csvText: 'x' })
    expect(all('.alias-opt')[0].textContent).toContain('今のままにする')
  })
})

describe('警告（作り物の計画）', () => {
  it('削除した品目は8件まで名前を出し、入れると決めたら名前を隠す', async () => {
    hooks.plan = () => fakePlan({ deletedSkipped: Array.from({ length: 10 }, (_, i) => `削${i}`) })
    await mount({ csvText: 'x' })
    const w = () => warn('前に削除した品目')
    expect(w().querySelector('.warn-title').textContent.trim()).toBe('前に削除した品目が10件あるので、入れません')
    expect([...w().querySelectorAll('li')].map(l => l.textContent.trim()))
      .toEqual(['削0', '削1', '削2', '削3', '削4', '削5', '削6', '削7', 'ほか2件'])
    await check(box('前に削除した品目も入れる'))
    expect(w().querySelector('.warn-title').textContent.trim()).toBe('前に削除した品目も入れます')
    expect(w().querySelector('ul')).toBeNull()
  })

  it('同名・別コード、小計らしい行は、戻すと決めたら一覧を隠す', async () => {
    hooks.plan = () => fakePlan({
      codeCollisions: [{ line: 4, name: 'カップ', code: '9' }],
      metaRows: [{ line: 5, name: '小計', reason: '集計の行' }],
    })
    await mount({ csvText: 'x' })
    expect(text('.warn:has(input) ul')).toBe('4行目: カップ（コード 9）')
    expect(warn('品目ではない').querySelector('ul').textContent.trim()).toBe('5行目: 小計（集計の行）')
    await check(box('コードを名前に付けて'))
    expect(warn('コードを付けて別々に').querySelector('ul')).toBeNull()
    await check(box('これらも品目として'))
    expect(warn('小計・見出しらしい行も').querySelector('ul')).toBeNull()
  })

  it('読めなかった欄が無ければ「読めず」の件数を出さない', async () => {
    hooks.plan = () => fakePlan()
    await mount({ csvText: 'x' })
    expect(host.querySelector('.count-cell.warnc')).toBeNull()
    expect(all('.count-num').map(e => e.textContent)).toEqual(['1', '0', '0', '0', '0'])
  })

  it('列数の違う行は5行まで中身を出し、切り詰める文字数は切ったあとの長さ', async () => {
    hooks.plan = () => fakePlan({
      columnMismatch: Array.from({ length: 7 }, (_, i) => ({ line: i + 2, value: `a${i},b` })),
      truncatedNames: [{ line: 9, before: 'あいうえおか', after: 'あいう' }],
    })
    await mount({ csvText: 'x' })
    const cm = warn('列数がヘッダと違います')
    expect([...cm.querySelectorAll('li')].map(l => l.textContent.trim()))
      .toEqual(['2行目: a0,b', '3行目: a1,b', '4行目: a2,b', '5行目: a3,b', '6行目: a4,b', 'ほか2行'])
    expect(text('.limit-warn .warn-title')).toBe('1件の品目名を3文字に切り詰めます')
    expect(text('.limit-warn li')).toBe('9行目: あいう…')
  })

  it('分類コード・軸の名前・非表示・発注点の解除を書く', async () => {
    hooks.plan = () => fakePlan({
      categoryCodeChanges: [{ category: '野菜', before: null, after: '7' }, { category: '肉', before: '3', after: null }],
      axisNameChanges: [{ index: 1, before: '', after: '業者', source: '仕入先' }],
      hiddenChanges: { hide: 2, unhide: 1 },
      reorderPointsFromFile: true, reorderPointsCleared: ['A', 'B'],
    })
    await mount({ csvText: 'x' })
    const rows = all('.diff-row').map(cells)
    expect(rows).toEqual(['野菜 （なし） → 7', '肉 3 → （なし）', '並び替え② （未設定） → 業者'])
    const notes = all('.policy-note').map(p => p.textContent.replace(/\s+/g, ''))
    expect(notes[0]).toBe('「非表示」の列のとおりに、2品目を非表示・1品目を表示にします。')
    expect(notes[1]).toContain('（2件が解除対象）')
  })

  it('非表示の入れ替えが無ければ書かない', async () => {
    hooks.plan = () => fakePlan()
    await mount({ csvText: 'x' })
    expect(all('.policy-note').length).toBe(1)
  })

  it('無料プランの上限を超えた分は入らないと言い、超えなければ何件まで入るかを書く', async () => {
    const { setFreeLimitsEnforced, FREE_ITEM_LIMIT } = await import('../utils/planLimits.js')
    hooks.plan = () => fakePlan({ truncated: ['X', 'Y'], total: 150 })
    await mount({ csvText: 'x' })
    expect(text('.limit-warn .warn-title')).toBe(`無料プランの上限（${FREE_ITEM_LIMIT}品目）を超えています`)
    expect(text('.limit-warn .warn-body')).toBe('2件は取り込まれません。取込後も既存の品目は削除されません。')
    app.unmount(); host.remove()
    hooks.plan = () => fakePlan()
    await mount({ csvText: 'x' })
    expect(host.querySelector('.limit-note')).toBeNull()
    app.unmount(); host.remove()
    setFreeLimitsEnforced(true)
    await mount({ csvText: 'x' })
    expect(text('.limit-note')).toBe(`無料プランは${FREE_ITEM_LIMIT}品目まで登録できます（取込後 1/${FREE_ITEM_LIMIT}件）。`)
  })
})

describe('開け閉めする明細（作り物の計画）', () => {
  const PLAN = () => fakePlan({
    updated: [{ name: 'A', changes: [{ field: '単価', before: '', after: '100' }, { field: '単位', before: '箱', after: '' }] }],
    errors: [{ line: 4, columnLabel: '単価', name: 'B', reason: '数でない' }, { line: 5, columnLabel: '入数', name: '', reason: '負' }],
    skipped: [{ line: 6, name: '', reason: '品目名が空' }],
  })

  it('更新の中身は押すと開き、空の値は「（なし）」', async () => {
    hooks.plan = PLAN
    await mount({ csvText: 'x' })
    expect(host.querySelector('.diff-item')).toBeNull()
    btn('更新される品目の変更内容').click(); await settle()
    expect(all('.diff-item .diff-row').map(cells))
      .toEqual(['単価 （なし） → 100', '単位 箱 → （なし）'])
    expect(btn('更新される品目').textContent.trim()).toBe('▲ 更新される品目の変更内容（1件）')
  })

  it('取り込めなかった行は開いて始まり、押すと閉じる。品目名があれば添える', async () => {
    hooks.plan = PLAN
    await mount({ csvText: 'x' })
    const rows = () => all('.err-toggle + .skip-list .skip-row').map(cells)
    expect(rows()).toEqual(['4行目 単価（B） 数でない', '5行目 入数 負'])
    btn('取り込めなかった行').click(); await settle()
    expect(rows()).toEqual([])
  })

  it('除外した行は押すと開き、品目名が無ければ「—」', async () => {
    hooks.plan = PLAN
    await mount({ csvText: 'x' })
    btn('除外された行').click(); await settle()
    expect(cells(host.querySelector('.detail-toggle:not(.err-toggle) + .skip-list .skip-row'))).toBe('6行目 — 品目名が空')
  })
})

describe('閉じる', () => {
  it('外側を押す・Escape のどちらでも閉じる', async () => {
    hooks.plan = () => fakePlan()
    await mount({ csvText: 'x' })
    host.querySelector('.preview-sheet').click()
    host.querySelector('.modal-overlay').click()
    expect(events.close).toBe(1)
    app.unmount(); host.remove()
    await mount({ csvText: 'x' })
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    expect(events.close).toBe(1)
  })
})

describe('規格から読んだ入数（作り物の計画）', () => {
  const hint = (extra) => ({ name: 'A', text: '12入', caseSize: 12, ...extra })

  it('直した入数で入れる。1以下・使わないものは入れない', async () => {
    load(`${HEAD}\nA,本,1,野菜,\nB,本,1,野菜,\nC,本,1,野菜,`)
    hooks.plan = () => fakePlan({}, { packHints: [hint(), hint({ name: 'B', caseSize: 6 }), hint({ name: 'C', caseSize: 1 })] })
    hooks.apply = () => ({ mode: 'merge' })
    await mount({ csvText: 'x' })
    // 計画に単位が無ければ、今の品目リストの単位を出す
    expect(all('.pk-v').map(v => v.textContent.replace(/\s+/g, '')).every(t => t.includes('本'))).toBe(true)
    const inp = host.querySelector('[aria-label="Aのケース入数"]')
    inp.value = '24'; inp.dispatchEvent(new Event('input')); await settle()
    expect(inp.value).toBe('24')
    all('.pk-off')[1].click(); await settle()
    expect(all('.pk-row')[1].classList.contains('off')).toBe(true)
    expect(all('.pk-off')[1].getAttribute('aria-pressed')).toBe('true')
    btn('取り込む').click(); await settle()
    expect(cfg.config.lotSizes.A).toBe('24')
    expect(cfg.config.lotSizes.B).not.toBe('6')
    expect(cfg.config.lotSizes.C).not.toBe('1')
  })

  it('袋などの中の単位があれば、数を直すとケースの数を計算し直す。読めない数は0', async () => {
    hooks.plan = () => fakePlan({}, { packHints: [hint({ caseSize: 500, inner: { name: '袋', size: 50 } })], units: { A: '枚' } })
    await mount({ csvText: 'x' })
    expect(text('.pk-v b')).toBe('500')
    expect(text('.pk-v')).toContain('枚')
    const count = host.querySelector('[aria-label="Aの1ケースの袋の数"]')
    expect(count.value).toBe('10')
    count.value = '4'; count.dispatchEvent(new Event('input')); await settle()
    expect(text('.pk-v b')).toBe('200')
    const size = host.querySelector('[aria-label="Aの1袋の数"]')
    size.value = 'x'; size.dispatchEvent(new Event('input')); await settle()
    expect(text('.pk-v b')).toBe('0')
  })
})
