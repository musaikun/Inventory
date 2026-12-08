# 2026-12-08 — Cloudflare の基準を書き、今のコードと照合する

- version: 0.284.5（docs のみ）
- task: CF-001（新規・未着手）、STD-001（2章目）

User: 「最新のwebアプリの開発基準・Cloudflare のドキュメントは」→ 公式の Workers Best Practices・Rules of Durable Objects・D1 best practices を紹介 →「進めて」

- 変更: `docs/standards/cloudflare.md`（新規。Workers W1〜W11・DO D1〜D9・D1 Q1〜Q5・例外・推奨・出典）、`tasks/CF-001.md`（ずれ8件）、`AGENTS.md`（段階2の表と技術スタックの注意）、`docs/README.md`、`docs/standards/testing.md`（位置づけ）
- 照合（`develop@845bc4a`）で見つけたずれ: RoomDO の `webSocketClose` が close を返さない（互換日が古いので 1006 になりうる）、`hostToken`・旧 PIN ハッシュの比較が `===`、ID に `Math.random()`、source map なし、`request.json()` を上限なしで読む所が27か所、ゲストの品目の依頼がメモリだけ、互換日 2025-01-01、索引を `EXPLAIN` で確かめていない
- 照合の途中で、生存確認で DO を起こさない件は別のセッションが 0.283.0 で直していた（CF-001 から外した）
- Rules of Durable Objects の後半は取得した要約から（原文の確認は次の見直しで）
- 検証: `node scripts/check-docs-links.mjs`
- 次: CF-001 の小さい4件（close の返し・秘密の比較・ID・source map）
