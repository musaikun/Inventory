---
summary: 事故・ハマりどころと、そこから得た決まり（1件1行。セッション記録を消す前にここへ移す）
status: 記録
---

# 学び

起きたこと・原因・決まりを1件1行で残す（DOC-006）。セッション記録や tasks を消す前に、残すべき学びをここへ移す。
決まりが文書・コード・CI に入ったら、その場所を「どこへ」に書く。新しいものを上に足す。

| 日付 | 起きたこと | 原因 | 決まり・どこへ |
|---|---|---|---|
| 2026-12-10 | 「消しても git の履歴で読める」はずが、クラウドのセッションでは古い履歴が見えなかった | クラウドは浅い clone（直近約70件） | 古い履歴は `git fetch --unshallow origin` してから探す → AGENTS.md 段階3 |
| 2026-12-10 | 主要な仕様書が 2026-10-02 照合のまま、コードは 60日以上先へ | 文書の同期（D-028）が agent の心がけだけだった | 先頭プロパティ `covers`・`reviewed` と `scripts/status.mjs` の古い候補、CI の警告 → AGENTS.md |
| 2026-12-08 | Obsidian（Remotely Save）の Check が 403 | 端末用トークンをバケットの読み取りだけに絞っている。同期は通る | Check の 403 は無視・Path-Style・Pull Only → `ci-cd.md`「docs を Obsidian へ」 |
| 2026-12-08 | Obsidian の右下に Failed to sync が出続けた | 双方向のまま、読み取り専用の鍵で送ろうとした | Sync Direction は Incremental Pull Only → `ci-cd.md` |
| 2026-12-08 | E2E のブラウザを入れる step が 20分止まった | apt の取得元が遅い（23kB/s） | その step を分けて 8分で打ち切る → `develop-preview.yml` |
| 2026-12-05 | 本番の画面と Worker の版がずれ、本番の機能が壊れた | 不安定なテストが画面の deploy を止め、Worker だけ先に出た | 関門は芯のテストと画面の最小確認だけ・経路の突き合わせ → D-069・`standards/testing.md` |
| 2026-12-03〜05 | 同じテストが 15回落ちても放置された | 追加した最初の回から CI で timeout に掛かる作り（数 MB を実際に作る） | 不安定なテストは見つけたら即タスクにする → `standards/testing.md` |
| 2026-09-19 | 同じ commit で無料版は通り Pro だけ落ちる（run #97〜#105） | `VITE_SYNC_WORKER_URL` を一方は job 全体の env、他方は build step だけに置き、test の通る経路が違った | test に効く環境変数を job 全体の env に置かない → `ci-cd.md` |
| 2026-09-18 | Pro Review の画面が `Failed to fetch` | Worker の script が消え、Cloudflare の 404 が返っていた | 公開 Worker を外から定期的に叩く → `health-check.yml` |
| 2026-08-28 | 本番の画面が `Failed to fetch` | `ALLOWED_ORIGIN` と実際の host 名の食い違い（CORS） | 同上。CORS は fail-closed のまま、origin を変えたら probe する → `health-check.yml`・`security-review.md` |
