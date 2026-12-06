# 飲食店棚卸管理システム — 開発者向け仕様書

| 項目 | 内容 |
|---|---|
| **Status** | 現行W1 baseline（既知の未解消事項を含む） |
| **Role** | Web Free版の機能・architecture・data境界を説明するdeveloper向けoverview |
| **Source of truth** | [App code](../app/src/)、[Worker code](../worker/src/)、[D1 migrations](../worker/migrations/)、採用済み[decisions](quality-foundation/decisions.md) |
| **Last verified** | 2026-11-02 / `develop@be58194`（App 0.187.x・migration 0034まで。§2.1機能要件・§4.1スキーマ・画面構成だけ再照合。他の節は2026-10-02 / App 0.129.1のまま → DOC-004） |

この文書はrelease可否の正本ではありません。Web公開判定は
[Web公開準備](quality-foundation/web-release-readiness.md)、endpoint契約は
[API設計書](api-design.md)、同期詳細は[同期仕様](sync-spec.md)を優先します。
コードと本文が食い違う場合は[D-028](quality-foundation/decisions.md#d-028--実装と文書の差は現行アプリを正とし文書を再同期する)により、
現行App / Worker / migrationを正として文書を更新します。

## 0. 現在の公開scope

現在のW1は**Web/PWAのFree版**です。account登録、店舗code+PIN login、棚卸、発注、
入出庫、複数端末同期、履歴、取込・書出しを対象とします。14日trial、Stripe、Pro販売、
自動課金、Google Play/TWAはW1に含みません。

将来A1のAndroid trial / Web Stripeフローは[将来A1](#将来a1の境界現行仕様ではない)へ分離し、
未実装機能を現在形で記述しません。

## 現行W1 code baseline

| 領域 | `develop@49227ff`の実装 | 公開前のknown gap |
|---|---|---|
| 認証 | `/auth/register`で6桁の暗証番号（弱い並びは不可・D-036。以前の店は4桁のまま入れ、30日のうちに`/auth/pin`で6桁へ）をPBKDF2保存し30日Bearerを発行。`/auth/login`成功時は同店舗の旧tokenを全失効。config/inventory/history/orders/movementsはPIN設定店舗で同店舗Bearer必須、sessions/pushはstrict Bearer。登録はIPごと1時間5回 | [SEC-005](quality-foundation/tasks/SEC-005.md): bot対策なし（IPレート制限と無認証legacy `/store/create`廃止は2026-10-08） |
| account削除 | `DELETE /auth/account`がBearer、現在PIN、店舗code完全一致、UUID requestIdを要求。棚卸/発注DOとR2品目写真をpurge後、0018までのD1業務dataとtokenを削除し、匿名receipt/tombstoneを7日保持。200後だけAppが業務data、端末ID/名、天気位置/cache、Push、authをlocalから消す | production migration、公開URL/canonical、実機確認はrelease前に再確認。[PLAY-002](quality-foundation/tasks/PLAY-002.md) / [WEB-001](quality-foundation/tasks/WEB-001.md) |
| ホーム/画面 | 下のタブは無い（D-047・2026-11-28）。ホームは上部1行（名前・店名・日付・天気）と、2画面「本日の状況」「メニュー」（D-046。上のタブか横に払って切り替える・D-066・2026-12-05。以前は上下）。本日の状況は1枚のカードで、中を イベント／今日のやること／進行中 の3つの欄（色の印と件数つき）に分ける（2026-11-29）。各行は2行目に詳細（イベント: 時刻〜終わり・期間・備考／やること: 遅れたときの時刻・担当・子タスク・日付・備考／進行中: 進み具合の棒と予定の印・手順・待っているもの・最後の経過、右に期間）。○でその場で済み・数秒「元に戻す」・「残り n件」と「次 HH:MM」・今の時刻に線・全部済むと輪が一度光る。3段との切り替えはやめた。アプリが自動で登録するやること（管理者だけに見せる・`services/autoTasks.js`）: 品目が無い店に「品目を用意する」、導線が無い店に「棚卸の導線を決める」、導線に入っていない品目があれば「導線に入っていない品目 n件」（数は今の値に直す）。条件が解ければ自動で済み、開いている間は日付を今日へ送る。済んだあとに入っていない品目がまた出たら登録し直す（人が済みにしたときは数が増えたときだけ）。人が消した種類は二度と出さない（決まった id `auto_<店舗コード>_…` の消した行が目印。サーバーはこの行を期間に関係なく返す）。背景はアプリの輪2本が別々の速さで傾きを変え、月ごとに輪の色とモチーフ（1月 初日の出〜12月 雪の結晶。`services/seasonBg.js`）が変わる。南半球は6か月ずらし、季節の無い地域（緯度±15°）は出さない。設定の「季節の背景」でオフにできる（端末ごと）。上に画面が重なっている間・裏・1分さわらないと止まる。メニューは 品目・在庫・棚卸・発注・品目リスト整理・スタッフ・帳票・取り込み・レポート・履歴・設定（権限で出し分け。帳票＝書き出す・取り込み＝品目・納品・棚卸。以前の1枚の「データ」を2枚に分けた・2026-12-04）。業務はメニューに置かず、本日の状況の「一覧 ›」（今日の一覧）・「カレンダー ›」（月）から開く（2026-11-30。新着があれば「一覧」に印）。業務の1日は一覧だけ（予定ボードはやめた）。一覧とカレンダーは横につながった2枚で、上のタブか横に払って切り替える（指についてくる・一覧は今日・D-066）。前後の日はカレンダーの月と同じく ⌃ ⌄ と上下に払う（上へ＝次の日。中がスクロールする日は端まで来てから）。その後ろに仮の LINE bot・HACCP（グレー・「準備中」・押せない・2026-11-30）。履歴（`HistoryHub.vue`）は重ねて開く画面で、棚卸・発注（履歴カレンダー）／入出庫（日ごと）／済んだ業務を切り替える。業務・在庫はホームの上に重なる画面（`SessionListPage.vue` の `.sub`）で、戻るは「‹ ホーム」・端末の戻る。右へ引いて戻る操作は無い（2026-12-04）。端末の戻るは直前に開いていた画面へ戻り（開いた順の履歴・`composables/nav.js`・D-068）、最後はホームに行き着き、ホームで戻ると終了の確認（ログイン中はランディングへ戻らない）。再読み込みは開いていた画面のまま（業務は一覧とその日／カレンダーも。シート・確認は閉じる。履歴の無い起動は進行中の棚卸へ・2026-12-05）。横に払って切り替える面は、画面の端から始まった指では払わない（戻るのジェスチャと取り違えない）。業務のカレンダーの月送りは上下。レポート・設定も重ねて開く画面（`ManagerDashboard.vue`・`SettingsPage.vue`）。HACCP を入れるときは、使う店だけメニューに出す予定 | 375px、keyboard、実機でrelease candidateを再確認 |
| 品目写真 | Appで一覧用128px正方形と拡大用長辺800pxへ圧縮し、`config.images`に参照を持つ。Workerの認証付きupload/deleteと非公開R2へ保存し、推測困難なIDを含む`/img`から表示する | production Worker/R2 binding、写真削除、URL共有範囲を実環境で確認。品目削除時の孤児R2 cleanupと共有結果への表示は未対応 |
| session | 棚卸/発注を開始・中断・再開・完了。完了済みは削除不可。進行中の破棄は24時間`discarded_sessions`へ保持し、同種の別sessionが無ければ復元できる | productionでは0018適用後にWorker、Appの順で更新する |
| 入出庫 | localStorage cacheに即時保存し、`GET/POST/DELETE /store/:code/movements*`でD1へ保存。auth後と画面表示時にremoteをid mergeする。real-time WS同期は行わない | 実D1・別端末のrelease確認はWEB-07 |
| PDF | App UIは`pdfjs-dist`で端末内解析だけ。Worker `POST /pdf`は2026-10-08に廃止（User決定・DS-07） | — |
| plan/trial | 通常登録は`plan=free`。trial/Stripe処理はない。`DEFAULT_LIMITS_ENFORCED=false`のため、2台・150品目・履歴3回の固定上限は現在無効 | 規約・画面・Workerと同じ説明であることをWEB-06で確認 |
| 棚卸履歴 | sessionIdをidentityとして`sessions`、`inventory_lines`、`store_history`を完了APIの1 batchで保存。別端末はlines/history/audit APIから復元する | release candidateの実D1・別browser確認はWEB-07 |
| 共有結果 | 完了から3日間、店舗code + session UUIDのURLを知る人へ、数量、単価、小計、合計、参加者、操作履歴を読み取り専用で表示 | URL共有範囲とprivacy説明をWEB-09〜10で確認 |

repositoryのCORS実装とallowlistは現行Pages hostを含みます。ただしmigration 0018、Pages routing、
CORS、smokeを含むproduction状態はrelease candidateの対象SHAで再検証し、
[Web公開準備](quality-foundation/web-release-readiness.md)だけで判定します。

## 将来A1の境界（現行仕様ではない）

[D-021](quality-foundation/decisions.md#d-021--web先行とplay向け将来フローの分離)で確定した将来像は、
Android app内登録を起点とする14日Pro trial、終了後Free、Webで明示契約したStripe entitlementの
同一accountへの反映です。Web登録者へのtrial、Stripe/backendの単独公開順、起算・再登録防止・grace、
価格と上限は未決です。W1 codeにこれらの処理はありません。

---

## 1. 参考snapshot（旧オンボーディング本文）

> 以下は従来の設計説明を履歴参照用に残したものです。現行挙動・認証・公開可否の判断には使用せず、
> 上の「現行W1 code baseline」とAPI設計書、code/migrationを優先してください。

### 背景と課題

飲食店の棚卸作業は月1〜2回、閉店後に手作業で行われる。紙に在庫を書き出しながら複数スタッフが分担するが、集計のタイピングミス・転記漏れ・複数端末の結果マージが属人化しており、1回の棚卸に2〜3時間かかるケースも珍しくない。

### 解決アプローチ

- **音声入力**: 棚の前でスマホに話しかけるだけで数量を登録
- **辞書変換**: 音声認識の誤認識を品目別辞書で自動補正
- **リアルタイム同期**: 複数スタッフが別エリアを同時に担当し、結果が即時合算される
- **完了履歴**: 過去セッションのスナップショットをカテゴリ別に閲覧・CSV出力できる

### 対象ユーザー

飲食店オーナー・店長・パート従業員。技術知識は不要。スマートフォン（iOS/Android）のブラウザで動作する PWA として提供する。

---

## 画面の言葉（UI-006・D-051）

この文書と code は作る側の言葉（room・host・guest・axis など）を使う。画面では次の言葉にそろえる。

| 作る側 | 画面 |
|---|---|
| ルーム（作る・参加） | 招待（招待する・招待から参加・招待を終える） |
| ホスト／ゲスト | まとめ役／参加者 |
| 品目リスト・品目マスタ | 品目 |
| ジャンル・カテゴリ（品目の種類） | 分類（CSVの列名「カテゴリ」はそのまま） |
| 品目リスト整理・品目並び替え・非表示 | 品目整理（D-067。以前は「並べ方」。中は「導線作成」「並びを作成」（以前は「仕入先などで分ける」）「非表示」） |
| 要確認（在庫の絞り込み） | 情報不足 |
| 帳簿・理論在庫 | 記録（「記録との差」） |
| 棚卸・発注に人が入っている | 数えています（止まっていれば「中断中」）。何日も続くやることは「進行中」 |
| いつか | 日付なし |
| 業務管理・日誌 | 業務 |

変えないもの: 導線、子タスク／手順、発注点・補充目標、入数。
説明文は最初から出さず、必要なところだけ「?」（`HelpTip.vue`）で開く。

## 2. システム要件

### 2.1 機能要件

| # | 機能 | 詳細 |
|---|------|------|
| F-01 | 店舗登録・ログイン | 店舗コード + PIN 認証。複数端末から同一店舗にアクセス可能 |
| F-02 | 品目リスト管理 | PDF / CSV / Excel からインポート。カテゴリ付き品目マスタを D1 に保存 |
| F-03 | 棚卸セッション | セッション単位で開始・中断・再開・完了を管理 |
| F-04 | 在庫入力 | テキスト入力・音声入力（Web Speech API）。数量・単位を登録 |
| F-05 | 辞書補正 | 音声認識結果を品目ごとの別名辞書で正規化 |
| F-06 | リアルタイム同期 | WebSocket（Durable Object）でホスト/ゲスト間の在庫を即時共有 |
| F-07 | 変更履歴 | 誰がいつ何を変更したかの auditLog を Durable Object に保持 |
| F-08 | 完了・スナップショット | セッション完了時に在庫をカテゴリ別スナップショットとして保存。完了した棚卸は、最初の完了から3日以内・そのあとに別の棚卸を完了していない・ほかに進行中が無いとき、詳細の「続きから再開」で同じ棚卸（同じ id・同じ招待リンク）を進行中へ戻せる（オーナー・管理者と完了した人。以前のひとりで直す「修正」はこれにまとめた・D-048・2026-11-30）。再開して入れた数は最初に完了した時点の在庫として記録し、論理在庫はこの棚卸＋それより後の入出庫で出す。その後に入出庫があれば、再開の確認と再開中の帯で知らせる（押すと一覧）。取り消した完了は `session_reopens` に残す。再開中は破棄できない |
| F-09 | 履歴閲覧・CSV出力 | 完了スナップショットをカテゴリアコーディオンで表示し CSV ダウンロード。履歴（メニュー）は新しい日からの一覧で、棚卸・発注／入出庫／済んだ業務／削除した業務／変更のタブ（短い名前「棚卸・入出庫・済んだ・削除・変更」、横に払っても切り替わる・2026-12-05）と種類ごとの色のタグ。破棄した棚卸・発注は24時間、削除した業務は30日出し、元に戻せる（D-049） |
| F-10 | チャット | セッション中のスタッフ間テキストチャット（WebSocket 経由） |
| F-11 | 発注 | 発注セッション、発注履歴、入庫への反映を管理 |
| F-12 | 入出庫 | 入庫・出庫をlocal cacheとD1へ保存。取り消しは印を付けて残す（0019）。入庫ごとに期限・買った日を持てる（0034）。**入出庫で在庫の数が変わる**：在庫ページの数は理論在庫（直近の棚卸＋その後の入庫−出庫・`useStockView`）で、要補充もこの数で判定する（0.218.0・PROD-001。0.187.0 の「棚卸の数だけ」を置き換え）。棚卸の結果には帳簿（前の棚卸＋その品目を数えた時点までの入出庫）との差を出す（`services/stockGap`）。レポートの金額は数えた数のまま。**在庫の画面でそのまま入出庫**（D-050・2026-12-03）: 行の在庫の両側の＋−（＋はケース入数が2以上なら1ケース、ほかは1。−は1）と、数を押すとテンキー（入れる/減らす・ケースで入れる・期限/仕入れ日）。押しただけでは保存せず下書き（端末に残る）、下の帯（日付・メモ・やめる・記録）の「記録」で入庫1件・出庫1件に分けて残す。数秒「元に戻す」。在庫の数を「この数にする」とは書き換えない。入出庫の権限が無い人・棚卸の最中は出さない。記録していないまま「‹ ホーム」で戻ると確かめる（入れた数は残る）。**包装**（D-050②）: ケース入数（`config.lotSizes`）と、間の単位（袋・箱など）・ケースの名前・＋−の増え方（`config.packs`）。在庫と記録は1個（在庫の単位）のまま、テンキーで 1個・間の単位・ケース を選んで入れる。在庫の行に「1ケース＋2袋＋15個」の内訳。＋−はおまかせなら ＋はケース・−は1個（品目の情報で選べる）。半端（0.5）はテンキーの1個だけ。ケース入数が無い品目は、テンキーの「ケース（入数を決める）」でその場で一度だけ決める（品目を直せる人）。Worker は packs を知らない古い端末の保存で前の値を残し、ルームの品目リストでも中継する。変えるのは item.edit。品目の情報の入出庫は「＋ 入れる・− 減らす」から在庫の画面のテンキーへ（品目の情報の中では入れない）。まだ入庫していない発注（直近30日）は在庫の画面の「◯/◯ の発注を入庫にする」で下書きに入れ、記録すると入庫に発注 ID が付いて入庫済みになる。以前の入出庫の画面（`MovementPage`）はやめた（D-050③）。**取り込みの規格**（D-050④）: 列に「規格」を指定でき（荷姿・容量も候補）、「50入×10袋」「50×10」「10袋×50入」「500(50×10)」「24入」などからケース入数と間の単位の候補を読む（`services/packSpec.js`）。入数の欄が規格の書き方なら数としては入れない。取り込みの確認画面に「規格から入数を読み取りました」を出し、数を直す・使わないを選んでから取り込む（読めないものは空のまま・ケースで入れるときに訊く）。**品目・在庫の3つのモード**（D-052・2026-12-03）: メニューの名前は「品目・在庫」。上で 在庫（今の数・行を押すと品目の情報）／入出庫（＋−・テンキー・帯。「個で・ケースで」）／発注点（テンキー・確定して次へ・候補・分類ごとに「まとめて」）を切り替える。発注点のモードは orderSettings の権限。絞り込みはプルダウン（すべて・要補充・期限・情報不足・非表示・発注点の未設定だけ、「重複かも」は候補の一覧を開く）。絞り込みとモードの道具（1つずつ/ケースずつ・まとめて・?）は1行で高さ固定、モードを替えても表の位置が動かない。ケースずつで動く＋−は青。まだ入庫していない発注の知らせはどのモードでも出し、押すと入出庫へ（理論在庫が入庫を反映しているかをここで確かめられる）。業務の画面（月・今日の一覧の上）にも「まだ入庫していない発注 ◯件」を出し、押すと品目・在庫の入出庫にその発注を入れて開く（入出庫の権限・棚卸の最中は出さない・2026-12-03）。PC（1024px以上）では表を幅いっぱい（上限 1080px）、上の段も同じ幅、記録の帯は左のメニューを避ける |
| F-13 | account削除 | App内または公開Web画面から再認証し、account関連dataを削除 |
| F-14 | スタッフ・権限 | オーナー（店を登録した人）・スタッフ。肩書きはやめ、**招待のときに権限を選ぶ**（4まとまり＋「スタッフの管理」＝管理者・店に1人。0040・User 2026-12-02）。招待URLで参加申請→承認。スタッフは本人のPINでログインし、記録の「誰が」は本人になる。権限は人ごとに在庫管理・タスク管理・データの更新・レポートの4まとまり（`worker/src/permissions.js` と `app/src/services/permissions.js` が同じ中身）（0022〜0024・0027） |
| F-15 | 日誌 | 店のカレンダー。月→日のタイムラインで、やること（担当・時刻・期限・進行中・備考）、定期（毎日・毎週・毎月。チェック表つきも。作る・直すは＋と同じ画面・D-037）、イベント（過去の日も・期間・月は細い線・D-039・D-041）、棚卸・発注・入出庫の記録を見る（0020・0024・0026〜0031・0033）。やること・進行中を押して開く詳細では、メモ（備考）を全文・改行どおりに出し、その場で「編集」できる（`TaskMemo.vue`・2026-11-30。直せるのは作った人・管理者・完了にできる人、済んだものは見るだけ） |
| ~~F-16~~ | ~~申し送り~~ | 2026-12-05 にやめた（table は 0049 で消した） |
| F-17 | 通知 | Web Push。端末ごとに「受け取る」のON・OFFだけ（種類・時刻の選択は2026-10-16にやめた）。月末の棚卸・しばらく棚卸していない・途中の棚卸・やることの日・やることの追加・担当になったとき・発注の締切・スタッフの参加申請を知らせる（0021・0026・0028） |
| F-18 | ログイン中・作業の記録 | いま誰がアプリを開いているか、いつ・どれくらい開いていたか、その人がやったことを、使用履歴の権限がある人だけが見る（0025） |
| F-19 | 品目の備考 | 棚卸・発注で品目ごとに備考を付ける。そのsessionの中だけで、棚卸は完了snapshotに残る。発注の備考は完了後に残らない |
| F-20 | 品目の ID・名前の変更・統合 | 品目は変わらない ID（`config.itemIds`・店舗コード＋最初の名前から決まる）で記録と結ぶ。名前を変えても前の棚卸・入出庫・期限はつながる（在庫タブの品目の情報・棚卸の中の編集）。同じ品目らしい組を「重複かも」に出し（コードが同じ／名前と単位が同じ／名前が似ている）、1つにまとめられる。まとめても記録の行は書き換えず、消した ID → 残した ID の付け替え（`config.itemAliases`）を足すだけで、しばらくは元に戻せる。単位が違えばまとめない。「別の品目」と答えた組は次から出さない（`config.notDuplicates`）（ITEM-001・0038） |
| F-21 | 帳票 | メニューの「帳票」（D-062・2026-12-04）。月（1日〜末日）を選び、棚卸表（月の最後の棚卸・棚卸したときの単価・合計）・在庫受払表（期首＝前日の帳簿、＋入庫−出庫＝帳簿、実棚＝月の最後の棚卸、差＝実棚−数えた時点の帳簿）・入出庫台帳（取り消しも「取消」で残す）を見て、PDF（印刷の画面で保存・A4横）・Excel（日本語の見出し・合計）・CSV（英字の見出し・1行1件・合計なし・BOM付きUTF-8）で出す。金額を見る権限が無い人は金額の列なし。会計ソフト（freee など）に入れる期末棚卸高は棚卸表の合計で、棚卸表の PDF はその根拠として保存する（2026-12-04。画面に別枠では出さない・帳票の種類に説明文を付けない 2026-12-05）。発注書・日報・衛生管理の記録は準備中。今までの書き出すは帳票の「データの書き出し」から。中身 `services/reportBuild.js`、ファイル `utils/reportFile.js`、画面 `ReportsPage.vue`
| F-22 | 非表示の候補・品目整理の非表示・棚卸の行スワイプ | D-067（2026-12-05）。非表示は品目整理の「非表示」だけで扱う。だれでも「非表示の候補」に挙げられる（棚卸の入力画面・行の長押し）。品目整理の「非表示」で候補（だれが・いつ）と非表示中を切り替え（上のタブ＋横に払う）、複数選んで隠す・候補から外す・戻す（item.edit）。在庫が残る品目は確かめる。候補の数はメニューの品目整理に出す。棚卸の行は右へ払うと「あとで数える」、左へ払うと 0（数が入っていれば確かめる）。行を長押し（PCは右クリック）すると、先に操作（0／数を入れる／あとで数える／非表示の候補）を選び、品目を押して選んで、まとめて決める（数が入っている品目は1回だけ確かめる）。品目・在庫の情報シートは項目を押してその場で直す（「編集する」ボタンなし）。在庫・入出庫・発注点の数の箱は同じ大きさ・同じ位置。行の左スワイプの非表示・参加者の非表示の申請はやめた。中身 `config.hideCandidates`、画面 `HideManagePage.vue`・`useRowSwipeActions.js` |

### 2.2 非機能要件

| 区分 | 要件 |
|------|------|
| パフォーマンス | 音声入力の遅延 < 500ms。在庫更新の他端末への反映 < 1秒（WebSocket） |
| オフライン | 接続断中も入力継続可能。再接続時に updatedAt タイムスタンプでマージ |
| モバイル最適化 | iPhone SE2 以上で動作。タップ領域 44px 以上。最小フォント 13px |
| PWA | ホーム画面追加・オフラインキャッシュ（vite-plugin-pwa + Workbox） |
| セキュリティ | Bearer token、PIN再認証、店舗境界、CORS fail-closed。shopCodeだけを秘密情報とは扱わない |
| スケーラビリティ | Cloudflare のエッジで自動スケール。1 DO = 1 店舗ルームで他店舗との完全分離 |

---

## 3. アーキテクチャ

### 3.1 全体構成

```
┌─────────────────────────────────────────────────────────────────┐
│                         ブラウザ (PWA)                           │
│                                                                   │
│  App.vue ─── SessionListPage / InventoryView / Modals            │
│               │                                                   │
│  Composables: useSession / useInventory / useConfig               │
│               useSync / useAuth / useHistory / useStore           │
│               │                                                   │
│  localStorage: 在庫・品目・認証トークン・履歴スナップショット      │
└──────────────────────┬───────────────────────────────────────────┘
                       │ HTTPS REST / WebSocket
┌──────────────────────▼───────────────────────────────────────────┐
│                  Cloudflare Workers (index.js)                    │
│  ルーティング・認証検証・D1 クエリ・Durable Object 転送            │
└───────────────────┬──────────────────────────┬───────────────────┘
                    │                          │
        ┌───────────▼──────────┐  ┌───────────▼────────────┐
        │  D1 (SQLite)         │  │  Durable Object        │
        │  stores / sessions   │  │  RoomDO                │
        │  セッション履歴・認証  │  │  WebSocket ハブ         │
        │                      │  │  在庫デルタ同期          │
        │                      │  │  auditLog              │
        └──────────────────────┘  └────────────────────────┘
```

### 3.2 技術スタック

| レイヤー | 技術 | 選定理由 |
|---------|------|---------|
| フロントエンド | Vue 3 + Vite | Composition API の composable パターンが状態分離に適している |
| PWA | vite-plugin-pwa + Workbox | ホーム画面追加・オフラインキャッシュ |
| 音声認識 | Web Speech API | ネイティブ API のため追加 SDK 不要 |
| PDF解析 | pdfjs-dist | クライアント側処理（Worker 移行を検討中→ roadmap.md） |
| HTTP + Auth | Cloudflare Workers | エッジ実行、D1/DO へのバインディングが標準機能 |
| リアルタイム同期 | Cloudflare Durable Objects | 1店舗 = 1 DO インスタンスで分離・WebSocket を集中管理 |
| DB | Cloudflare D1 (SQLite) | セッション履歴・認証。無料枠で十分 |
| ホスティング | Cloudflare Pages | Workers と同一プラットフォームでデプロイが単純 |

---

## 4. データモデル

### 4.1 D1 スキーマ

スキーマの正は `worker/migrations/`（0001〜0034）。主要テーブルの概要:

| テーブル | 役割 | 補足 |
|---|---|---|
| `stores` | 店舗・認証・プラン・削除状態 | `pin_hash` は **PBKDF2**（100,000反復・ランダムsalt、旧SHA-256からログイン時に透過移行）。削除中は`deletion_pending_at` / `deletion_request_id`、完了後は7日匿名tombstone |
| `auth_tokens` | Bearer トークン（30日有効） | ログインごとに発行。`stores` とは分離 |
| `sessions` | 棚卸/発注セッション | `type`でstock/orderを区別。statusは`active`/`completed`（旧`incomplete`は後方互換）。破棄中は`deleted_at`を持つ |
| `store_history` | 完了スナップショット | 最新50件。R2アーカイブ移行が将来課題（db-design-v2） |
| `inventory_lines` | 1品目1行の時系列（分析用） | db-design-v2 Step 1 |
| `orders` | 発注レコード | v0.48 |
| `movements` / `movement_lines` | 入出庫レコード | 0010 |
| `login_attempts` / `ip_attempts` | レート制限 | フェイルオープン実装 |
| `push_subscriptions` | プッシュ通知購読 | |
| `account_deletion_receipts` | 削除再送の冪等receipt | account識別子なし、7日後cron削除（0011） |
| `import_batch_requests` | 過去棚卸取込の要求台帳（応答喪失からの再送判定） | 0015 |
| `session_completions` | 棚卸完了のclaim（確定は最初の1要求だけ） | 0016 |
| `session_reopens` | 完了した棚卸を再開したとき、取り消した完了の控え（時刻・人・件数・合計・指紋・snapshot）。`sessions.reopened_at`（再開中）・`reopen_as_of`（最初の完了の時刻）も 0039 | 0039 |
| `session_audit` | session単位の操作履歴。entry idで冪等 | 0017 |
| `discarded_sessions` | 破棄時刻と復元用下書きを24時間保持 | 0018。期限後は関連dataごとpurge |
| `tasks` / `task_notes` | 日誌のやること（担当・時刻・期限・進行中・公開範囲・備考）と経過 | 0020・0024・0026〜0029・0031・0033 |
| `checklists` / `checklist_runs` | 定期（チェック表）と日ごとの✓ | 0030 |
| ~~`handoffs`~~ | 申し送り（伝える／頼む）。2026-12-05にやめ、0049 で table ごと消した | 0032・0049 |
| `staff` / `staff_invites` / `staff_login_attempts` | スタッフ・招待・スタッフloginの失敗制限。`auth_tokens.staff_id`で本人のtoken | 0022 |
| `work_sessions` | アプリを開いていた記録 | 0025 |
| `push_sent` | 送った通知の印（二重送信を防ぐ）。`push_subscriptions.actor_id`で端末の本人（`prefs_json` は 2026-12-06 から読み書きしない。次の migration で消す） | 0021・0026 |
| （列の追加） | `movements.deleted_at` / `created_by(_id)`（0019・0023）、`sessions.started_by(_id)`等（0023）、`stores.owner_name` / `owner_unified_at`（0027）、`movement_lines.lot_date` / `lot_kind`（0034） | |

### 4.2 localStorage キー（`utils/storageKeys.js` で一元管理）

キーの正（名前・一覧）は `app/src/utils/storageKeys.js` の `STORAGE_KEYS`。ここでは分類のみ:

| 分類 | キー例 | 備考 |
|-----|----|------|
| 業務データ | `inventory_v1` / `inventory_config_v1` / `inventory_history_v1` / `inventory_orders_v1` / `inventory_movements_v1` / `inventory_aliases_v1` / `inventory_master_v1` | **アカウント切替時に全消去**（`_data_owner` マーカー・S-10 対策、`composables/accountData.js`） |
| 認証・セッション | `_auth_token` / `_auth_store_name` / `_shop_code` / `_pending_session_v1` / `_sync_session_v1` / `_host_token_<shopCode>` | `_auth_token` は平文保存。CSPは`app/public/_headers`に設定済み |
| 端末固有（保持） | `_device_id` / `_device_name` / UI設定 | アカウント切替でも消さない |

### 4.3 Durable Object 状態

DO Storage（永続化）とメモリ（接続中のみ）の2層。

```
DO Storage:
  inventory      → Map<item, { qty, unit, updatedAt }>
  auditLog       → Array<AuditEntry>（最大200件）
  hostToken      → string（ホスト認証用）
  config         → { items[], aliases{} }

メモリ（WebSocket セッション）:
  connections    → Map<ws, { role, deviceId, displayName, sessionUUID }>
  sessionId      → 現在の D1 sessions.id（ゲストへの通知用）
```

### 4.4 取込の契約（CSV / Excel / PDF 共通）

取込が守る約束は1つ ── **黙ってデータを壊さない**。壊さない守り方は
「捨てる」ではなく「言う」。行を消すと、なぜ消えたのかが画面から消えるため。

| 入力 | 扱い | 画面に出るもの |
|---|---|---|
| 品目名が空 | 行を除外 | 除外の件数と行番号 |
| 数値の欄が読めない（`約980円`・上限超過） | **その欄だけ**触らず、行は取り込む | 「読めず」の件数・行番号・元の値。既存値は変わらない |
| 列数がヘッダと違う | 読めた列だけ使って取り込む | 件数と行番号 |
| 小計・合計・【野菜】等 | 既定で除外 | 理由つきの一覧＋「これらも取り込む」で戻せる |
| 同じ名前・同じコード | 先の行を採用（統合） | 統合した行数 |
| 同じ名前・違うコード | 既定は先の行を採用 | 「別の商品かもしれません」＋コードを名前に付けて別々に登録する選択 |
| 品目名が上限超過 | 200文字へ切り詰め | 切り詰めた件数と結果 |

補足:

- **見出しの突き合わせは NFKC 正規化する**（`utils/importText.js`）。実運用の帳票は
  半角カナで書かれるため（`商品ｺｰﾄﾞ`）、字形をそろえないと読めている列を取りこぼす。
  品目名そのものの同一判定には使わない（`ﾄﾏﾄ` と `トマト` を同じ品目とみなすのは別の判断）。
- **入数（lotSize）・前月実績（prevMonth）は数値契約に載せていない。** 単価は読めなければ
  その欄を落とすのに、この2つは文字列のまま通す。実物の帳票が入数の欄をサイズ（S / M / L）
  として使っているためで、数値契約をかけると通っている取込が落ちる。
  **不揃いだと分かった上でそうしている**（User判断 2026-09-02）。
  数値として扱いたくなったときは、この運用を壊さない移行手順を先に決めること。
- **発注点の列を持つファイルは、発注点を全部置き直す。** そのため「読めなかった」を
  何もせず放置すると「解除」に化ける。読めなかった行だけは既存値を置き直している
  （`row.reorderPointUnreadable`）。
- **列指定の画面（`ImportMapper`）は、問いの順番を固定する。** 見出しの行 →
  （無ければ）最初の品目名 → 必須項目。自動検出で決まったものを訊かない作りにすると、
  ファイルの形で問いの形が変わり、使うたびに「今回はどの画面だっけ」から始まる。
  訊く回数の最小化より学習容易性を優先する（User判断 2026-09-03）。
- **読み方は「レシピ」として保存できる**（`composables/importRecipes.js`）。
  指紋は見出しの名前の集合（見出しの無い表は列の形／PDFはトークンのx座標）で、
  一致は Jaccard 0.6。列は番号だけでなく見出しの名前も控えるので、
  来月その帳票の列が1本増えても追える。覚えるのは読み方だけで、品目の中身は覚えない。
- **PDFの列指定は同じ項目を複数のxに割り当てられる。** 1ページに同じ表が2枚並ぶ帳票
  （2段組み）で、段を分けずに読むと右段の値が左段の列へ吸い込まれて連結される。
  `extractRows` は `_splitSections` で段ごとに読む。

---

## 5. コンポーネント構成

### 5.1 画面遷移

```
landing
  └─ sessions（SessionListPage.vue）
       ├─ [新規開始] → session-view
       └─ [再開]    → session-view
            ├─ SyncModal.vue   （ルーム作成・参加・履歴）
            ├─ ConfirmModal.vue （数量確認ダイアログ）
            ├─ ChatModal.vue   （スタッフチャット）
            └─ SessionDetailPage.vue（完了した棚卸の閲覧・書き出し）
```

### 5.2 Composable 責務

| Composable | 責務 | シングルトン |
|------------|------|------------|
| `useSession.js` | D1 sessions テーブルへの書き込み集約。`_finalized` フラグで完了後の上書きを防止 | ✅ |
| `useInventory.js` | 在庫 CRUD・localStorage 永続化・`filledCount` 算出 | ✅ |
| `useConfig.js` | 品目リスト・辞書・CSV/PDF インポート・D1 設定同期 | ✅ |
| `useSync.js` | WebSocket 接続管理・ホスト/ゲスト役割・在庫デルタ配信 | ✅ |
| `useAuth.js` | Bearer トークン管理・セッション CRUD API | ✅ |
| `useHistory.js` | 完了スナップショット保存・CSV エクスポート | ✅ |
| `useStore.js` | `shopCode` リアクティブ ref（他 composable で共有） | ✅ |

> シングルトン = モジュールスコープで状態を保持。`useXxx()` は同一インスタンスを返す。

---

## 6. セッションライフサイクル

```
SessionListPage
  │
  ├─[新規開始]─▶ createSession(D1) → begin() → resetToDefault() → session-view
  │                                                  ↑ 品目リストをリセット（毎回インポート必須）
  │
  └─[再開]─────▶ resume(session)  → loadConfig(D1) → session-view
                                      ↑ 前回の品目リストを復元

session-view（入力中）
  │  filledCount が変化するたびに touch(count) → 2秒デバウンス → updateSession(active)
  │
  ├─[完了]──────▶ complete(count) → updateSession(completed) → saveSnapshot() → sessions
  │
  └─[一覧へ戻る]▶ leaveRoom()（ゲストはそのまま継続）
                   markActive(count) → updateSession(active)
                   clearSession() → sessions
```

### `useSession.js` の不変条件

- `_finalized = true` になった後は `touch()` / `markActive()` が D1 への書き込みをスキップする
- `complete()` は必ず保留中の `touch()` タイマーをキャンセルしてから `_finalized = true` にセットする
- `begin()` / `resume()` / `clear()` は `_finalized` をリセットする

---

## 7. リアルタイム同期

詳細は `docs/sync-spec.md` を参照。ここでは概要のみ記載。

### 接続トポロジー

```
ホスト ─── WebSocket ─── Durable Object (RoomDO) ─── WebSocket ─── ゲスト A
                                                 └── WebSocket ─── ゲスト B
```

### ホスト退出時の動作（v2 以降）

ホストが「一覧へ戻る」を選択した場合:
1. ホスト側: `leaveRoom()` → WebSocket 切断。DO はルームを維持する
2. ゲスト側: `host_left` イベントを受信 → ゲストは接続継続し入力を継続できる
3. ホストが再度ルームに入室した場合: `hostToken` で再認証しホスト権限を回復

> `dissolveRoom()` はルームを完全破棄（全員切断）。ホストが「完了」した場合のみ使用する。

### 在庫マージ（オフライン対応）

再接続時に `_disconnectedAt` タイムスタンプと各エントリの `updatedAt` を比較する三方向マージを実施。ローカル優先・サーバー優先のどちらが適切かを品目ごとに判定する。

---

## 8. Worker API 一覧

**API の正は `docs/api-design.md`**（認証区分・リクエスト/レスポンス形式を含む）。
主な系統: `/auth/*`（認証）、`/store/:code/*`（config・inventory・history・sessions・orders・imports・
push/subscribe・sessions/:id/complete・audit・discarded・restore）、`/room/:code/*`（ws・status・dissolve・result）、
`/health`（`/pdf`は2026-10-08廃止）。

認証は3段階: Bearer必須（sessions、push）／ソフト認証（PIN設定店舗のみ同店舗Bearer必須 =
`verifyStoreAccess`）／無認証（resultはURLが鍵＋IPレート制限）。

---

## 9. 開発・デプロイ手順

### ローカル開発

```bash
# フロントエンド
cd app
cp .env.example .env.local   # VITE_SYNC_WORKER_URL を設定
npm install
npm run dev

# Worker（ローカル）
cd worker
npx wrangler dev
```

### ビルド・デプロイ

```bash
# フロントエンド
cd app && npm run build       # コミット前に必ず実行（型チェック兼）

# Worker
cd worker && npx wrangler deploy
```

### ブランチ戦略

- 作業branchは固定名を前提にせず、開始時に`git branch --show-current`で確認する。
- mainへの統合、deploy、migration、commit、pushはrepositoryの作業規則とUser承認に従う。

---

## 10. 既知の制限・今後の課題

実行計画は `docs/roadmap.md`・現在地は `docs/project-status.md`。主要な既知課題を抜粋（2026-07-15更新）:

| 課題 | 影響 | 対応状況 |
|------|------|---------|
| 入出庫はlocal cache + D1だが本番0010未適用 | repository実装は端末間取得に対応するが、production schemaでは利用不可 | WEB-001でmigration preflight・適用・smoke |
| PIN 忘れ時の復旧手段がない | 完全ロックアウト（連絡先を保持していない） | リカバリーコード or メールを検討（C-07） |
| CSPあり・tokenはlocalStorage平文 | XSS成立時のtoken漏洩riskは残る | production responseでCSPをsmokeし、XSS対策を継続 |
| Google OAuth 未対応 | PIN 管理が必要 | Phase 2 候補 |
| App.vue 3,400行 | 同期バグ混入率 | R-01 分割（専用セッション推奨） |
