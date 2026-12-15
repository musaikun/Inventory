# 2026-12-15 MCP: AI が品目に画像を付ける・つなぐときは全部の許可（0.294.0）

- User の依頼: 「次に、AIが品目の設定で画像を登録できるようにして」。続けて「悪い、変更なんだけど、MCP接続する時点で、すべての権限はONにして選択させない、これは管理者かオーナーがやる想定だから」
- 画像: 新しい道具 `set_item_images`（まとまり `items.image`・mcpImageTools.ts）。AI は画像の URL を渡し、Worker が取り寄せる（imageFetch.ts）。
  https・443・ユーザー名なし・点を含むドメインだけ（IP の直書き・内向きの名前は断る）。転送は3回まで、転送先も確かめる。5秒・700KB（`IMAGE_MAX_BYTES`）。JPEG・WebP を中身で見る。
  置くのは full（`_f`）だけで、`GET /img/.../t` は t が無ければ f を返す（Worker で縮められないため）。
  画像のある品目は `replace: true` のときだけ差し替え、前のファイルは残す。使わなかった画像はすぐ消す。店ごとに1時間60枚（`AI_IMAGES_PER_HOUR`）。
  保存は handleConfigPatch で、記録帳に「鍵の名前（AI）」で残る。1回10品目まで
- 許可: OAuth でつなぐときは全部のまとまりを渡す（oauthConsent.ts）。同意画面の印を外し、できることを文字で並べた（AiConnectPage.vue）。
  P0 の「求めた以上を渡さない・最初は読むだけ」を持ち主の判断で改めたことを mcp-server.md・mcp-connect-checklist.md・security-review.md に書いた。狭めるのは「つないでいる AI」のまま
- 検証: Worker の vitest 1446件 OK、`tsc --noEmit` OK、check-structure・check-rules・check-docs-links・check-api-contract OK。
  手元では lint（eslint の依存が無い）と app のテスト・vue-tsc は回せないので CI で見る
- 残件: 本番 Worker は User の Production Backend（migration なし）。ChatGPT は道具の一覧の更新が要る。前につないだ AI には `items.image` が付いていないので、メニューの「許可」で足すかつなぎ直す
