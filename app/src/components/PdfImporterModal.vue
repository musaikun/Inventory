<script setup lang="ts">
import LineIcon from './LineIcon.vue'
import { ref } from 'vue'
import { useEscapeKey } from '../composables/useEscapeKey.js'
import { usePdfImporterModal, type ImportedPayload, type MapColumnsPayload } from '../composables/usePdfImporterModal.js'
import LoadingSpinner from './LoadingSpinner.vue'
import PdfGridSetup from './PdfGridSetup.vue'

const props = withDefaults(defineProps<{
  initialFile?: File | null   // 起動時に自動で処理するファイル
}>(), { initialFile: null })

const emit = defineEmits<{
  close: []
  imported: [payload: ImportedPayload]
  mapColumns: [payload: MapColumnsPayload]
}>()
useEscapeKey(() => emit('close'))

const fileInput = ref<HTMLInputElement | null>(null)

// 読み方の順番・状態・操作は composables/usePdfImporterModal.ts（ここは見せ方だけ）
const {
  dragging, status, loading, pdfProgress, preview, groupMap, debugLines, showDetail,
  pdfPages, pdfFile, excelFile, gridOpen, gridInitial,
  useColumnMapper, onGridReady, cancelPdf, openGrid, onDrop, onFileChange, onImport,
} = usePdfImporterModal(props, {
  close: () => emit('close'),
  imported: (p) => emit('imported', p),
  mapColumns: (p) => emit('mapColumns', p),
})
</script>

<template>
  <div class="modal-overlay" @click.self="$emit('close')">
    <div class="modal-sheet importer-sheet">
      <div class="sheet-handle"></div>
      <div class="sheet-title">棚卸記入表 → 品目に変換<span class="beta-tag">β</span></div>
      <p class="beta-note">
        PDF・Excel の自動読み取りはβ機能です。レイアウトによっては列がずれることがあります。
        次の画面で追加・更新の内容を確認してから取り込んでください。
      </p>

      <!-- ドロップゾーン -->
      <div
        class="drop-zone"
        :class="{ over: dragging, loading }"
        @dragover.prevent="dragging = true"
        @dragleave="dragging = false"
        @drop.prevent="onDrop"
        @click="!loading && fileInput?.click()"
      >
        <template v-if="loading">
          <div class="drop-icon"><LineIcon name="hourglass" /></div>
          <template v-if="pdfProgress">
            <div class="drop-label">解析中... {{ pdfProgress.current }} / {{ pdfProgress.total }} ページ</div>
            <div class="pdf-progress-bar">
              <div class="pdf-progress-fill" :style="{ width: (pdfProgress.current / pdfProgress.total * 100) + '%' }"></div>
            </div>
            <button class="pdf-cancel-btn" @click.stop="cancelPdf">キャンセル</button>
          </template>
          <LoadingSpinner v-else />
        </template>
        <template v-else>
          <div class="drop-icon"><LineIcon name="file" tone /></div>
          <div class="drop-label">PDFまたはExcelをドラッグ or タップして選択</div>
          <div class="drop-hint">.pdf / .xlsx（30ページ一括対応）</div>
        </template>
        <!-- 拡張子だけだと、iOSやAndroidのpickerがExcelを候補に出せずPDFだけになる。
             MIMEも併記する。受け付ける種類は handleFile() が拡張子で判定する。 -->
        <input
          ref="fileInput" type="file" class="hidden-input"
          accept=".pdf,.xlsx,.xls,application/pdf,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
          @change="onFileChange"
        />
      </div>

      <!-- ステータス -->
      <div v-if="status" class="msg" :class="status.type">
        <LineIcon :name="status.type === 'success' ? 'check' : 'alert'" /> {{ status.msg }}
      </div>

      <!-- 手動マッピング（PDFのrawトークンがあるとき）。CSV・Excel と同じ画面へ入る -->
      <button v-if="pdfPages.length" class="manual-map-btn" @click="openGrid">
        <LineIcon name="folders" tone /> 列を指定して取り込む
      </button>

      <!-- 手動マッピング（Excel。自動解析に当たらないフォーマットの受け皿）-->
      <button v-if="excelFile" class="manual-map-btn" @click="useColumnMapper">
        <LineIcon name="folders" tone /> 列を指定して取り込む
      </button>

      <!-- プレビュー -->
      <div v-if="preview.length > 0" class="preview-section">
        <div class="preview-title-row">
          <span class="preview-title">品目一覧</span>
          <button class="toggle-btn" @click="showDetail = !showDetail">
            {{ showDetail ? '分類ごとの集計' : '詳細一覧' }}
          </button>
        </div>

        <!-- カテゴリ集計ビュー -->
        <ul v-if="!showDetail" class="preview-list">
          <li v-for="(count, cat) in groupMap" :key="cat">
            <span class="cat-name">{{ cat }}</span>
            <span class="cat-count">{{ count }}件</span>
          </li>
        </ul>

        <!-- 詳細一覧ビュー -->
        <div v-else class="detail-table-wrap">
          <table class="detail-table">
            <thead>
              <tr>
                <th>商品名</th>
                <th>単位</th>
                <th>商品コード</th>
                <th>入数</th>
                <th>前月実績</th>
                <th>分類</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(item, idx) in preview" :key="idx">
                <td class="col-name">{{ item.name }}</td>
                <td class="col-unit">{{ item.unit }}</td>
                <td class="col-code">{{ item.code }}</td>
                <td class="col-num">{{ item.packQty }}</td>
                <td class="col-num">{{ item.prevMonth }}</td>
                <td class="col-cat">{{ item.category }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <!-- デバッグ: 解析失敗時に1ページ目のraw行を表示 -->
      <details v-if="debugLines.length > 0" class="debug-section">
        <summary>解析結果（1ページ目）</summary>
        <pre class="debug-pre">{{ debugLines.join('\n') }}</pre>
      </details>

      <!-- アクション -->
      <div class="actions">
        <button class="btn btn-secondary" @click="$emit('close')">キャンセル</button>
        <button
          class="btn btn-primary"
          :disabled="preview.length === 0"
          @click="onImport"
        >
          取込内容を確認する
        </button>
      </div>
    </div>

    <PdfGridSetup
      v-if="gridOpen && pdfFile"
      :file="pdfFile"
      :pages="pdfPages"
      :initial="gridInitial"
      @close="gridOpen = false"
      @ready="onGridReady"
    />
  </div>
</template>

<style scoped>
.importer-sheet {
  max-height: 88vh;
  overflow-y: auto;
}

.beta-tag {
  margin-left: 8px; vertical-align: middle;
  border: 1px solid #fde68a; background: #fffbeb; color: #b45309;
  border-radius: 6px; padding: 2px 7px; font-size: 11px; font-weight: 800;
}
.beta-note {
  font-size: 12px; line-height: 1.6; color: #78350f;
  background: #fffbeb; border: 1px solid #fde68a; border-radius: 10px;
  padding: 9px 12px; margin: 0 0 14px;
}

.drop-zone {
  border: 2px dashed var(--border);
  border-radius: 14px;
  padding: 28px 20px;
  text-align: center;
  cursor: pointer;
  transition: border-color 0.2s, background 0.2s;
  margin-bottom: 14px;
}
.drop-zone.over,
.drop-zone:hover  { border-color: var(--primary); background: var(--primary-weak); }
.drop-zone.loading { cursor: default; opacity: 0.7; }

.drop-icon  { font-size: 36px; margin-bottom: 8px; }
.drop-label { font-size: 15px; font-weight: 600; color: var(--text); }
.drop-hint  { font-size: 12px; color: var(--text-muted); margin-top: 4px; }
.hidden-input { display: none; }

.pdf-progress-bar {
  width: 100%;
  height: 6px;
  background: var(--border);
  border-radius: 3px;
  margin-top: 10px;
  overflow: hidden;
}
.pdf-progress-fill {
  height: 100%;
  background: var(--accent-ink);
  border-radius: 3px;
  transition: width 0.3s ease;
}
.pdf-cancel-btn {
  margin-top: 10px;
  padding: 6px 16px;
  font-size: 13px;
  font-weight: 700;
  border: 1.5px solid var(--danger);
  border-radius: 8px;
  background: white;
  color: var(--danger);
  cursor: pointer;
}
.pdf-cancel-btn:active { background: #fef2f2; }

.msg {
  padding: 10px 14px;
  border-radius: 10px;
  font-size: 14px;
  font-weight: 600;
  margin-bottom: 14px;
}
.msg.success { background: #f0fdf4; color: var(--success); }
.msg.error   { background: #fef2f2; color: var(--danger); }

.manual-map-btn {
  width: 100%;
  padding: 11px;
  margin-bottom: 14px;
  font-size: 14px;
  font-weight: 700;
  border: 1.5px solid var(--primary);
  border-radius: 10px;
  background: var(--primary-weak);
  color: var(--primary);
  cursor: pointer;
}
.manual-map-btn:active { opacity: 0.8; }

.preview-section {
  margin-bottom: 16px;
}
.preview-title-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8px;
}
.preview-title {
  font-size: 12px;
  font-weight: 700;
  color: var(--text-muted);
  text-transform: uppercase;
  letter-spacing: 0.06em;
}
.toggle-btn {
  font-size: 11px;
  padding: 3px 10px;
  border-radius: 20px;
  border: 1px solid var(--primary);
  background: transparent;
  color: var(--primary);
  cursor: pointer;
  font-weight: 600;
}
.toggle-btn:hover { background: var(--primary-weak); }

.preview-list {
  list-style: none;
  border: 1px solid var(--border);
  border-radius: 10px;
  max-height: 260px;
  overflow-y: auto;
  background: var(--surface);
}
.preview-list li {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 9px 14px;
  font-size: 13px;
  border-bottom: 1px solid var(--border);
}
.preview-list li:last-child { border-bottom: none; }
.cat-name  { color: var(--text); font-weight: 500; }
.cat-count { color: var(--text-muted); font-size: 12px; }

.detail-table-wrap {
  border: 1px solid var(--border);
  border-radius: 10px;
  max-height: 300px;
  overflow: auto;
  background: var(--surface);
}
.detail-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 12px;
  white-space: nowrap;
}
.detail-table thead {
  position: sticky;
  top: 0;
  background: #edf5f7;
  z-index: 1;
}
.detail-table th {
  padding: 7px 10px;
  text-align: left;
  font-size: 11px;
  font-weight: 700;
  color: var(--text-muted);
  border-bottom: 1px solid var(--border);
}
.detail-table td {
  padding: 6px 10px;
  border-bottom: 1px solid var(--border);
  color: var(--text);
}
.detail-table tr:last-child td { border-bottom: none; }
.col-name { min-width: 120px; white-space: normal; word-break: break-all; font-weight: 500; }
.col-unit { color: var(--text-muted); }
.col-code { color: var(--text-muted); font-size: 11px; }
.col-num  { text-align: right; color: var(--text-muted); }
.col-cat  { color: var(--primary); font-size: 11px; }

.actions {
  display: flex;
  gap: 10px;
}
.btn:disabled { opacity: 0.4; cursor: not-allowed; }

.debug-section {
  margin-bottom: 14px;
  font-size: 12px;
  color: var(--text-muted);
}
.debug-section summary { cursor: pointer; font-weight: 600; padding: 4px 0; }
.debug-pre {
  margin-top: 8px;
  background: #12303a;
  color: #d6e6ea;
  padding: 10px;
  border-radius: 8px;
  font-size: 11px;
  overflow-x: auto;
  white-space: pre-wrap;
  word-break: break-all;
  max-height: 200px;
  overflow-y: auto;
}
</style>
