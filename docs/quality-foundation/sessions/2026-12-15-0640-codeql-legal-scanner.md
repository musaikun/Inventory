# 2026-12-15 CodeQL: legal.mjs の htmlText を前から読む形に（0.293.5）

- 0.293.4 でも CodeQL が htmlText のコメント・script の外し方を2件残した（ループで繰り返しても正規表現の置き換えは指摘される）
- 変更: コメントと script・style・nav・footer の塊を、正規表現の置き換えではなく前から読んで外す `dropBlocks` にした。閉じが無ければ最後まで外す。
  そのあとのタグの外し方と、残った `<`・`>` を空白にするのは前のまま
- 検証: scripts/health のテスト112件 OK、公開の規約・ポリシーとの照合（`compareLegal`）は一致のまま
