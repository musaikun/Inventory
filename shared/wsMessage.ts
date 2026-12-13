// WebSocket のメッセージの出入口（TS-001 段階3 の下準備・CDX-11）。
// DO と端末（useSync）が交わすメッセージは、送るときも受けるときもここを通す。
// 後でここに型を付ければ、送る形・受ける形の誤りを1か所で止められる。
// 動きは直接 JSON.stringify / JSON.parse を呼んでいた頃と同じ（送信の失敗はそのまま投げる）。
// 段階1 では今の形のまま型を付けた。メッセージの種類ごとの型は段階3 で足す

/** 送り先。画面の WebSocket と Worker の WebSocket の両方に当てはまる形だけ */
export interface MsgSocket {
  send(data: string): void
}

/** メッセージを送る文字列にする（同じものを何台にも送るときに1回だけ作る） */
export function encodeMsg(msg: unknown): string {
  return JSON.stringify(msg)
}

/** 1台へ送る。送れないときは投げる（握りつぶすかは呼ぶ側が決める） */
export function sendMsg(ws: MsgSocket, msg: unknown): void {
  ws.send(encodeMsg(msg))
}

/** 届いた文字列を読む。JSON でなければ undefined（"null" という JSON は null として返す）。中身は確かめていないので unknown */
export function parseMsg(raw: string): unknown {
  try { return JSON.parse(raw) } catch { return undefined }
}
