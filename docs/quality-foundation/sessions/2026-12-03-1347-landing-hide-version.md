# 最初の画面（ログイン）から版の表示を外す（0.253.3）

## User の依頼
- ログイン画面の Version と管理コード（commit SHA）の表示をやめる

## 変更
- `LandingPage.vue`: ロゴ横の `v0.x.y (sha)` を削除。版は設定（`SettingsModal`）に残す（D-026 の「どのビルドか」はログイン後に見る）

## 検証
- app vitest 262 files / 2380 passed、build OK

## 残件
- なし
