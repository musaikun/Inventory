<script setup lang="ts">
// 推奨フォーマットの説明（取込の入口の下。中身は決まった文だけ）
</script>

<template>
  <!-- CSVフォーマット説明 -->
  <details class="format-help">
    <summary>推奨フォーマットを確認（自作する場合）</summary>
    <div class="format-body">
      <p class="format-intro">1行目はヘッダー行（スキップされます）。列2以降は省略可能です。</p>
      <p class="format-intro">「データ管理 › 書き出す › 品目」で書き出したファイルは、そのまま読み戻せます（並び替えの分類・発注点まで復元されます）。</p>

      <div class="col-table">
        <div class="col-row col-head">
          <span>列</span><span>項目名</span><span>説明</span>
        </div>
        <div class="col-row"><span>1</span><span>品目名</span><span>正式名称（必須）</span></div>
        <div class="col-row"><span>2</span><span>単位</span><span>袋・本・個・パックなど（省略可）</span></div>
        <div class="col-row"><span>3</span><span>単価</span><span>在庫金額の計算に使用（省略可）</span></div>
        <div class="col-row"><span>4</span><span>カテゴリ</span><span>分類ごとの表示に使う（省略可）</span></div>
        <div class="col-row"><span>5</span><span>エイリアス</span><span>音声・検索で使う別名・略称、カンマ区切り（省略可）</span></div>
        <div class="col-row"><span>6</span><span>商品コード</span><span>コード入力で直接検索できる（省略可）</span></div>
        <div class="col-row"><span>7</span><span>分類コード</span><span>分類の並び順を数で決める（省略可）</span></div>
        <div class="col-row"><span>8</span><span>前月実績</span><span>入力画面にヒント表示（省略可）</span></div>
        <div class="col-row"><span>9</span><span>入数</span><span>仕入れ単位をヒント表示・入力ミス防止（省略可）</span></div>
        <div class="col-row"><span>10・11</span><span>並び替え①②</span><span>分類先。複数は | 区切り（省略可）</span></div>
        <div class="col-row"><span>12</span><span>発注点</span><span>直近の棚卸の数がこれ以下で「要補充」（省略可）</span></div>
      </div>

      <p class="format-note">
        同じ品目名の行は上書き、無い品目は追加されます。空欄の列は既存の値をそのまま残します。
        ファイルに載っていない品目を消したいときは、確認画面で「全入れ替え」を選んでください。
      </p>

      <p class="format-intro" style="margin-top:10px">記入例：</p>
      <div class="example-table">
        <div class="ex-row ex-head">
          <span>品目名</span><span>単位</span><span>カテゴリ</span><span>エイリアス</span>
        </div>
        <div class="ex-row">
          <span>ビール（プレモル生樽）</span><span>本</span><span>酒類</span><span>生,ビール,プレモル</span>
        </div>
        <div class="ex-row">
          <span>牛乳&#x3000;成分無調整&#x3000;1Lパック</span><span>パック</span><span>乳製品</span><span>牛乳,ミルク</span>
        </div>
        <div class="ex-row">
          <span>レタス&#x3000;1玉</span><span>玉</span><span>野菜</span><span>（省略可）</span>
        </div>
      </div>

      <p class="format-note">エイリアスを設定すると、音声で短縮名を言っても認識されます。<br>PDFから取込むと、品目名に応じてエイリアスが自動設定されます。</p>
    </div>
  </details>
</template>

<style scoped>
.format-help {
  margin-bottom: 16px;
  font-size: 13px;
  color: var(--text-muted);
}
.format-help summary {
  cursor: pointer;
  font-weight: 600;
  padding: 4px 0;
}
.format-body {
  margin-top: 10px;
  padding: 12px;
  background: #f6fafb;
  border-radius: 8px;
}
.format-body p { margin: 4px 0; line-height: 1.5; }
.format-intro { font-size: 12px; color: var(--text-muted); }
.format-note  { font-size: 12px; color: var(--text-muted); margin-top: 8px !important; line-height: 1.6; }

/* 列説明テーブル */
.col-table {
  margin: 8px 0;
  border: 1px solid var(--border);
  border-radius: 8px;
  overflow: hidden;
  font-size: 12px;
}
.col-row {
  display: grid;
  grid-template-columns: 24px 72px 1fr;
  gap: 0;
  border-bottom: 1px solid var(--border);
  align-items: center;
}
.col-row:last-child { border-bottom: none; }
.col-row > span {
  padding: 5px 8px;
  border-right: 1px solid var(--border);
}
.col-row > span:last-child { border-right: none; }
.col-head { background: #edf5f7; font-weight: 700; color: var(--text); }
.col-row:not(.col-head) > span:first-child { color: var(--text-muted); text-align: center; }
.col-row:not(.col-head) > span:nth-child(2) { font-weight: 700; color: var(--primary); }

/* 記入例テーブル */
.example-table {
  margin: 6px 0;
  border: 1px solid var(--border);
  border-radius: 8px;
  overflow: hidden;
  font-size: 11px;
}
.ex-row {
  display: grid;
  grid-template-columns: 2fr 48px 64px 1fr;
  border-bottom: 1px solid var(--border);
  align-items: center;
}
.ex-row:last-child { border-bottom: none; }
.ex-row > span {
  padding: 5px 7px;
  border-right: 1px solid var(--border);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.ex-row > span:last-child { border-right: none; }
.ex-head { background: #edf5f7; font-weight: 700; color: var(--text); }
.ex-row:not(.ex-head) > span:nth-child(2),
.ex-row:not(.ex-head) > span:nth-child(3) {
  color: var(--success);
  font-weight: 600;
}
.ex-row:not(.ex-head) > span:last-child { color: var(--primary); font-weight: 600; }
</style>
