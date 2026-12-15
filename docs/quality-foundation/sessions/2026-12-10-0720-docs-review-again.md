# 2026-12-10 07:20 文書全体をもう一度精査（v0.284.34）

- 依頼（User）: 「もう一度文書全体を精査して」
- やり方: 自動の検査（status --check・check-docs-links: リンク・見出し・定数の数値 42件・api-design の経路 64件）は全部通る状態から、
  検査が拾えない型を grep で探した（消した文書への参照・「preview」の古い意味・本文の「最終更新」・README からの抜け・提案箱の実装状況・担当の食い違い）

## 直した

- 鮮度の二重持ち: `reviewed` がある文書の本文の「最終更新:」が食い違っていた（data-safety-audit 10-02・feature-checklist 11-02・enterprise 11-28・d1-recovery 10-01 など）→ 本文から消し、AGENTS.md に「鮮度は reviewed だけ」
- RET-001: 「公開ページは develop preview では出るが本番フロントは User の公開判定」→ develop が本番（D-069）なので push で利用者に出ている
- DM-001: 消した session-log への参照 → git の履歴
- task-list: SEC-005・UI-001 の担当 Claude Code → User（残りは User の判断と目視だけ）
- ai-usage: 「レビュー待ち10件のうち User 7件」→ 数を書かない（今は8件で、すぐ変わる）
- README: ordering-analytics-design・order-history-import-design・standards-gap がどこからも案内されていなかった → 足した
- proposals（2026-11-24 チェック表）: 「未実装（提案のみ）」→ H-1 に近いホームのルーティンの実施の表が 0.279.0 で入った。残りは照合していない・H-2（数値・基準の型）は migration に無く未実装

## 検証

- `node scripts/check-docs-links.mjs` OK・`node scripts/status.mjs --check` OK・`cd app && npm run build`

## 残件

- 保留中の Play 系の文書（google-play-readiness・play-reviewer-guide・data-safety-form-draft・quality-scorecard）は本文の細部を照合していない（A1 で再開するときに）
