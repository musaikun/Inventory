/**
 * localStorage キー定義（中央管理）
 *
 * 将来のマルチデバイス同期に備え、すべてのキーをここで定義する。
 * プレフィックス化が必要になった際はこのファイルを変更するだけでよい。
 *
 * 現在のキー体系:
 *   inventory_v1          - 当日の棚卸データ
 *   inventory_history_v1  - 完了済み棚卸のスナップショット
 *   inventory_config_v1   - 品目リスト設定
 *   inventory_aliases_v1  - 自動学習エイリアス
 *   inventory_master_v1   - マスター辞書（1対多）
 *   _device_id            - デバイスUUID（変更不可）
 *   _device_name          - 端末名（ユーザー設定）
 */
export const STORAGE_KEYS = {
  inventory:        'inventory_v1',
  history:          'inventory_history_v1',
  config:           'inventory_config_v1',
  aliases:          'inventory_aliases_v1',
  master:           'inventory_master_v1',
  deviceId:         '_device_id',
  deviceName:       '_device_name',
  splashShown:      'tanaoro_splash_shown',   // sessionStorage: このタブで起動画面を出したか（再読み込みでは出さない）
  syncSession:      '_sync_session_v1',
  syncOutboxPrefix: '_sync_outbox_v1:',   // ルームが受けたと返事していない在庫の変更（ルームごと・SYNC-006）
  shopCode:         '_shop_code',
  hostTokenPrefix:  '_host_token_',  // + shopCode をサフィックスに付けて使用
  discardedItemsPrefix: 'inventory_discarded_items_',  // + セッションID。破棄したセッションで足した品目（元に戻す用・24時間）
  pendingSession:   '_pending_session_v1',
  // 結果が確認できていない完了要求。**再読込をまたいで同じbodyで再送する**ために残す
  // （serverはcanonical snapshot全体でfingerprintを作るので、組み立て直すと確定できない）
  completionIntent: '_completion_intent_v1',
  pendingSaves:     '_pending_saves_v1',  // D1へ未送信の保存（再起動をまたいで再送するため端末に残す）
  inventorySentAt:  '_inventory_sent_at', // 棚卸データを最後に D1 へ送れた版の savedAt（未送信の品目を出すため）
  rejectedSaves:    '_rejected_saves_v1',  // サーバーに拒否された保存（リロードしても事実を消さない）
  clockOffset:      '_clock_offset',    // 端末の時計とサーバーのずれ ms（CLOCK-001）
  authToken:        '_auth_token',
  authStoreName:    '_auth_store_name',
  authStaff:        '_auth_staff',      // スタッフとしてログインしているとき { id, name, role }（無ければオーナー）
  pinPromptSnooze:  '_pin_prompt_snooze', // 暗証番号を6桁にの「あとで」を押した日（その日はもう出さない）
  pinUpgrade:       '_auth_pin_upgrade', // オーナーの暗証番号を6桁へ { due, overdue }（4桁の店だけ・D-036）
  authOwnerName:    '_auth_owner_name', // オーナーの名前（店に1つ・どの端末でも同じ。2026-10-14）
  staffJoin:        '_staff_join',      // 参加を申請して承認を待っている { pendingKey, shopCode, storeName, name }
  deleteRequestId:  '_delete_account_request_id',  // アカウント削除の in-flight requestId（成功/中止で消す・再試行では同じ値）
  tapContinuous:    'inv_tap_continuous',
  orders:           'inventory_orders_v1',
  movements:        'inventory_movements_v1',
  movementDraft:    'inventory_movement_draft_v1',  // 未記録の入出庫入力（端末に保持）
  dayNotes:         'inventory_day_notes_v1',  // 日別メモ（内部イベント・学習除外フラグ）
  pdfProfiles:      'inventory_pdf_profiles_v1',  // PDF列マッピングのレシピ保存（旧・移行元）
  importRecipes:    'inventory_import_recipes_v1', // 取込レシピ（CSV/Excel/PDF共通）
  exportFormat:     'tanaoro_export_format',     // 書き出しの形式（xlsx / csv）。前に選んだものを既定に（端末ごと）
  dataOwner:        '_data_owner',   // localStorage の業務データが属する店舗コード（アカウント分離用）
  // 天気連携（端末固有・アカウント切替でも保持＝端末の物理位置は店舗が変わっても同じ）。
  // 業務データではないため accountData の全消去対象には含めない。
  weatherLoc:       'weather_loc',    // 天気表示の位置（緯度・経度・地名）
  weatherCache:     'weather_cache',  // 天気データの1hキャッシュ
  weatherAsked:     'weather_asked',  // カレンダーで天気の表示を一度訊いたか（許可してもしなくても以降は訊かない）
  // D1 へ未送信の操作ログ（変更履歴）。追記専用なので pendingSaves の
  // 「最新が勝つ」キューには載せられず、別に持つ。
  auditQueue:       '_audit_queue_v1',
  // ✕ で消した操作の説明・おすすめ（端末ごと。業務データではない）。各種設定から戻せる
  hints:            '_hints_v1',
  routeMigrateAsked: '_route_migrate_asked_v1',   // 並び替え（保管場所など）を導線へ移すか訊いた（この端末で1回だけ）
  homePage:         '_home_page_v1',   // ホームの上下の画面（0: 本日の状況 / 1: ショートカット）。次に開いたときもそこから
  homePeek:         '_home_peek_v1',   // 横に払うとメニューがあることを、動いて見せたか（端末で1回だけ・useHomePeek）
  homeOpen:         '_home_open_v1',   // ホームの欄を開いているか { 欄: true/false }（端末ごと・UX-001）
  tasks:            'inventory_tasks_v1',  // カレンダーのやること（店で共有・サーバーと同期）
  tasksSeen:        '_tasks_seen_v1',      // この端末で他の人の追加を最後に確認した時刻（端末ごと）
  tasksSeenIds:     '_tasks_seen_ids_v1',   // 開いて確かめた業務の id（「新」を消す・端末ごと・User 2026-12-06）
  appNewsSeen:      '_app_news_seen_v1',   // 「確認しました」を押したアプリからのお知らせの id（端末ごと・useAppNews）
  itemNewsSeen:     '_item_news_seen_v1',  // 品目の変更のお知らせをどこまで見たか { 店|人: 記録の番号 }（端末ごと・useItemNews）
  newsOpened:       '_news_opened_v1',     // ベルを開いて見たアプリからのお知らせ [印]（端末ごと・useNewsSeen）
  seasonBg:         'tanaoro_season_bg',   // ホームの背景を月ごとに変えるか（端末ごと・'0' でオフ）
  doneSound:        '_done_sound_v1',      // やることを済みにしたときの音（端末ごと・'0' でオフ）
  checklists:       'inventory_checklists_v1', // チェック表と日ごとの✓（店で共有・サーバーが正。表示を速くする写し）
  workDraft:        'inventory_work_draft_v1', // 業務の追加で打っていた中身（この端末・本人だけ・7日）
  taskTemplates:    'inventory_task_templates_v1', // やることのお気に入り（ひな形・店で共有・サーバーが正の写し）
  tableOpen:        '_table_open_v1',      // sessionStorage: 棚卸・発注の一覧でどのグループを開いていたか（再読み込みで戻す）
  recentUnits:      '_recent_units_v1',    // 最近選んだ単位（選択肢の並びに使う・端末ごと）
  ledgerAnchor:     '_ledger_anchor_v1',   // 前に確かめた記録の封 { shop, n, hash }（REC-001・useLedgerCheck・端末ごと）
  // 値は昔の名前（tanaoro_ はアプリの旧名）のまま。変えると端末に残った値が読めなくなる
  onboarded:        'tanaoro_onboarded',          // 初めての棚卸の案内を出したか
  completedCountLegacy: 'tanaoro_completed_count', // 以前のレビューのお願いの回数（2026-12-13 にやめた。FeedbackPrompts が開いたときに消す）
  reviewPromptedLegacy: 'tanaoro_review_prompted', // 以前のレビューのお願いを出したか（同上）
  pushSubscribed:   'tanaoro_push_subscribed',    // この端末で通知を受け取るか
  pushPrefsLegacy:  'tanaoro_push_prefs',         // 以前の通知の設定（2026-10-16 にやめた。起動時に消す）
  isTwa:            'tanaoro_is_twa',             // Android のアプリ（TWA）として開いたことがあるか
  moveUnit:         '_move_unit_v1',              // 在庫の画面の入出庫の単位（個 / ケース）
  analyticsConsent: '_analytics_consent_v1',
  analyticsId:      '_analytics_id_v1',
  lastStaffCode:    '_last_staff_code',           // スタッフのログインで前に入れた店舗コード
  lastStaffName:    '_last_staff_name',           // 同じく名前
  stockAdjust:      '_stock_adjust_v1',    // 在庫の画面で入れた入出庫の下書き（記録するまで・{ shop, date, note, lines }・端末ごと）
}
