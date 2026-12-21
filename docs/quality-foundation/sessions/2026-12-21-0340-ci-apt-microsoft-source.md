# 2026-12-21 — CI: ブラウザを入れる前に Microsoft の apt の取得元を外す

- version: 0.295.47 → **0.295.48**
- task: なし（CI の手当て）

User: 「apt 対策を入れて」
- 原因: develop の画面を出す workflow（Develop Pages Preview）の E2E で、`playwright install --with-deps` の `apt-get update` が
  packages.microsoft.com の 403（`InRelease` が「no longer signed」）で失敗。今日2回（0.295.45・0.295.47）。関門の CI は同じ日に通っていて、取得元の調子による
- 変更: Playwright のブラウザを入れる4つの workflow（`ci.yml`・`develop-preview.yml`・`ui-nightly.yml`・`quality-weekly.yml`）に、
  入れる前の step「Drop Microsoft apt source」を足した。`/etc/apt/sources.list.d/` で packages.microsoft.com を指すファイルを消す
  （該当が無くても 0 で抜ける。run は pipefail なので `|| true`）。ブラウザの部品は Ubuntu の取得元から入る
- 検証: 4つとも YAML として読めることと step の中身を確かめた。コマンドの当たり・外れの終了コードは手元の写しで確かめた（消す代わりに表示）。
  実際の効き目はこの push の CI と画面を出す workflow で確かめる
- 記録: `docs/lessons.md` に1行、`docs/ci-cd.md` の「ブラウザを入れる step」に1行
- 0.295.47（StaffPage の分割）はこの push で画面に出る
