// 分類先ホイール（縦回転）の動き: 位置・慣性・端の重さ・帯と開いた形・指の操作（REF-001 で AxisAssignFocus.vue から移した）。
// 振り分け済みのシートと「＋ 分類先を追加」を開くのは画面側（openAssigned・openAdd を受け取る）。
import { ref, computed } from 'vue'
import type { ComputedRef } from 'vue'

export interface WheelCard {
  name: string
  idx: number
  slot: number
  centre: boolean
  add: boolean
  count: number
  style: Record<string, string | number>
}

export interface GroupWheelDeps {
  /** 分類先の名前（ホイールの枠の順） */
  groups: ComputedRef<string[]>
  /** 分類先 → 入っている品目の数 */
  groupCount: ComputedRef<Record<string, number>>
  reduceMotion: boolean
  /** 件数のカードから振り分け済みを開く（fromPointer = 指のタップで開いた） */
  openAssigned: (slot: number | null, opts?: { fromPointer?: boolean }) => void
  /** 「＋ 分類先を追加」を開く */
  openAdd: (opts?: { fromPointer?: boolean }) => void
}

/** 状態と、使う他の composable */
function _groupWheelSetup({ groups, groupCount, reduceMotion, openAssigned, openAdd }: GroupWheelDeps) {
  // 動くたびに変わる値（画面には出さない）。関数どうしで同じものを読み書きする
  const lv: { _fanRaf: number, _dragging: boolean, _vel: number, _glideRaf: number, _wheelPointerId: number | null, _wheelTapSlot: number | null, _wheelTravel: number, _wheelDownY: number, _wheelShift: number, _wheelPointerType: string, _wheelSamples: { y: number, time: number }[], _countTapSlot: number | null, _countJustOpened: boolean } = {
    _fanRaf: 0, _dragging: false, _vel: 0, _glideRaf: 0, _wheelPointerId: null, _wheelTapSlot: null, _wheelTravel: 0, _wheelDownY: 0, _wheelShift: 0, _wheelPointerType: '', _wheelSamples: [], _countTapSlot: null, _countJustOpened: false,
  }
  // ── 分類先ホイール（縦回転）────────────────────────────────────
  // 実運用で分類先は20件近くある。一覧から選ぶ形だと、選ぶたびに品目一覧との
  // 往復が要る。回して選ぶ形にすると往復が消え、いま何に振り分けているかも常に見える。
  // 縦にしたのは、19件を横で送るのが現実的でないため（縦は勢いで遠くまで飛ばせる）。
  const STEP = 19          // カード1枚あたりの角度
  const VISIBLE = 4        // 中央から前後いくつ描くか
  const CARD_H = 56
  const RADIUS = Math.round((CARD_H / 2) / Math.tan((STEP / 2) * Math.PI / 180))

  // 端の外へどれだけ出せるか（カード何枚分）と、その間の重さ。
  // 一周させると「どこから見始めたか」が消え、20件近い分類先では同じ名前が
  // 何度も通り過ぎて探し疲れる。端は端として止める。湾曲は残す。
  const OVER_MAX = 0.5, OVER_DAMP = 0.34
  const pos = ref(0)                                   // 位置。0〜枠数-1の間。小数＝回転中

  /**
   * ホイールの枠は「分類先の数 ＋ 1」。**末尾の1枠が「＋ 分類先を追加」**。
   *
   * 追加はホイール右のレールに置いていたが、**回している指の外**にあるので、
   * 作りたくなるたびに指を移す。回した先に「次はここに足せる」が見えているほうが、
   * 探す・作るがひと続きになる。0件のときも同じ ── 空の円筒ではなく、
   * 最初から1枚だけ「＋」のカードが座っている。
   */
  const slotCount = computed(() => groups.value.length + 1)
  const addSlot   = computed(() => groups.value.length)
  // 「＋」の枠に居る間は振り分け先が無い（品目を入れる相手ではない）
  const onAddSlot = computed(() => Math.round(pos.value) >= addSlot.value)
  // 開き具合。1で扇状に開き、0で中央へ重なって畳まれる。高さの変化と同じ時間で動かすので
  // 開閉が「伸び縮み」ではなく「カードが開く／閉じる」動きに見える。
  const fan = ref(1)
  const wheelCards = computed(() => {
    const n = slotCount.value                          // 末尾の1枠は「＋ 分類先を追加」
    const out: WheelCard[] = []
    // 1件だけは同じ名前を上下へ複製しない。2件以上は現在位置の前後の枠を描くが、
    // 端の外は描かない（先頭と末尾はつながない）。上や下にカードが無いことが、
    // そのまま「ここが端」の合図になる。
    // 畳みきった帯では周りのカードが中央へ完全に重なる。透明でも同じ3D位置に居ると
    // 手前後の判定が曖昧になり、中央の件数を押しても後ろのカードへ吸われる。
    // 見えていない間はDOMからも外し、押せる相手を中央の1枚だけにする。
    const single = n === 1 || fan.value <= 0.001
    const base = Math.round(pos.value)
    const from = single ? 0 : -VISIBLE
    const to   = single ? 0 : VISIBLE
    for (let k = from; k <= to; k++) {
      const slot = n === 1 ? 0 : base + k
      if (slot < 0 || slot > n - 1) continue            // 端の外は無い
      const idx = n === 1 ? 0 : slot
      const add = idx >= addSlot.value
      const name = add ? '' : (groups.value[idx] ?? '')
      const offset = n === 1 ? 0 : slot - pos.value
      const angle = offset * STEP * fan.value
      if (Math.abs(angle) > 62) continue
      const centre = Math.abs(offset) < 0.5
      out.push({
        name, idx, slot, centre, add,
        count: add ? 0 : (groupCount.value[name] || 0),
        style: {
          transform: `rotateX(${-angle}deg) translateZ(${RADIUS}px)`,
          opacity: centre ? 1 : Math.max(0, 1 - Math.abs(offset) / (VISIBLE + 0.4)) * fan.value,
          zIndex: 100 - Math.round(Math.abs(offset) * 10),
          // 畳んでいる間、重なって見えない周りのカードは触らせない。中央の1枚だけは常に
          // 押せるままにして、展開しなくても件数から振り分け済みを開けるようにする。
          pointerEvents: centre || fan.value > 0.6 ? 'auto' : 'none',
        },
      })
    }
    return out
  })

  // 面積は2段階。触った方へ寄せる。
  //   band … 品目を入れている時間。分類先は1枚だけ残す
  //   open … 分類先を探している時間。探しているのだから広く見せる
  // 途中の高さを挟むと、回し終わりに「一度縮んでまた動く」段が増え、どこで
  // 止まったのかが読み取りにくい。段は「入れている」「探している」の2つだけにする。
  // 開いた高さはカード3枚分（中央＋前後1枚）。5枚見えると品目一覧が狭くなりすぎる（User指示 2026-09-25）。
  const BAND_H = 56, OPEN_MIN = 168, OPEN_MAX = 184, PANEL_MS = 350
  const wheelState = ref<'band' | 'open'>('open')                       // 'band' | 'open'
  const banded = computed(() => wheelState.value === 'band')
  // 指で回す。慣性が無いと20件近くを探せない。
  const PX_PER_CARD = 46
  // タップかどうかは「押した点からどれだけ離れたか」で見る。
  // 以前は指の移動距離の合計（経路長）で見ていたが、coalesced events は同じ場所を
  // 押さえている間も細かい揺れを刻み続けるため、指が動いていなくても合計はすぐ伸びる。
  // 件数のタップがそれで回転扱いになり、長く押さないと開かなかった。
  // 経路長は「行って戻る回し方」を弾く保険としてだけ併用する。
  const TAP_SLOP = 12
  const TAP_PATH_MAX = 48
  const FRAME_MS = 1000 / 60
  const VELOCITY_WINDOW_MS = 120
  const MAX_GLIDE_SPEED = 1.45
  const TOUCH_FLING_BOOST = 1.25
  const GLIDE_FRICTION = 0.94
  // 件数は「その分類先の振り分け済みを開く」入口。**どのカードのものでも**開く。
  //
  // もとは中央カードの件数だけを入口にしていたが、慣性で回っている最中は、指が着いた
  // 瞬間にはもう別のカードが中央になっていることがある。人は**見えている数字**を狙って
  // 押しているのに、判定を「いま中央か」で行うので、押した数字とは無関係に外れていた。
  // 触った数字がその人の意図なので、そのカードの一覧を開く（User報告 2026-09-04）。
  const isCountTap = (e: Event): boolean => e.target instanceof Element && !!e.target.closest('.af-gcount')
  const pointerMatches = (e: PointerEvent, id: number | null): boolean => id == null || e.pointerId == null || e.pointerId === id
  return {
    groups, groupCount, reduceMotion, openAssigned, openAdd, STEP, VISIBLE, CARD_H, RADIUS, OVER_MAX, OVER_DAMP, pos, slotCount, addSlot,
    onAddSlot, fan, wheelCards, BAND_H, OPEN_MIN, OPEN_MAX, PANEL_MS, wheelState, banded, PX_PER_CARD, TAP_SLOP, TAP_PATH_MAX, FRAME_MS,
    VELOCITY_WINDOW_MS, MAX_GLIDE_SPEED, TOUCH_FLING_BOOST, GLIDE_FRICTION, isCountTap, pointerMatches, lv,
  }
}
type GroupWheelBaseAx = ReturnType<typeof _groupWheelSetup>

/** 中の関数を使って作る状態（状態が揃ってから作る） */
function _groupWheelLate(ax: GroupWheelBaseAx) {
  const targetIdx = computed(() => (ax.onAddSlot.value ? -1 : clampIndex(ax, Math.round(ax.pos.value))))
  const target = computed(() => targetIdx.value >= 0 ? (ax.groups.value[targetIdx.value] ?? '') : '')
  const wheelAriaLabel = computed(() => {
    if (!ax.groups.value.length) return '分類先はまだありません。回すと追加の枠が出ます'
    if (ax.onAddSlot.value) return '分類先ホイール。現在 分類先を追加。上下矢印キーで変更'
    if (ax.groups.value.length === 1) return `分類先。現在 ${target.value}`
    return `分類先ホイール。現在 ${target.value}。上下矢印キーで変更`
  })

  const wheelH = computed(() => ax.banded.value ? ax.BAND_H : openHeight(ax))
  return { targetIdx, target, wheelAriaLabel, wheelH }
}
type GroupWheelAx = GroupWheelBaseAx & ReturnType<typeof _groupWheelLate>

function maxPos(ax: GroupWheelBaseAx): number { return Math.max(0, ax.slotCount.value - 1) }

function clampPos(ax: GroupWheelBaseAx, p: number): number { return Math.max(0, Math.min(maxPos(ax), p)) }

function clampIndex(ax: GroupWheelBaseAx, i: number): number {
  const n = ax.groups.value.length
  return n > 0 ? Math.max(0, Math.min(n - 1, i)) : -1
}

// 端を越えた分はゴムのように重くし、離したら必ず端へ戻す
function nudgePos(ax: GroupWheelBaseAx, d: number): void {
  const max = maxPos(ax)
  let p = ax.pos.value + d
  if (p < 0)        p = ax.pos.value <= 0   ? ax.pos.value + d * ax.OVER_DAMP : p * ax.OVER_DAMP
  else if (p > max) p = ax.pos.value >= max ? ax.pos.value + d * ax.OVER_DAMP : max + (p - max) * ax.OVER_DAMP
  ax.pos.value = Math.max(-ax.OVER_MAX, Math.min(max + ax.OVER_MAX, p))
}

function openHeight(ax: GroupWheelBaseAx): number {
  const h = typeof window === 'undefined' ? 640 : window.innerHeight
  return Math.max(ax.OPEN_MIN, Math.min(Math.round(h * 0.3), ax.OPEN_MAX))
}

function tweenFan(ax: GroupWheelBaseAx, to: number): void {
  cancelAnimationFrame(ax.lv._fanRaf)
  if (ax.reduceMotion) { ax.fan.value = to; return }
  const from = ax.fan.value, t0 = performance.now(), D = ax.PANEL_MS
  const step = () => {
    const t = Math.min(1, (performance.now() - t0) / D)
    const e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2
    ax.fan.value = from + (to - from) * e
    if (t < 1) ax.lv._fanRaf = requestAnimationFrame(step)
  }
  ax.lv._fanRaf = requestAnimationFrame(step)
}

function setWheelState(ax: GroupWheelBaseAx, next: 'band' | 'open'): void {
  if (ax.wheelState.value === next) return
  const wasBand = ax.banded.value
  ax.wheelState.value = next
  if (ax.banded.value !== wasBand) tweenFan(ax, ax.banded.value ? 0 : 1)
}

function slotFromTarget(targetEl: EventTarget | null): number | null {
  const card = targetEl instanceof Element ? targetEl.closest('[data-slot]') : null
  const slot = Number(card?.getAttribute('data-slot'))
  return Number.isFinite(slot) ? slot : null
}

function wheelEventTime(e: { timeStamp?: number } | null | undefined): number {
  const t = Number(e?.timeStamp)
  return Number.isFinite(t) && t >= 0 ? t : performance.now()
}

function rememberWheelPoint(ax: GroupWheelBaseAx, y: number, time: number): void {
  if (!Number.isFinite(y)) return
  const previous = ax.lv._wheelSamples[ax.lv._wheelSamples.length - 1]
  const t = previous ? Math.max(previous.time, time) : time
  if (previous && previous.y === y && previous.time === t) return
  ax.lv._wheelSamples.push({ y, time: t })
  const cutoff = t - ax.VELOCITY_WINDOW_MS
  // 窓の直前を1点残す。スマホがpointermoveをまとめて通知しても、窓の端から
  // 指を離すまでの距離を失わず速度へ換算できる。
  while (ax.lv._wheelSamples.length > 2 && (ax.lv._wheelSamples[1]?.time ?? cutoff) < cutoff) ax.lv._wheelSamples.shift()
}

function estimateWheelVelocity(ax: GroupWheelBaseAx): number {
  if (ax.lv._wheelSamples.length < 2) return 0
  const last = ax.lv._wheelSamples[ax.lv._wheelSamples.length - 1]
  let first = ax.lv._wheelSamples[0]
  if (!last || !first) return 0
  const cutoff = last.time - ax.VELOCITY_WINDOW_MS
  for (const sample of ax.lv._wheelSamples) {
    if (sample.time >= cutoff) { first = sample; break }
  }
  const dt = last.time - first.time
  if (dt < 8) return 0
  const slots = -(last.y - first.y) / ax.PX_PER_CARD
  const boost = ax.lv._wheelPointerType === 'touch' ? ax.TOUCH_FLING_BOOST : 1
  return Math.max(-ax.MAX_GLIDE_SPEED, Math.min(ax.MAX_GLIDE_SPEED, slots / (dt / ax.FRAME_MS) * boost))
}

function applyWheelPoint(ax: GroupWheelBaseAx, point: PointerEvent): void {
  const y = Number(point?.clientY)
  if (!Number.isFinite(y)) return
  const previous = ax.lv._wheelSamples[ax.lv._wheelSamples.length - 1]
  if (previous) {
    const dy = y - previous.y
    ax.lv._wheelTravel += Math.abs(dy)
    ax.lv._wheelShift = Math.abs(y - ax.lv._wheelDownY)
    if (ax.groups.value.length > 1) nudgePos(ax, -dy / ax.PX_PER_CARD)
  }
  rememberWheelPoint(ax, y, wheelEventTime(point))
  ax.lv._vel = ax.groups.value.length > 1 ? estimateWheelVelocity(ax) : 0
}

function wheelMovePoints(e: PointerEvent): PointerEvent[] {
  let points: PointerEvent[] = []
  try { points = e.getCoalescedEvents?.() ?? [] } catch { /* 未対応WebView */ }
  if (!points.length) return [e]
  const last = points[points.length - 1]
  if (!last) return [e]
  return last.clientY === e.clientY && wheelEventTime(last) === wheelEventTime(e)
    ? points
    : [...points, e]
}

function onWheelDown(ax: GroupWheelBaseAx, e: PointerEvent): void {
  if (ax.lv._dragging || e.isPrimary === false) return
  ax.lv._countJustOpened = false
  // 件数を押したかどうかは、ここで（押した瞬間の要素で）控える。
  // click は Pointer Capture で target が stage へ置き換わるうえ、回転中はカードが
  // 指の下から動くので、click では「どの数字を押したか」が分からない。
  // ここで早期returnせずに通常の経路へ乗せるのは、件数の上から指を滑らせたときに
  // ホイールが回らなくなるのを避けるため（押し切ったかどうかは pointerup で決める）。
  ax.lv._countTapSlot = ax.isCountTap(e) ? slotFromTarget(e.target) : null
  // 件数を押しただけでは面積を変えない。帯に畳んで品目を入れている最中に
  // 開いても、閉じたときに一覧の位置がずれないようにする。
  // 指が滑って本当の回転になったら、そこで広げる（onWheelMove）。
  if (ax.lv._countTapSlot == null) setWheelState(ax, 'open')
  ax.lv._dragging = true; ax.lv._vel = 0
  ax.lv._wheelPointerId = e.pointerId ?? null
  ax.lv._wheelPointerType = e.pointerType || 'mouse'
  ax.lv._wheelSamples = []
  rememberWheelPoint(ax, Number(e.clientY), wheelEventTime(e))
  ax.lv._wheelTapSlot = slotFromTarget(e.target)
  ax.lv._wheelDownY = Number(e.clientY) || 0
  ax.lv._wheelShift = 0
  ax.lv._wheelTravel = 0
  cancelAnimationFrame(ax.lv._glideRaf)
  ax.lv._glideRaf = 0
  const stage = e.currentTarget
  if (ax.lv._wheelPointerId != null && stage instanceof Element) stage.setPointerCapture?.(ax.lv._wheelPointerId)
}

function onWheelMove(ax: GroupWheelBaseAx, e: PointerEvent): void {
  if (!ax.lv._dragging || !ax.pointerMatches(e, ax.lv._wheelPointerId)) return
  if (e.cancelable) e.preventDefault()
  for (const point of wheelMovePoints(e)) applyWheelPoint(ax, point)
  // 件数から指が滑ったら、そこからは普通の回転として扱う
  if (ax.lv._countTapSlot != null && ax.lv._wheelShift > ax.TAP_SLOP) {
    ax.lv._countTapSlot = null
    setWheelState(ax, 'open')
  }
}

function finishWheelGesture(ax: GroupWheelBaseAx, e: PointerEvent, cancelled: boolean): void {
  if (!ax.lv._dragging || !ax.pointerMatches(e, ax.lv._wheelPointerId)) return
  // pointerupの座標と時刻も速度窓へ入れる。指を止めてから離した場合は慣性を
  // 弱めつつ、pointermoveの最後の1pxだけで全速度が消えるスマホ特有の偏りを避ける。
  if (!cancelled) applyWheelPoint(ax, e)
  const pointerId = ax.lv._wheelPointerId
  const tap = !cancelled && ax.lv._wheelShift <= ax.TAP_SLOP && ax.lv._wheelTravel <= ax.TAP_PATH_MAX
  const tapSlot   = tap ? ax.lv._wheelTapSlot : null
  const countSlot = tap ? ax.lv._countTapSlot : null
  const releaseVelocity = ax.lv._vel
  ax.lv._dragging = false
  ax.lv._wheelPointerId = null
  ax.lv._wheelPointerType = ''
  ax.lv._wheelSamples = []
  ax.lv._wheelTapSlot = null
  ax.lv._countTapSlot = null
  ax.lv._wheelTravel = 0
  ax.lv._wheelShift = 0
  const stage = e.currentTarget
  try { if (pointerId != null && stage instanceof Element) stage.releasePointerCapture?.(pointerId) } catch { /* 既に外れている */ }
  // Pointer Capture中のtapはclickのtargetがstageへ置き換わるため、down時の
  // 物理slotをpointerupで確定する。
  if (countSlot != null) {
    ax.openAssigned(countSlot, { fromPointer: true })
    return
  }
  if (tapSlot != null) {
    if (tapSlot >= ax.addSlot.value) { selectWheelSlot(ax, tapSlot); ax.openAdd({ fromPointer: true }); return }
    selectWheelSlot(ax, tapSlot)
    return
  }
  if (cancelled) {
    stopWheelAtNearest(ax)
    return
  }
  ax.lv._vel = releaseVelocity
  glide(ax)
}

// 件数の押下をclickだけに頼らない。3Dで重ねたカードやPointer Captureが絡むと、
// 端末によってはclickのtargetがstageへ置き換わり、件数buttonまで届かない。
// 押し始めが件数で、指がほとんど動かずに離れたなら、その時点で開く
// （判定は finishWheelGesture の countSlot）。
function onWheelUp(ax: GroupWheelBaseAx, e: PointerEvent): void { finishWheelGesture(ax, e, false) }

function onWheelCancel(ax: GroupWheelBaseAx, e: PointerEvent): void { finishWheelGesture(ax, e, true) }

// 位置は動かさずに、回転だけ止める。指が触れている最中に pos を動かすと、
// カードが指の下から逃げる。
function freezeWheel(ax: GroupWheelBaseAx): void {
  cancelAnimationFrame(ax.lv._glideRaf)
  ax.lv._glideRaf = 0
  ax.lv._vel = 0
  ax.lv._wheelSamples = []
}

function stopWheelAtNearest(ax: GroupWheelBaseAx): void {
  freezeWheel(ax)
  ax.pos.value = ax.slotCount.value <= 1 ? 0 : clampPos(ax, Math.round(ax.pos.value))
}

// 一覧のpointerdownでは回転位置だけを固定する。ここで高さも畳むと、特に
// reduced-motion時に押した行がpointerup前に移動しclickを失う。
function onListPointerDown(ax: GroupWheelBaseAx): void {
  if (ax.lv._dragging) return
  stopWheelAtNearest(ax)
}

function onListCommit(ax: GroupWheelBaseAx): void {
  if (ax.lv._dragging) return
  stopWheelAtNearest(ax)
  // 分類先が0件でも畳む。帯には「＋ 分類先を追加」の1枚が残るので、追加の入口は消えない。
  setWheelState(ax, 'band')
}

function glide(ax: GroupWheelBaseAx): void {
  cancelAnimationFrame(ax.lv._glideRaf)
  if (ax.groups.value.length <= 1) {
    ax.pos.value = 0; ax.lv._vel = 0; ax.lv._glideRaf = 0; return
  }
  if (ax.reduceMotion) {
    ax.pos.value = clampPos(ax, Math.round(ax.pos.value)); ax.lv._vel = 0; ax.lv._glideRaf = 0; return
  }
  const max = maxPos(ax)
  let lastFrame = performance.now()
  const step = (now: number) => {
    const elapsed = Number.isFinite(now) ? now - lastFrame : ax.FRAME_MS
    const frameScale = Math.max(0.5, Math.min(2, elapsed / ax.FRAME_MS || 1))
    lastFrame = Number.isFinite(now) ? now : lastFrame + ax.FRAME_MS
    ax.pos.value += ax.lv._vel * frameScale
    ax.lv._vel *= Math.pow(ax.GLIDE_FRICTION, frameScale)
    // 端の外まで流れたら、そこで勢いを捨てて端へ戻す（跳ね返さず、寄せて止める）
    if (ax.pos.value < 0 || ax.pos.value > max) {
      const edge = ax.pos.value < 0 ? 0 : max
      ax.lv._vel = 0
      const backRate = 1 - Math.pow(1 - 0.3, frameScale)
      ax.pos.value += (edge - ax.pos.value) * backRate
      if (Math.abs(edge - ax.pos.value) < 0.002) {
        ax.pos.value = edge; ax.lv._glideRaf = 0; return
      }
      ax.lv._glideRaf = requestAnimationFrame(step)
      return
    }
    if (Math.abs(ax.lv._vel) < 0.008) {                    // 止まりかけたら一番近い枠へ吸い付く
      const snap = clampPos(ax, Math.round(ax.pos.value))
      const snapRate = 1 - Math.pow(1 - 0.28, frameScale)
      ax.pos.value += (snap - ax.pos.value) * snapRate
      if (Math.abs(snap - ax.pos.value) < 0.002) {
        ax.pos.value = snap; ax.lv._vel = 0; ax.lv._glideRaf = 0; return
      }
    }
    ax.lv._glideRaf = requestAnimationFrame(step)
  }
  ax.lv._glideRaf = requestAnimationFrame(step)
}

// 狙った枠へ回す。慣性に任せると行き過ぎるので、距離を詰める形で寄せて必ずそこで止める。
function spinTo(ax: GroupWheelBaseAx, slot: number): void {
  cancelAnimationFrame(ax.lv._glideRaf)
  ax.lv._glideRaf = 0
  ax.lv._vel = 0
  if (ax.slotCount.value <= 1) { ax.pos.value = 0; return }
  const dest = clampPos(ax, slot)
  if (ax.reduceMotion) { ax.pos.value = dest; return }
  const step = () => {
    ax.pos.value += (dest - ax.pos.value) * 0.18
    if (Math.abs(dest - ax.pos.value) < 0.002) {
      ax.pos.value = dest; ax.lv._glideRaf = 0; return
    }
    ax.lv._glideRaf = requestAnimationFrame(step)
  }
  ax.lv._glideRaf = requestAnimationFrame(step)
}

function selectWheelSlot(ax: GroupWheelBaseAx, slot: number): void {
  setWheelState(ax, 'open')
  if (!Number.isFinite(slot) || Math.abs(slot - ax.pos.value) < 0.002) return
  spinTo(ax, slot)
}

// 中央以外をタップしたらそこまで回す（1枚ずつ送らせない）
function onWheelClick(ax: GroupWheelBaseAx, e: MouseEvent): void {
  if (ax.isCountTap(e)) {
    // 指の操作は pointerup で確定済み。同じタップの click まで拾うと二重に効く。
    // ただしキーボード（Enter / Space）は click しか来ないので、そこは通す。
    if (ax.lv._countJustOpened) { ax.lv._countJustOpened = false; return }
    ax.openAssigned(slotFromTarget(e.target))
    ax.lv._countJustOpened = false
    return
  }
  const slot = slotFromTarget(e.target)
  if (slot == null) return
  selectWheelSlot(ax, slot)
  if (slot >= ax.addSlot.value) ax.openAdd()
}

function onWheelKeydown(ax: GroupWheelBaseAx, e: KeyboardEvent): void {
  if (e.target !== e.currentTarget || !['ArrowUp', 'ArrowDown'].includes(e.key)) return
  e.preventDefault()
  selectWheelSlot(ax, clampPos(ax, Math.round(ax.pos.value) + (e.key === 'ArrowUp' ? -1 : 1)))
}

/** 件数から振り分け済みを開いた直後（同じタップの click を二重に効かせない） */
function noteCountOpened(ax: GroupWheelBaseAx): void { ax.lv._countJustOpened = true }

/** 指で回している最中か */
function isDragging(ax: GroupWheelBaseAx): boolean { return ax.lv._dragging }

/** 回転の勢いだけを止める（位置と指の記録はそのまま） */
function stopGlide(ax: GroupWheelBaseAx): void { cancelAnimationFrame(ax.lv._glideRaf); ax.lv._glideRaf = 0; ax.lv._vel = 0 }

/** 画面を閉じたとき */
function dispose(ax: GroupWheelBaseAx): void {
  ax.lv._dragging = false
  ax.lv._wheelPointerId = null
  ax.lv._wheelPointerType = ''
  ax.lv._wheelSamples = []
  ax.lv._wheelTapSlot = null
  ax.lv._wheelTravel = 0
  ax.lv._wheelShift = 0
  ax.lv._countTapSlot = null
  ax.lv._vel = 0
  cancelAnimationFrame(ax.lv._fanRaf); cancelAnimationFrame(ax.lv._glideRaf)
}

export function useGroupWheel(...args: Parameters<typeof _groupWheelSetup>) {
  const base = _groupWheelSetup(...args)
  const ax = { ...base, ..._groupWheelLate(base) }
  const bind = <A extends unknown[], R>(f: (ax: GroupWheelAx, ...a: A) => R) => (...a: A): R => f(ax, ...a)
  return {
    PANEL_MS: ax.PANEL_MS, RADIUS: ax.RADIUS, pos: ax.pos, slotCount: ax.slotCount, addSlot: ax.addSlot, onAddSlot: ax.onAddSlot,
    targetIdx: ax.targetIdx, target: ax.target, wheelAriaLabel: ax.wheelAriaLabel, fan: ax.fan, wheelCards: ax.wheelCards,
    wheelState: ax.wheelState, banded: ax.banded, wheelH: ax.wheelH, setWheelState: bind(setWheelState), clampPos: bind(clampPos),
    clampIndex: bind(clampIndex), onWheelDown: bind(onWheelDown), onWheelMove: bind(onWheelMove), onWheelUp: bind(onWheelUp),
    onWheelCancel: bind(onWheelCancel), onWheelClick: bind(onWheelClick), onWheelKeydown: bind(onWheelKeydown),
    freezeWheel: bind(freezeWheel), stopWheelAtNearest: bind(stopWheelAtNearest), onListPointerDown: bind(onListPointerDown),
    onListCommit: bind(onListCommit), spinTo: bind(spinTo), selectWheelSlot: bind(selectWheelSlot), noteCountOpened: bind(noteCountOpened),
    isDragging: bind(isDragging), stopGlide: bind(stopGlide), dispose: bind(dispose),
  }
}

export type GroupWheel = ReturnType<typeof useGroupWheel>
