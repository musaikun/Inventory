# 圏外で付けたルーティンの✓を端末に残す

- task: UX-001
- version: 0.328.0

- User「圏外の記録を残す」。✓を未送信の列（`storeQueue` の `mark`）に載せ、開き直しても残り、つながると送る。決まりは [UX-01](../../ux/screens/UX-01-home.md) の末尾
- Worker: 後から届いた✓は押した時刻で残し、先に付いた✓・後から直された印を変えない（`checklistHandler.ts`）。届いた時刻は変更の記録に残る。migration は無い
- 検証: develop（0.327.10）を取り込んだ後に `node scripts/verify.mjs --all` が全部通過。圏外→開き直し→再接続を実ブラウザで、時刻と上書きをローカルの Worker で確認
- 残り: 本番 Worker への反映（User の preflight → apply）。それまで印の時刻は届いた時刻になり、先に付いたほかの人の✓を上書きしうる。実機は未確認
