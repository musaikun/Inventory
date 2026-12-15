# 2026-12-15 CodeQL の残り1件と PR #9（develop → main）の競合を解く（0.293.3）

- 0.293.2 のあと CodeQL に1件残った（`scripts/health/legal.mjs` の htmlText で `<!--` が残りうる）。タグを外したあとに残った `<`・`>` も空白にした。
  公開の規約・ポリシーとの照合（`compareLegal`）は前後とも一致のまま
- User の依頼（2026-12-15）「マージして、developに最新をこうしん」: PR #9 は develop → main。D-045 では main を統合しないが、User がマージを決めた
- 競合: `main` だけにある2 commit（2026-08-28・09-19）が `.github/workflows/health-check.yml`・`production-backend.yml` を足していて、develop の同じファイルと add/add。
  develop で main を取り込み、2つとも develop の版（今使っている新しい版）を残した。中身は develop と同じで、main の古い版は入れない
- 本番への影響: main への push で動く workflow は `ci.yml`（テストだけ）。本番 Worker の反映は今までどおり Production Backend の手動ボタンだけ
- 0.293.4: CodeQL が htmlText の1行に続けた2つの外し方を見分けなかったので、ループの中で1文ずつに分けた
