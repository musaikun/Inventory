# 使っていない画面・機能・コードの整理（v0.271.0）

- User の依頼: 使用感まわりに溜まった要らない機能・使っていない部品を整理（「全部消していい」）
- 消したもの:
  - どこからも開けない画面・部品: `HistoryModal.vue`・`ItemCheckPage.vue`（品目の点検。在庫の画面に呼び出しの残骸だけ）・`AppMenu.vue`・`ProgressCard.vue`・`DoneTaskRow.vue`・`DayPickerSheet.vue`
  - テストだけが呼んでいた計算: `services/calendarTodos.js`・`services/orderSuggestion.js`
  - 使われていない関数: useStore（入出庫・発注の削除、店の情報、店舗コードの消去）、useTemplates（並べ替え・名前変更）、useTasks（isForMe・overdueCount）、useSync（setSessionStartedCallback）、useEscapeKey（useModalLayer）、useHints（snoozeHint）、useSwipe（swipeExcluded）、useChecklists（_reloadChecklists）、permissions（normalizeGroups）
  - Rive の試作場: `app/dev/rive/`・`vite.rive.config.js`・`RiveCanvas.vue`・`@rive-app/webgl2`・PWA の rive キャッシュ設定。UI-004 は取り下げ
  - 申し送り（handoffs）: アプリの読み込み（useHandoffs・useStore の API・店の常時接続の `handoffs`）、Worker の API・handoffHandler・StoreFeedDO の種類。**D1 の table は残す**（migrate.sh はsentinel方式で、table を消すと 0032 が毎回作り直す。以前の行はアカウント削除で引き続き消す）
- docs: spec（F-22・画面構成・D1表）、api-design、sync-spec、account-deletion-contract、RET-001、UI-004、decisions（D-067の候補の場所）、test-cases U-22、task-list UI-004
- 検証: worker vitest 74 files / 867 passed、app vitest 266 / 2395 passed、build OK、docs検査 OK、E2E 59 passed
- 本番: Worker の申し送り API が外れるのは production-backend の適用時（User）。migration は無し
- 次: 戻る・再読み込みを「開いた順に戻る」形へ作り直す（同じ依頼の続き）
