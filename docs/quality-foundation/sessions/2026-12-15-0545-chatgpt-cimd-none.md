# 2026-12-15 MCP: ChatGPT の CIMD の説明を受ける（0.293.1）

- User の報告: ChatGPT で pantops を外して足し直すと「AI のアプリの説明 (chatgpt.com) を確かめられませんでした: only token_endpoint_auth_method "none" is supported」でつながらない
- 原因: 0.290.0 で CIMD を出してから、ChatGPT は登録（DCR）ではなく自分の説明の URL で来る。その説明は `token_endpoint_auth_method: "private_key_jwt"`（古い形の好み）と
  `token_endpoint_auth_methods_supported: ["none", "private_key_jwt"]` を持つ（OpenAI の Apps SDK の認可の説明。ChatGPT は自分と相手の方法の重なりから選ぶ）。
  `oauthCimd.ts` は好みの欄だけを見て止めていた。それまでは DCR だったので通っていた
- 変更: 好みが `none` 以外でも、一覧に `none` があれば受ける（pantops は `none` だけを出すので ChatGPT は `none`・PKCE で来る）。`none` を選べないアプリは今までどおり止める。
  秘密なし・PKCE・戻り先の照合は DCR と同じで、守りは緩めていない
- 検証: worker vitest 1439 件 OK、tsc OK、check-structure・check-docs-links・check-api-contract・check-rules OK
- 残件: 本番反映（User・Production Backend。migration なし）。反映後に ChatGPT で pantops を足し直す
