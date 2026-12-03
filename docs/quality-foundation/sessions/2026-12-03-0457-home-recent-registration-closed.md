# ホームの最近の記録をやめる・ログインの4桁の案内を消す・新規登録の停止（0.251.1）

## User の依頼
- ホームの「最近の記録」を削除
- ログイン画面の「まだ6桁に変えていない店は、今までの4桁でも入れます」を削除（4桁でのログイン自体は残す）
- 新規登録を User が許可するまで停止（D-056）

## 変更
- `HomeTop.vue`: 最近の記録（2枚目）を削除
- `AuthPage.vue`: 4桁の案内を削除。「新規登録」タブは `GET /auth/register` が `open:true` のときだけ出す（`useAuth.registrationOpen`）
- Worker: `REGISTRATION_CLOSED = "1"`（wrangler.toml）で `POST /auth/register` を 403 `registration_closed`、`GET /auth/register` → `{ open }`
- E2E のローカル Worker は `--var REGISTRATION_CLOSED:0`
- docs: decisions D-056、api-design

## 検証
- app vitest 261 files / 2376 passed、build OK、worker test 66 files / 827 passed（`registrationClosed.test.js` 追加）
- docs検査 OK、E2E `stock-ui` + `core` 22 passed

## 残件
- サーバー側の停止は本番 Worker の反映（Production Backend workflow を User が押す）が必要。反映前でも、新しいフロントは古い Worker に GET が無いので新規登録を出さない
- 再開するときは wrangler.toml の値を "0" にして本番 Worker を反映
