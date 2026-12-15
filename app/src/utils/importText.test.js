// @vitest-environment node
// ↑ ブラウザの機能を使わないテスト。jsdom の用意を省いて速く回す（関門の時間）
// 取込の「文字の読み方」。実運用の帳票は半角カナで書かれるので、
// 字形をそろえずに突き合わせると、読めている列が「無い列」になる。
import { describe, it, expect } from 'vitest'
import { normText, normHeader, headerMatches, isMetaName, isHeaderish, metaReason } from './importText.js'

describe('normHeader', () => {
  it('半角カナ・全角英数・大小・空白の違いを消す', () => {
    expect(normHeader('商品ｺｰﾄﾞ')).toBe('商品コード')
    expect(normHeader('ＰＲＩＣＥ')).toBe('price')
    expect(normHeader('  単 価 ')).toBe('単価')
  })
  it('normText は大小をそのままにする（品目名の表示を壊さない）', () => {
    expect(normText('ｷｯｻｶﾊﾞTｼｬﾂ')).toBe('キッサカバTシャツ')
  })
})

describe('headerMatches', () => {
  it('実物の見出し（半角カナ）がヒントに当たる', () => {
    expect(headerMatches('商品ｺｰﾄﾞ', ['商品コード', 'コード'])).toBe(true)
    expect(headerMatches('仕入単価', ['単価', 'price'])).toBe(true)
  })
  it('当たらないものは当たらない', () => {
    expect(headerMatches('備考', ['単価', 'price'])).toBe(false)
    expect(headerMatches('', ['単価'])).toBe(false)
  })
})

describe('isMetaName', () => {
  it('品目ではない行を見分ける', () => {
    for (const n of ['小計', '合計', '【野菜】', '（飲料）', '品名', '発行日', 'ページ 1', '', '  ']) {
      expect(isMetaName(n), n).toBe(true)
    }
  })
  it('ふつうの品目は落とさない', () => {
    for (const n of ['キャベツ', '豚バラ', 'ｷｯｻｶﾊﾞTｼｬﾂ', '合鴨ロース', '小松菜']) {
      expect(isMetaName(n), n).toBe(false)
    }
  })
  it('帳票の見出し語は行頭のときだけ外す（実在の品目を巻き込まない）', () => {
    expect(isMetaName('発行日 2026/08/01')).toBe(true)
    expect(isMetaName('ページ 1 / 26')).toBe(true)
    expect(isMetaName('棚卸記入表')).toBe(true)
    // 部分一致にすると、こういう実在しうる品目まで消える
    expect(isMetaName('業務用棚卸シール')).toBe(false)
    expect(isMetaName('作業用手袋')).toBe(false)
  })

  it('理由を人の言葉で返す（戻す判断ができるように）', () => {
    expect(metaReason('小計')).toContain('小計')
    expect(metaReason('【野菜】')).toContain('区分')
    expect(metaReason('品名')).toContain('列の名前')
  })
})

describe('isHeaderish', () => {
  // 座標で読むPDFでは、隣り合う見出しが1つのセルに連結されて入ってくる。
  // 完全一致でしか見分けないと、連結されたとたん品目として通ってしまう。
  it('見出し語だけでできた連結を見分ける', () => {
    expect(isHeaderish('商品名 入数')).toBe(true)
    expect(isHeaderish('単位 在庫 前月実績')).toBe(true)
  })
  it('品目名は巻き込まない', () => {
    expect(isHeaderish('ホットコーヒー豆 22')).toBe(false)
    expect(isHeaderish('ミル付きガンエン')).toBe(false)
    expect(isHeaderish('商品名')).toBe(false)   // 単語1つは isMetaName の担当
  })
})
