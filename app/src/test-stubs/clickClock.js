// テストで押す click は、押す前に時計を1ミリ秒進める（全部のテストに当てる・vitest.config.js の setupFiles）。
//
// Vue は「その handler を付けたのと同じミリ秒に起きた event」を、先に別の handler が見た後なら無視する
// （@vue/runtime-dom の invoker.attached と e._vts）。人の指では起きないが、テストは描き直した直後に押すので、
// 機械が速い回・遅い回で押したことが消えたり、.stop が効かず親へ届いたりした（ui-nightly の揺れ。2026-12-24）。
// 各テストが自分で待っていた所（ImportMapper の fresh・AxisAssignFocus の wait(5)）は、この穴を一部だけ塞いでいた。
//
// 偽の時計で Date を止めたテストでは時計が進まないので、本当の時間で 3ミリ秒までしか待たない。
// 偽の時計は process.hrtime も止めるので、読み込んだときの本物を持っておく
const LIMIT_NS = 3_000_000n
const realHrtime = process.hrtime.bigint

function nextMs() {
  const t = Date.now()
  const start = realHrtime()
  while (Date.now() <= t && realHrtime() - start < LIMIT_NS) { /* 時計が進むのを待つ */ }
}

let _inClick = false   // el.click() の中の dispatchEvent では二度待たない
if (typeof EventTarget !== 'undefined') {
  const dispatch = EventTarget.prototype.dispatchEvent
  EventTarget.prototype.dispatchEvent = function (ev) {
    if (ev?.type === 'click' && !_inClick) nextMs()
    return dispatch.call(this, ev)
  }
}
if (typeof HTMLElement !== 'undefined') {
  const click = HTMLElement.prototype.click
  HTMLElement.prototype.click = function () {
    nextMs()
    _inClick = true
    try { return click.call(this) } finally { _inClick = false }
  }
}
