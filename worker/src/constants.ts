// ── Auth ─────────────────────────────────────────────────────────────────────
export const LOGIN_WINDOW_MS   = 15 * 60 * 1000    // brute-force window
export const LOGIN_MAX_FAILS   = 5                  // max failures per window
export const TOKEN_EXPIRY_MS   = 30 * 24 * 60 * 60 * 1000  // auth token lifetime（入れ替えるたびに、そこから30日・SEC-006）
// トークンの入れ替え（SEC-006・migration 0044）。使っている端末は1日ごとに新しいトークンへ。
// 入れ替えた古いトークンは数分だけ使える（同時に出ていた要求のため）。それより後に使われたら同じ流れを全部取り消す
export const TOKEN_ROTATE_MS      = 24 * 60 * 60 * 1000
export const TOKEN_REUSE_GRACE_MS = 5 * 60 * 1000
// オーナーの暗証番号は6桁（D-036）。4桁の店は、4桁で初めてログインしてからこの日数のうちに6桁へ変える
export const OWNER_PIN_DIGITS = 6
export const PIN_UPGRADE_DAYS = 30
export const PBKDF2_ITERATIONS = 100_000           // PIN hash stretching (SHA-256 base)
export const ACCOUNT_DELETION_RETENTION_MS = 7 * 24 * 60 * 60 * 1000
export const ACCOUNT_DELETION_INTERNAL_HEADER = 'account-delete-v1'

// ── IP rate limit (cross-store brute force / room code probing) ──────────────
export const IP_RATE_WINDOW_MS = 15 * 60 * 1000
export const IP_MAX_FAILS      = 30
// 新規登録（/auth/register）は成否に関わらず IP ごとに数える（店舗の量産・登録濫用対策・SEC-005）。
// 1店舗が登録するのは1回きりなので、同じ回線から1時間に5回までで普通の使い方には足りる。
export const REGISTER_WINDOW_MS  = 60 * 60 * 1000
export const REGISTER_MAX_PER_IP = 5
// AI のアプリの登録（POST /oauth/register）。Claude・ChatGPT は自分のサーバーの IP から、つなぐたびに登録するので、店の登録より多く（1時間に60回まで）
export const OAUTH_REGISTER_MAX_PER_IP = 60
// AI が URL から品目の画像を付ける（MCP の set_item_images）。1枚ずつ R2 に置くので、店ごとに1時間に60枚まで
export const AI_IMAGES_PER_HOUR = 60
// login_attempts / ip_attempts はレート制限窓を超えて保持しない。
// global cleanupは日次cronのため、実際の削除は窓終了後の次回cron（最長約24時間15分）となる。
export const SECURITY_ATTEMPT_RETENTION_MS = Math.max(LOGIN_WINDOW_MS, IP_RATE_WINDOW_MS, REGISTER_WINDOW_MS)

// ── Payload ───────────────────────────────────────────────────────────────────
// **UTF-8 のバイト数**で判定する（DATA-002 第2セッション）。
// 旧 MAX_PAYLOAD_CHARS は JSON.stringify().length ＝ UTF-16 code unit 数で見ており、
// 日本語（1文字=3バイト）中心の payload では実際の3倍まで通っていた。
// D1 の row 上限（2MB）と Worker のメモリを守るのが目的なので、単位はバイトが正しい。
export const MAX_PAYLOAD_BYTES = 1_000_000          // 1 MB JSON guard（UTF-8 bytes）
// 品目の設定（店に1つの塊）の上限（CAP-001 段1）。D1 の1行は 2MB まで。変更履歴の分と余裕を残す。
// 取込の差分は塊とほぼ同じ大きさになるので、設定の保存だけはこの値まで受ける。
// app/src/utils/configSize.js の CONFIG_LIMIT_BYTES と同じ値。片方を変えたらもう片方も。
export const MAX_CONFIG_BYTES = 1_500_000
// 品目ごとの行へ分けた後（CAP-001 段2）も、端末は設定を丸ごと持つ（localStorage は端末で約5MB・他の保存と合計）。
// 組み立てた設定全体と、1回の保存の本文はこれまで。app/src/utils/configSize.js の CONFIG_TOTAL_LIMIT_BYTES と同じ値。
export const MAX_CONFIG_TOTAL_BYTES = 3_000_000
export const MAX_PUSH_SUBSCRIPTION_BYTES = 8 * 1024 // PushSubscription JSON guard
// 入口で本文を読む上限（SEC-05・bodyLimit.js）。認証・D1・DO より前に、経路の形で決めた上限を超える本文を 413 で断る。
// 中の検査（MAX_PAYLOAD_BYTES・MAX_CONFIG_TOTAL_BYTES）は解いた後の大きさで見るので、入口はそれに余裕を足す
export const BODY_SLACK_BYTES     = 64 * 1024
export const MAX_MCP_BODY_BYTES   = 256 * 1024       // AI の入口（POST /mcp）の本文。品目・入庫をまとめて送る（300行）に足りる大きさ
export const MAX_SMALL_BODY_BYTES = 16 * 1024        // ログイン・スタッフ・画面のエラー・通知・在席など、小さい本文だけの経路

// GET /store/:code/sessions/:id/lines で1回に返す明細の上限。
// Free上限150品目に対して十分な余裕を持たせつつ、1セッションぶんの転送を有界にする。
// 超えた分は truncated を立てて打ち切る（F-002 の転送量問題を新経路へ持ち込まないため）。
export const MAX_SESSION_LINES = 2_000

// ── D1 の実行上限（2026-08-09 に公式資料で確認）────────────────────────────────
// https://developers.cloudflare.com/d1/platform/limits/
//
// この4つは実装の前提であって、推測値ではない。値を変えるときは必ず公式資料を再確認する。
export const D1_MAX_BOUND_PARAMS         = 100        // Maximum bound parameters per query
export const D1_MAX_STATEMENT_BYTES      = 100_000    // Maximum SQL statement length
export const D1_MAX_QUERY_DURATION_MS    = 30_000     // Maximum SQL query duration
export const D1_QUERIES_PER_INVOCATION_FREE = 50      // Queries per Worker invocation (Free)
export const D1_QUERIES_PER_INVOCATION_PAID = 1_000   // 同（Workers Paid）

// **未確定**: batch() 内の各 statement が上の「Queries per Worker invocation」へ
// 1件ずつ数えられるのかは、公式資料に明記がない。limits ページは
// 「Limits for individual queries apply to each individual statement contained within a
// batch statement」と書くが、これは statement 長やbound parameter などの
// *individual query* 制限の話で、invocation あたりの本数の数え方には触れていない。
// batch API のページにも記載がない。
//
// したがって実装は**厳しい側（1 statement = 1 query）を仮定**して上限を決める。
// 実D1での計測は未実施。実測は release gate へ残す（WEB-07）。
export const D1_BATCH_STATEMENTS_COUNT_INDIVIDUALLY = true

// 1リクエストの D1 呼び出しのうち、明細 batch 以外に消費する本数。
//   verifyAuth: auth_tokens SELECT + stores SELECT = 2
//   持ち主確認: sessions / orders / movements の SELECT = 1
// 実測ではなくコード上の本数。経路を増やしたらここも増やす。
//
// 経路ごとの実際の合計は batch の大きさで決まるため、この定数だけでは足りない。
// 実際の合計本数は writeAtomicity.sqlite.test.js / ledgerLifecycle.sqlite.test.js の
// counters で経路ごとに固定する。
//
// 実測（実SQLiteハーネス・batch 内 statement も1本ずつ計上／2026-08-17）:
//
//   | 経路                              | queries | maxBoundParams |
//   |-----------------------------------|--------:|---------------:|
//   | 棚卸完了 1品目                     |       9 |              9 |
//   | 棚卸完了 150品目                   |      16 |             99 |
//   | 棚卸完了 351品目（R-001の実データ） |      27 |             99 |
//   | 棚卸完了 500品目（上限）           |      35 |             99 |
//   | 過去取込 500行 / replace 0件        |      34 |             99 |
//   | 過去取込 500行 / replace 50件（上限）|      40 |             99 |
//   | 取込の取消                         |       6 |              3 |
//
// いずれも認証2本を足しても Free の 50 に収まる。
export const D1_QUERIES_OVERHEAD_PER_REQUEST = 3

// 明細 batch へ割り当てられる statement 数。Free の 50 から overhead を引き、
// 将来の1〜2本の追加に耐える余白を残す。
export const D1_BATCH_STATEMENT_BUDGET =
  D1_QUERIES_PER_INVOCATION_FREE - D1_QUERIES_OVERHEAD_PER_REQUEST - 6   // = 41

/**
 * 1 statement へ何行まとめられるかを bound parameter 上限から求める。
 * 明細は「行ごとの値 × N ＋ 文ごとの固定値」でパラメータを消費する。
 *
 * @param perRow   1行あたりのbound parameter数
 * @param fixed    文ごとの固定bound parameter数
 */
export function rowsPerStatement(perRow: number, fixed: number): number {
  return Math.max(1, Math.floor((D1_MAX_BOUND_PARAMS - fixed) / perRow))
}

// 各明細テーブルのまとめ行数。JOIN 元（sessions / orders / movements）で持ち主を確認するため、
// 文ごとの固定パラメータに id と shop_code を含む。
//
// **決めているのは bound parameter 上限（100/query）だけ**。まとめ方は VALUES 形式で、
// compound SELECT の項数制限には掛からない。実D1はこの制限を 19 未満まで絞っており、
// `UNION ALL` でまとめると6品目の棚卸すら通らなかった（2026-08-28 計測 → validate.js）。
//
// inventory_lines は加えて「この要求が勝者である」claim へ従属する（DATA-002 §3 / §4）。
// claim は `sessions s` と相関する EXISTS なので、増える bound parameter は fingerprint の1個だけ:
//   takenAt(1) + id(1) + shop(1) + fingerprint(1) = 4
// 品目の ID（ITEM-001 I-2・migration 0038）は「名前 → ID の表」を文ごとに1個の JSON で渡し、
// SQL の json_each で引く。行ごとの値を増やさないので、まとめ行数は変わらない（固定 +1）。
export const INVENTORY_ROWS_PER_STATEMENT = rowsPerStatement(5, 5)   // item,qty,unit,price,value ／ takenAt,ids,id,shop,claim = 19
export const ORDER_ROWS_PER_STATEMENT     = rowsPerStatement(7, 5)   // item,qty,unit,stock,lot,post,excluded ／ date,ids,createdAt,id,shop = 13
export const MOVEMENT_ROWS_PER_STATEMENT  = rowsPerStatement(5, 5)   // item,qty,unit,lotDate,lotKind ／ date,ids,createdAt,id,shop = 19

// 操作ログ（migration 0017）。1行が持ち主（shop_code / session_id）を自分で持ち、VALUES に直接並べる。
// id,shop,session,item,itemId,action,delta,total,unit,by,byId,at,createdAt = 13 列/行（固定なし）。
// 2026-11-28: 以前は 11 列で数えていたが、実際は createdAt を行ごとに渡す 12 列で、9行 × 12 = 108 と上限 100 を超えていた（ITEM-001 で発見・修正）
export const AUDIT_ROWS_PER_STATEMENT     = rowsPerStatement(13, 0)  // = 7

// 1リクエストで受け付ける操作ログの件数。端末はまとめて送るので、
// 1入力ごとに通信しない代わりにここが実質のバッチ上限になる。
export const MAX_AUDIT_PER_REQUEST        = 200

// 1リクエストで受け付ける明細行の上限（棚卸完了 / 発注 / 入出庫 共通・DATA-001）。
//
// MAX_PAYLOAD_BYTES はJSON全体のバイト数しか見ないため、短い行を大量に並べると
// 上限内のまま数万行のwriteを1トランザクションへ詰め込める。件数でも縛る。
//
// 上限の根拠: 3テーブルのうち1文あたりの行数が最も少ない order_lines（13行/文）で、
// 「DELETE 1本 + ヘッダ 1本 + ceil(N/13) 本」が D1_BATCH_STATEMENT_BUDGET に収まること。
//   ceil(500/13) + 2 = 41 statements ≦ 41
// 旧値 5,000 は N+2 statements を生み、Free の 50 はもちろん Paid の 1,000 も超えていた。
export const MAX_LINES_PER_REQUEST = 500

// 過去棚卸取込で1リクエストに指定できる「上書き対象セッション」の上限。
// 削除は5文（inventory_lines / store_history / session_completions /
// import_batch_requests / sessions）へ IN 句で集約するので、
// 件数が増えても statement 数は変わらない。上限は bound parameter 側で決まる。
//
// 2026-08-16: 削除の権限判定を preflight SELECT から**文中の原子 guard**へ移した
// （DATA-002 §3 / TOCTOU）。当初の guard は同じ ID 一覧をもう一度 IN 句で参照したため
// 1文あたり 2N + 4 となり、上限を 40 まで下げていた。
//
// 2026-08-17: guard を**取込台帳（claim）への従属**へ置き換えた（DATA-002 再レビュー §4）。
// 件数条件を評価するのは台帳 INSERT の1文だけで、以降の文は
// 「自分の fingerprint の台帳行が存在するか」だけを見る。ID 一覧の二重参照が無くなり、
// 1文あたりの bound parameter は次のとおり:
//   台帳 INSERT   : 値9 + 件数guard(shop 1 + IN N + date 1 + count 1) = N + 12
//   replace DELETE: shop(1) + IN(N) + 台帳EXISTS(4)                    = N + 5
// N = 50 でも 62 / 55 で D1_MAX_BOUND_PARAMS(100) に収まるため、50 へ戻す。
// 超過は書き込み前に 400 invalid_replace で拒否する。
//
// 上書き削除は件数によらず **5文**へ集約する（inventory_lines / store_history /
// session_completions / import_batch_requests / sessions）。セッションに属するものを
// 全部消さないと、旧 claim・旧台帳が孤児として残る（DATA-002 再レビュー HIGH）。
// 1件5文だと 50 件で 250 文になり、Free の invocation 上限を1リクエストで超える。
export const MAX_REPLACE_SESSIONS = 50

// ── 完了 snapshot の metadata 上限（DATA-002 §1）──────────────────────────────
// snapshot の主要項目（items / itemCount / totalValue / date / sessionId / type）は
// server が検証済み inventory rows から canonical 化する。それ以外の任意 metadata は
// allowlist した鍵だけを、下の件数上限まで受け付ける。
// MAX_PAYLOAD_BYTES だけでは「短い要素を大量に並べる」形を止められないため件数でも縛る。
export const MAX_SNAPSHOT_ITEMS        = 2_000   // 未入力ぶんを含む表示用 items
export const MAX_SNAPSHOT_LOG_ENTRIES  = 5_000   // entryLog / auditLog（MAX_AUDIT_LOG と揃える）
export const MAX_SNAPSHOT_PARTICIPANTS = 50      // 参加者別集計（MAX_PARTICIPANTS 20 の余裕分）
export const MAX_SNAPSHOT_LABELS = 500           // 表示順のラベル（ジャンル・振り分けグループ）
// 参加者別の品目ごとの入力時刻（epoch ms）。端末時計なので広めに許容し、
// 桁違いの値（秒・マイクロ秒の取り違え）だけを弾く。2100-01-01 まで。
export const MAX_ENTRY_AT_MS           = 4_102_444_800_000

// ── 完了後ゲスト閲覧（result エンドポイントの有効期間）────────────────────────
export const RESULT_WINDOW_DAYS = 3   // 訂正期間（SessionDetailPage の CORRECTION_DAYS と一致）

// ── Durable Object room ───────────────────────────────────────────────────────
export const ROOM_TTL_MS       = 24 * 60 * 60 * 1000  // alarm / inactivity TTL
export const MAX_PARTICIPANTS  = 20
export const MAX_TABS_PER_DEVICE = 10        // 1台の端末が同時につなげるタブ（超えたら断る。古い方を閉じるとタブどうしの切り合いに戻る）
export const ROOM_TAB_STALE_MS = 150_000     // 端末は25秒ごと（裏のタブは1分ごと）に ping を送る。これより途絶えた接続は切れたもの
// 変更履歴（操作ログ）。参加者別の重複カウントと品目ごとの履歴の**正本**なので、
// 品目数を大きく上回る件数（1品目を複数人が直す）を保持できる必要がある。
// DO storage は1つの値が 128KiB 上限。全件を1キーに書くと 500件前後で put が落ちるため、
// AUDIT_CHUNK_SIZE 件ずつ別キー（audit:000000, audit:000001, …）に分ける。
// 追記は末尾チャンクだけを読み書きするので、1入力あたりの負荷も件数に比例しない。
export const MAX_AUDIT_LOG     = 5_000
export const AUDIT_CHUNK_SIZE  = 100
// チャットは1キーにまとめて保存するので 128KiB 上限が直接効く。
// 監査ログの上限を上げたときに巻き込まれないよう、別の定数として持つ。
export const MAX_CHAT_MESSAGES = 200
export const WS_RATE_WINDOW_MS = 2_000              // per-connection rate window
export const WS_RATE_MAX_MSG   = 20                 // max messages per window
export const WS_RATE_MAX_CHANGES = 100              // 同じ窓の、id の付いた在庫の変更（まとめて0・圏外で数えた分の送り直し）。端末は半分までに抑える
export const MAX_APPLIED_CHANGES = 300              // 受けた変更の id を覚える数（送り直しを2回当てない）

// ── Field length limits (slice guards) ───────────────────────────────────────
export const MAX_TOKEN_LEN       = 64
export const MAX_DEVICE_ID_LEN   = 64
export const MAX_DEVICE_NAME_LEN = 30
export const MAX_INGREDIENT_LEN  = 200
export const MAX_UNIT_LEN        = 50
export const MAX_CHAT_TEXT_LEN   = 500
export const MAX_ORDER_QTY       = 1_000_000        // 発注数の上限（有限・非現実的な巨大値/Infinityを弾く）

// ── 数量の業務契約（DATA-001）────────────────────────────────────────────────
// 3経路とも「有限であること」を必須にする。NaN / Infinity を 0 へ丸めない
// （在庫0と入力不能を同じ値にすると、欠測が「棚に無い」として理論在庫へ伝播する）。
//   棚卸 : 0 を許す（在庫なしは正当な記録）。負数は棚卸の意味を持たないため拒否。
//   発注 : 0 と負数を拒否（発注しない行は送らない）。
//   入出庫: 0 と負数を拒否（数量のない入出庫は記録の意味がない）。
export const MAX_INVENTORY_QTY   = 1_000_000
export const MAX_MOVEMENT_QTY    = 1_000_000
export const MAX_UNIT_PRICE      = 100_000_000      // 単価の上限（円）
export const MAX_NOTE_LEN        = 500              // 入出庫メモ
export const MAX_MOVEMENT_BY_LEN = 40               // 入出庫を登録した端末の名前
export const MOVEMENT_RESTORE_WINDOW_MS = 24 * 60 * 60 * 1000   // 取り消した入出庫を元に戻せる期間（User決定 2026-10-03）
export const MAX_SUPPLIER_LEN    = 100              // 発注の仕入先・軸名
export const MAX_ID_LEN          = 64               // client採番ID（order/movement）
export const MAX_STORE_NAME_LEN  = 50

// 棚卸の導線（品目リストの3つ目の枠・2026-10-30）のキー。導線を知らない古い端末の保存で消さないために引き継ぐ
export const ROUTE_KEYS: readonly string[] = ['axisGroupsR', 'tagsR', 'axisItemOrderR', 'tagsArchiveR', 'routeMore']
