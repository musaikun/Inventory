// @vitest-environment node
// 棚卸の同期のでたらめ操作テスト（scripts/fuzz/）。本物の同期の部品と本物の RoomDO を、仮想の端末・時計・回線で動かす。
// 種は固定なので毎回同じ結果になる。新しい種は毎晩（ui-nightly.yml）回す。崩れたら出た種で
// `node scripts/fuzz-stocktake.mjs --guarded --seed <種> --runs 1` を回すと、一番短い手順が出る。
import { describe, it, expect } from 'vitest'
import { GUARDED, FIXED, KNOWN, makeOps, run } from '../../../scripts/fuzz/stocktake.mjs'

describe('棚卸の同期: 乱数の順の操作でも、数が揃い、消えず、誰も外れない', () => {
  for (const g of GUARDED) {
    it(g.name, async () => {
      for (let seed = 1; seed <= 60; seed++) {
        const { problems, log } = await run(makeOps(seed, 40, g.ops), seed, { calm: true, ...g })
        expect(problems, `種 ${seed}\n${log.join('\n')}`).toEqual([])
      }
    }, 30_000)
  }
})

describe('前に崩れていた手順', () => {
  for (const k of FIXED) it(k.name, async () => { expect((await run(k.ops, 1)).problems).toEqual([]) })
})

// KNOWN が空なら何もしない
describe.skipIf(!KNOWN.length)('今は崩れる手順（直ったら KNOWN から外し、GUARDED の範囲を広げる）', () => {
  for (const k of KNOWN) {
    it(k.name, async () => {
      const { problems } = await run(k.ops, 1)
      expect(problems.map((p) => p.rule), '直った。KNOWN から外す').toContain(k.rule)
    })
  }
})
