// 品目の変わらない ID（ITEM-001 段 I-1・User 決定 2026-11-28）。端末（app）とサーバー（worker）が同じこのファイルを読む。
// 店で作った品目の ID は「店舗コード＋最初の名前」から決まる値（it_ ＋ 16 桁の16進）。
// どの端末で付けても同じ値になるので、2台が同時に付けても食い違わない。名前を変えても ID は変えない。
// 名前を変えた後に同じ名前で新しい品目を作ると計算上は同じ値になるので、使用中の ID と重なれば番号を足して付け直す。
// 本部の品目（og_…）は組織の単位でサーバーが付ける（テナント T-4・まだ無い）。純関数。

// 53 ビットのハッシュ（cyrb53）を2つの種で回して 64 ビットぶんにする
function _cyrb53(str: string, seed: number): string {
  let h1 = 0xdeadbeef ^ seed, h2 = 0x41c6ce57 ^ seed
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i)
    h1 = Math.imul(h1 ^ ch, 2654435761)
    h2 = Math.imul(h2 ^ ch, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0')
}

/** 店舗コードと名前から決まる ID */
export function itemIdFor(shop: string | null | undefined, name: string): string {
  return 'it_' + _cyrb53(`${shop || ''}\u0000${name}`, 0x9e3779b9)
}

export const isItemId = (v: unknown): v is string => typeof v === 'string' && /^(it|og)_[0-9a-f]{16}$/.test(v)
