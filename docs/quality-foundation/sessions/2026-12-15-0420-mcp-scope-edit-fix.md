# 2026-12-15 MCP: 許可の編集欄の型エラーを直す（0.291.1）

- 原因: 0.291.0（7aa360b1）の `AiMenuPage.vue` で、許可の編集欄を行の `v-for` の外に置いていた。`a` が見えず、画面の型検査（vue-tsc）で落ちた。
  手元に app の node_modules が無く、型検査は CI でしか回せていなかった。
- 変更: 行と編集欄を `<template v-for>` で包んだ。
- もう1つの赤（本番 Worker との経路の突き合わせ）は決まりどおりの止め: 本番 Worker（a45335b6）に `/store/*/ai-keys/*/scopes` が無いので、新しい画面はまだ出さない。
  Production Backend の apply で Worker が入ると、同じ commit の画面が続けて出る（D-069）。
- 残件: 本番反映（User）。
