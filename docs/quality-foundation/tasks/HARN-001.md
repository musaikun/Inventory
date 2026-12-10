# HARN-001 — AI が安全に作り続けるための仕組み（Harness Engineering）

- 状態の正本は [`../task-list.md`](../task-list.md)
- 起点: User 2026-12-10「アプリを継続的に、安全かつ効率的に作り続けるための仕組みを今のうちに」
- 考え方: AI に任せる前提で、AI が迷わず（地図）・壊さず（機械の検査）・自分で確かめられる（見る口）環境を作る。
  地図（AGENTS.md・status.mjs）と記録（task-list・sessions・decisions）と文書の検査はある。弱いのは下の4つ

## 進め方（効く順・User 2026-12-10 了承は B・C から）

- [x] **B. コードの形の検査**（2026-12-10・0.284.38）: `scripts/check-structure.mjs`。CI の関門（ci.yml の docs job、develop-preview の Worker job）
  - 新しいファイルは500行まで。一般の目安（ESLint `max-lines` の既定 300、多くのチームが 300〜500）から、Vue の1画面が収まる 500 にした
  - 超えている既存33件は `scripts/structure-baseline.json` に今の行数を記録し、増やさない（減ったら記録も下げる＝戻れない）。最大は `App.vue` 4,901行
  - 依存の向き: shared は app・worker を読まない、app と worker は互いを読まない（test は除く）。始めた時点で違反0件
  - 確かめた: shared から app を読む・記録より1行増やす・1行減らして記録を下げない、の3つで NG になる
- [x] **C. 画面を撮って確かめる1コマンド**（2026-12-10・0.284.39）: `cd e2e && npm run shots`
  - E2E と同じローカル Worker（Miniflare）とアプリを立ち上げ、見本の店（品目1つ・棚卸1回）を作り、11画面を `e2e/.shots/` に撮る（約45秒）
  - 画面は nav.js の層の名前を履歴に入れて再読み込みで開く（D-068 の仕組みをそのまま使う）。`SHOTS=settings` で絞れる
  - 開いたときの例外で落ち、console.error は `summary.md` に出す。関門ではない（画面は変わり続ける → D-069）
  - 確かめた: 11枚とも狙った画面が出ている（起動の演出・「本日の状況」の取り違えを直した）。エラー0件
- [ ] **D. 週1の掃除**: `status.mjs --check` の警告と大きなファイルの上位を issue にまとめる
- [ ] **A. 本番のエラーを AI が読む**: `scripts/errors.sh` は wrangler のログインが要り、クラウドの AI は読めない。読むだけの口と、その鍵の置き場所を User と決める
