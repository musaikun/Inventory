# 2026-12-15 秘密の検査（SEC-09）の誤検知を除外に足す（0.288.1）

- User の依頼: 「確かめて足して」（gitleaks で原因を確かめ、テストの値なら .gitleaksignore に足す）
- 原因: gitleaks v8.30.1 を作業環境に入れ、deff9116 の全履歴で回すと検出は1件だけ。ed571ede の `worker/test/apiDoc.sqlite.test.js` 36行の
  テストの AI 用の鍵の ID（固定の値で秘密ではない）を generic-api-key が誤検知。値は 0167964f で直してある。
- 変更: `.gitleaksignore` にその1件の fingerprint を足した（基準を緩める変更・User 承認）。
- 検証: 足した後に gitleaks を回して検出0件。check-rules。
- 残件: 次の品質の測定で SEC-09・G-SEC-1 が合格に戻るか（issue #16・#17 は2回続けて正常なら閉じる）。
