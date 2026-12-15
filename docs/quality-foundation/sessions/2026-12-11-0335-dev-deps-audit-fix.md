# 2026-12-11 03:35 — 開発の依存の脆弱性を、大きな版上げなしで更新

- **依頼**: User「OK」（Dependabot の 79件のうち、開発の依存を `npm audit fix` の範囲で更新）
- **変更**: app・worker の lockfile だけ（package.json は変えていない）。Node 24・npm 11 で `npm audit fix --package-lock-only`
  （npm 10 は peer の解決の不具合 `edgesOut` で止まる）。app 226・worker 59 の版が変わった（babel・vitest・rolldown・lightningcss など）
- **戻したもの**: `npm audit fix` が本番に配る `pdfjs-dist` も 5.6.205 → 5.7.284 に上げていた。受容（5.6.205 で照合）が外れ、PDF の取込の動きも変わりうるので、lockfile のその項目だけ元に戻した
- **結果（npm audit）**: worker 全部 0件（前は high 4・moderate 2）。app 本番 1件（pdfjs-dist・受容済み）・開発 high 2・moderate 5（前は critical 1・high 8・moderate 10・low 1）。
  残る開発の high は vite・vite-plugin-pwa（大きな版上げが要る。別に判断）
- **検証（Node 24）**: app test:gate 1543・test:ui 835・worker 909・E2E core＋smoke 39・split 2・health 44 pass、build OK（sw.js あり）、画面の撮影 11枚・ブラウザのエラー 0件
- **version**: 0.284.63
- **残件**: vite 8 系・vite-plugin-pwa 1 系への上げ（大きな版上げ）・pdfjs-dist 6 系（受容の期限 2027-03-10 までに User 判断）
