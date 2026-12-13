// ログインの応答（/auth/login・/auth/register・/auth/staff-login・/staff/pending）と /auth/me の形（TS-001 段階3・App の API の応答）。
// 応答の本文はサーバーが決める形で、古い版の Worker のこともあるので unknown で受け、ここで絞ってから useAuth が保存する。
// スタッフ（役割・足し引き）と暗証番号の印の中身は、受け取る側（permissions の can・pinUpgradeOverdue）が今までどおり読む。

/** 中身のある object か（配列も object として通す。今までどおり） */
function _isObject(v: unknown): v is object {
  return typeof v === 'object' && v !== null
}

/** ログインで受け取ったもの。保存してよい形に絞った後 */
export interface AuthGrant {
  token: string
  shopCode: string
  storeName: string | null
  /** スタッフとしてのログイン（{ id, name, role, grants }）。オーナーなら null */
  staff: object | null
}

/** ログインの応答を読む。トークンか店舗コードが文字でなければ null（保存しない） */
export function readAuthGrant(data: unknown): AuthGrant | null {
  if (!_isObject(data)) return null
  const token = 'token' in data ? data.token : undefined
  const shopCode = 'shopCode' in data ? data.shopCode : undefined
  if (typeof token !== 'string' || !token || typeof shopCode !== 'string' || !shopCode) return null
  const storeName = 'storeName' in data ? data.storeName : undefined
  const staff = 'staff' in data ? data.staff : undefined
  return {
    token,
    shopCode,
    storeName: typeof storeName === 'string' ? storeName : null,
    staff: _isObject(staff) ? staff : null,
  }
}

/** 応答に暗証番号を6桁へ上げる印（{ due, overdue } か null）が載っているか。古いサーバーは載せない */
export function readPinUpgrade(data: unknown): { present: false } | { present: true, value: unknown } {
  if (!_isObject(data) || !('pinUpgrade' in data) || data.pinUpgrade === undefined) return { present: false }
  return { present: true, value: data.pinUpgrade }
}

/** /auth/me で読み直したもの。無いものは undefined（そのとき手元の値を触らない） */
export interface MeRead {
  staff: object | undefined
  /** オーナーの名前（オーナーのときだけ。名前が無ければ ''） */
  ownerName: string | undefined
  storeName: string | undefined
}

/** /auth/me の応答を読む */
export function readMe(me: unknown): MeRead {
  if (!_isObject(me)) return { staff: undefined, ownerName: undefined, storeName: undefined }
  const staff = 'staff' in me ? me.staff : undefined
  const owner = 'owner' in me ? me.owner : undefined
  const storeName = 'storeName' in me ? me.storeName : undefined
  let ownerName: string | undefined
  if (_isObject(owner)) {
    const name = 'name' in owner ? owner.name : undefined
    ownerName = typeof name === 'string' ? name : ''
  }
  return {
    staff: _isObject(staff) ? staff : undefined,
    ownerName,
    storeName: typeof storeName === 'string' ? storeName : undefined,
  }
}

/** 参加の申請の待ち（/staff/pending）。status は 'pending' | 'active' | それ以外（断られた・期限切れ） */
export function readPendingStatus(data: unknown): unknown {
  return _isObject(data) && 'status' in data ? data.status : undefined
}
