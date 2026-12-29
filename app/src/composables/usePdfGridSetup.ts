/**
 * PDFを表に均す画面（`PdfGridSetup.vue`）の中身。枚数と割り方を決め、組み上がった表をその場で直す。
 *
 * 直せるのは**値ではなく読み方**（枚数・割り方・行の高さ・列の境界・見出しから足す列）。
 * 読み方なら同じ紙の翌月にも効くので、そのままレシピとして残せる。
 * 画面は見せ方だけを持ち、ここは状態と操作だけを持つ（REF-001 で分けた）。
 */
import { ref, computed, watch, nextTick, type Ref } from 'vue'
import { pdfPagesToTable, rowsToCsv, suggestEdge, planLayout, pageHeads,
         oddRowIndexes, detectLayout, type GridHead } from '../utils/pdfGrid.js'
import type { GridLayout } from '../utils/pdfGridLayout.js'
import type { GridToken, PdfPage, PdfRawToken } from '../utils/pdfGridTokens.js'

/** 覚えている表の作り方（レシピ）。古いレシピは横の段の数（sections）だけを持つ */
export interface GridRecipe {
  layout?: { cols?: number | null, rows?: number | null } | null
  sections?: number | null
  rowFactor?: number | null
  edges?: readonly number[] | null
  heads?: readonly GridHead[] | null
}

/** 次の画面（列指定）へ渡すもの */
export interface GridReady {
  csvText: string
  grid: {
    layout: GridLayout
    sections: number
    rowFactor: number
    edges: readonly number[]
    heads: GridHead[]
  }
}

/**
 * 画面が受け取るもの。呼ぶ側の型はまちまち（レシピは保存先から読んだもの）なので unknown で受け、
 * 下の toPdfPages・toGridRecipe で絞ってから使う。
 */
export interface PdfGridSetupProps {
  pages: readonly unknown[]
  initial: unknown
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)

function toRawToken(v: unknown): PdfRawToken[] {
  if (!isObj(v)) return []
  const x = num(v.x), y = num(v.y)
  if (x === null || y === null) return []
  return [{ text: v.text, x, y, w: num(v.w) ?? undefined, h: num(v.h) ?? undefined }]
}

/** parsePdfFile が返したページ（生座標＋rotate）として読めるものだけにする */
export function toPdfPages(pages: readonly unknown[]): PdfPage[] {
  return pages.filter(isObj).map(p => ({
    tokens: Array.isArray(p.tokens) ? p.tokens.flatMap(toRawToken) : null,
    rotate: num(p.rotate),
  }))
}

/** 覚えている作り方として読めるものだけにする（読めなければ null = 覚えていない） */
export function toGridRecipe(v: unknown): GridRecipe | null {
  if (!isObj(v)) return null
  const lay = v.layout
  return {
    layout: isObj(lay) ? { cols: num(lay.cols), rows: num(lay.rows) } : null,
    sections: num(v.sections),
    rowFactor: num(v.rowFactor),
    edges: Array.isArray(v.edges) ? v.edges.flatMap(e => { const n = num(e); return n === null ? [] : [n] }) : null,
    heads: Array.isArray(v.heads)
      ? v.heads.flatMap(h => {
          if (!isObj(h)) return []
          const x = num(h.x), y = num(h.y)
          return x === null || y === null ? [] : [{ x, y }]
        })
      : null,
  }
}

/** 選んでいるセル */
export interface PickedCell { row: number, col: number }

// この画面の2つと、このあとの列指定（見出しの行）で3つ。人から見ると一続きの流れなので、
// 番号も通しで出す
export const TOTAL_STEPS = 3

// 行の高さの段階。文字の高さに対する倍率で持つので、紙が変わっても同じ手応えになる
export const ROW_STEPS: readonly number[] = [0.25, 0.35, 0.5, 0.7, 1.0, 1.4]

function layoutOf(grid: GridRecipe | null): GridLayout | null {
  if (!grid) return null
  if (grid.layout?.cols) return { cols: grid.layout.cols, rows: grid.layout.rows ?? 1 }
  if (grid.sections) return { cols: grid.sections, rows: 1 }
  return null
}
function sizeOf(l: GridLayout | null): number { return Math.max(1, (l?.cols ?? 1) * (l?.rows ?? 1)) }

/** 状態と、使う他の composable */
function _pdfGridSetupSetup(props: PdfGridSetupProps,
  { close, ready, countEl }: { close: () => void, ready: (p: GridReady) => void, countEl: Ref<HTMLElement | null> },) {
  const pages   = computed(() => toPdfPages(props.pages))
  const initial = computed(() => toGridRecipe(props.initial))
  const first   = initial.value

  // 段階。1 = 枚数と割り方 / 2 = 組み上がった表の直し
  const step = ref(first ? 2 : 1)

  const count   = ref(sizeOf(layoutOf(first)))
  const pickIdx = ref(0)        // 候補のどれを使っているか（図をタップで次へ）
  const rowStep = ref(Math.max(0, ROW_STEPS.indexOf(first?.rowFactor ?? 0.5)))
  const edges   = ref<number[] | null>(first?.edges ? [...first.edges] : null)   // null = 自動のまま
  const heads   = ref<GridHead[]>((first?.heads ?? []).map(h => ({ x: h.x, y: h.y })))
  const oddOnly = ref(false)   // そろっていない行だけを見る
  const detected = ref<{ cols: number, rows: number, count: number } | null>(null)    // 紙から見当てた割り方（当たれば人は数えなくていい）
  const pdfOpen  = ref(false)

  // 枚数に対する割り方の候補。並びは「紙に合っていそうな順」
  const plan = computed(() => planLayout(pages.value, count.value))
  const cands = computed(() => plan.value.candidates)
  const layout = computed<GridLayout>(() => {
    // レシピの割り方は、候補の順番より優先する（覚えた読み方をこちらで上書きしない）
    const fromRecipe = initial.value && pickIdx.value === 0 ? layoutOf(initial.value) : null
    if (fromRecipe && sizeOf(fromRecipe) === count.value) return fromRecipe
    const c = cands.value[pickIdx.value % Math.max(1, cands.value.length)]
    return c ? { cols: c.cols, rows: c.rows } : { cols: 1, rows: 1 }
  })

  const rowFactor = computed(() => ROW_STEPS[rowStep.value] ?? 0.5)

  /**
   * 紙の見出し帯（表の1行目より上）の語。
   *
   * 「○○店 ○月 冷凍」のように、**そのページの品目ぜんぶに効く情報が1ヵ所だけ**
   * 書かれていることがある。品目の行には無いので、表にするだけでは落ちる。
   * ここをタップして列に変えてしまえば、以降はCSVとまったく同じに扱える。
   */
  const headCands = computed(() => (pageHeads(pages.value, { rowFactor: rowFactor.value })[0] ?? []))
  const headOn = (t: GridHead): boolean => heads.value.some(h => h.x === t.x && h.y === t.y)
  const build = computed(() => {
    if (step.value >= 2) {
      return pdfPagesToTable(pages.value, {
        layout: layout.value, rowFactor: rowFactor.value, edges: edges.value, heads: heads.value,
      })
    }
    const rows: string[][] = [], none: readonly number[] = []
    return { rows, edges: none }
  })

  const rows     = computed(() => build.value.rows)
  const colCount = computed(() => rows.value.reduce((n, r) => Math.max(n, r.length), 0))
  const cell     = (r: readonly string[], i: number): string => r[i] ?? ''

  /**
   * そろっていない行。ずれを目で探させないための印。
   *
   * 先頭の数十行だけ見せていたときは、**後ろのページでずれていても気づけなかった**
   * （紙は何ページもあるのに、確かめられるのは1ページ目だけだった）。全行出したうえで、
   * あやしい行に印を付け、そこだけ見られるようにする。
   */
  const oddSet = computed(() => new Set(oddRowIndexes(rows.value, { ignoreRight: heads.value.length })))
  const isOdd  = (i: number): boolean => oddSet.value.has(i)

  // 表に出す行。番号は「全体の何行目か」を持ったまま絞る（絞ってから探せる）
  const shown = computed(() => {
    const all = rows.value.map((r, i) => ({ r, i }))
    return oddOnly.value ? all.filter(x => oddSet.value.has(x.i)) : all
  })

  const paperCols = computed(() => Math.max(0, colCount.value - heads.value.length))

  /**
   * いま選んでいるセル。
   *
   * 直し方のボタンを常に並べておくのをやめ、**ずれている場所をタップしてから**選ぶ形にした。
   * 「1行が2行に割れている」「2行が1行にくっついている」を常時出していたときは、
   * どちらが自分の紙の話なのか画面の前で考えることになり、そこで止まっていた。
   * 先に場所を指させば、あとは「それをどうしたいか」だけを選べばよくなる。
   */
  const picked = ref<PickedCell | null>(null)
  const pickedText = computed(() => {
    const p = picked.value
    if (!p) return ''
    return rows.value[p.row]?.[p.col] ?? ''
  })
  const canGo = computed(() => rows.value.length >= 2 && colCount.value >= 2)
  // 次へが押せない理由は、押せないボタンの隣に出す（押せないだけだと手が止まる）
  const blockedWhy = computed(() => {
    if (step.value < 2 || canGo.value) return ''
    if (!rows.value.length) return 'この紙からは表を組み立てられませんでした'
    return '列が1本しかありません'
  })
  const nextLabel = computed(() => (step.value < 2 ? '次へ' : 'この表で進む'))
  const backLabel = computed(() => (step.value > 1 ? '戻る' : 'やめる'))
  return {
    props, close, ready, countEl, pages, initial, first, step, count, pickIdx, rowStep, edges, heads, oddOnly, detected, pdfOpen, plan, cands,
    layout, rowFactor, headCands, headOn, build, rows, colCount, cell, oddSet, isOdd, shown, paperCols, picked, pickedText, canGo, blockedWhy,
    nextLabel, backLabel,
  }
}
type PdfGridSetupBaseAx = ReturnType<typeof _pdfGridSetupSetup>

/** 中の関数を使って作る状態（状態が揃ってから作る） */
function _pdfGridLateLate(ax: PdfGridSetupBaseAx) {
  const canSplit = (i: number): boolean => ax.step.value >= 2 &&
    suggestEdge(ax.pages.value, { layout: ax.layout.value, rowFactor: ax.rowFactor.value, edges: currentEdges(ax) }, i) !== null
  return { canSplit }
}
type PdfGridSetupAx = PdfGridSetupBaseAx & ReturnType<typeof _pdfGridLateLate>

/** PDFが開けたら、枚数と割り方を見当てて選択済みにしておく */
function onLoaded(ax: PdfGridSetupBaseAx, { readingPages }: { readingPages?: readonly { tokens: GridToken[] }[] | null }): void {
  if (ax.initial.value) return
  const d = detectLayout((readingPages ?? []).map(p => ({ tokens: p.tokens, rotate: 0 })))
  ax.detected.value = d
  if (d) { ax.count.value = d.count; ax.pickIdx.value = 0 }
  scrollCountIntoView(ax)
}

// 9枚の紙で「選択済みの9が画面の外」だと、いま直そうとしている混乱そのものになる
function scrollCountIntoView(ax: PdfGridSetupBaseAx): void {
  void nextTick(() => {
    const el = ax.countEl.value?.querySelector('.gs-num.on')
    el?.scrollIntoView?.({ block: 'nearest', inline: 'center' })
  })
}

function pickCount(ax: PdfGridSetupBaseAx, n: number): void {
  if (ax.count.value === n) return
  ax.count.value = n
  ax.pickIdx.value = 0
  ax.edges.value = null
  ax.picked.value = null
}

/** 自動の割り方が違ったときの逃げ道。候補を順に切り替える */
function cycleLayout(ax: PdfGridSetupBaseAx): void {
  if (ax.cands.value.length < 2) return
  ax.pickIdx.value = (ax.pickIdx.value + 1) % ax.cands.value.length
  ax.edges.value = null
  ax.picked.value = null
}

function toggleHead(ax: PdfGridSetupBaseAx, t: GridHead): void {
  ax.heads.value = ax.headOn(t)
    ? ax.heads.value.filter(h => !(h.x === t.x && h.y === t.y))
    : [...ax.heads.value, { x: t.x, y: t.y }]
  ax.picked.value = null
}

// 直した内容は「自動で決まった境界」から始める。触るまでは自動のまま任せる
function currentEdges(ax: PdfGridSetupBaseAx): number[] { return ax.edges.value ?? [...ax.build.value.edges] }

/** 左の列と合わせる（境界を1本消す） */
function mergeLeft(ax: PdfGridSetupBaseAx, i: number): void {
  if (i <= 0) return
  const next = currentEdges(ax)
  next.splice(i - 1, 1)
  ax.edges.value = next
  ax.picked.value = null
}

/** この列を分ける（紙の上でいちばん広く空いているところに境界を足す） */
function splitCol(ax: PdfGridSetupBaseAx, i: number): void {
  const cur = currentEdges(ax)
  const at = suggestEdge(ax.pages.value, { layout: ax.layout.value, rowFactor: ax.rowFactor.value, edges: cur }, i)
  if (at === null) return
  ax.edges.value = [...cur, at].sort((a, b) => a - b)
  ax.picked.value = null
}

function resetEdges(ax: PdfGridSetupBaseAx): void { ax.edges.value = null; ax.picked.value = null }

/**
 * 行の高さ。**向きに注意** ── 倍率を上げるほど、近い行どうしが1行にまとまる
 * （`rowTolOf` が「文字の高さ×倍率」を同じ行とみなす幅にしている）。
 * 以前のボタンはここが逆で、「2行に割れている」を押すとさらに割れていた。
 */
function fixRowSplit(ax: PdfGridSetupBaseAx): void { if (ax.rowStep.value < ROW_STEPS.length - 1) ax.rowStep.value++; ax.picked.value = null }

function fixRowStuck(ax: PdfGridSetupBaseAx): void { if (ax.rowStep.value > 0) ax.rowStep.value--; ax.picked.value = null }

function tapCell(ax: PdfGridSetupBaseAx, row: number, col: number): void {
  const p = ax.picked.value
  ax.picked.value = p && p.row === row && p.col === col ? null : { row, col }
}

/* ---------------- 下の 戻る / 次へ ---------------- */

function back(ax: PdfGridSetupBaseAx): void {
  // 覚えている読み方で開いたときも、枚数へは戻れる（その紙で枚数が違うことがある）
  if (ax.step.value > 1) { ax.step.value--; ax.picked.value = null; scrollCountIntoView(ax) }
  else ax.close()
}

function next(ax: PdfGridSetupBaseAx): void {
  if (ax.step.value < 2) { ax.step.value = 2; ax.picked.value = null; return }
  if (!ax.canGo.value) return
  ax.ready({
    csvText: rowsToCsv(ax.rows.value),
    // 「この表の作り方」。そのままレシピへ入り、次に同じ紙が来たら問いが出ない。
    // sections も残すのは、layout を知らない古い読み手のため（横の段の数）
    grid: {
      layout: { ...ax.layout.value }, sections: ax.layout.value.cols,
      rowFactor: ax.rowFactor.value, edges: ax.build.value.edges,
      // 値ではなく**位置**を残す。「○月」は翌月変わるので、毎回そこから読む
      heads: ax.heads.value.map(h => ({ ...h })),
    },
  })
}

/** Escape・端末の戻る。開いている物を1枚ずつ閉じる */
function onEscape(ax: PdfGridSetupBaseAx): void {
  if (ax.pdfOpen.value) ax.pdfOpen.value = false
  else if (ax.step.value > 1 && !ax.initial.value) back(ax)
  else ax.close()
}

export function usePdfGridSetup(...args: Parameters<typeof _pdfGridSetupSetup>) {
  const base = _pdfGridSetupSetup(...args)
  const ax = { ...base, ..._pdfGridLateLate(base) }
  const bind = <A extends unknown[], R>(f: (ax: PdfGridSetupAx, ...a: A) => R) => (...a: A): R => f(ax, ...a)
  // 枚数や割り方を変えたら、表はその場で組み直る（段階を戻らなくても結果が見える）
  watch([ax.count, ax.pickIdx], () => { if (ax.step.value >= 2) ax.picked.value = null })
  watch([ax.rowStep, ax.edges], () => { ax.oddOnly.value = false })
  return {
    step: ax.step, count: ax.count, rowStep: ax.rowStep, edges: ax.edges, oddOnly: ax.oddOnly, detected: ax.detected, pdfOpen: ax.pdfOpen,
    picked: ax.picked, cands: ax.cands, layout: ax.layout, headCands: ax.headCands, rows: ax.rows, colCount: ax.colCount, oddSet: ax.oddSet,
    shown: ax.shown, paperCols: ax.paperCols, pickedText: ax.pickedText, canGo: ax.canGo, blockedWhy: ax.blockedWhy, nextLabel: ax.nextLabel,
    backLabel: ax.backLabel, onLoaded: bind(onLoaded), pickCount: bind(pickCount), cycleLayout: bind(cycleLayout), headOn: ax.headOn,
    toggleHead: bind(toggleHead), cell: ax.cell, isOdd: ax.isOdd, mergeLeft: bind(mergeLeft), splitCol: bind(splitCol), canSplit: ax.canSplit,
    resetEdges: bind(resetEdges), fixRowSplit: bind(fixRowSplit), fixRowStuck: bind(fixRowStuck), tapCell: bind(tapCell), back: bind(back),
    next: bind(next), onEscape: bind(onEscape),
  }
}
