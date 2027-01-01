<script setup lang="ts">
import LineIcon from './LineIcon.vue'
import { ref, computed, onMounted } from 'vue'
import { useConfig } from '../composables/useConfig.js'
import { useEscapeKey } from '../composables/useEscapeKey.js'
import PdfImporterModal from './PdfImporterModal.vue'
import PdfGridSetup from './PdfGridSetup.vue'
import ImportMapper from './ImportMapper.vue'
import ItemImportPreviewModal from './ItemImportPreviewModal.vue'
import SettingsGeneral from './SettingsGeneral.vue'
import ImportFormatHelp from './ImportFormatHelp.vue'
import { useSettingsImport } from '../composables/useSettingsImport'
import { pendingImportFile } from '../composables/appMenuState.js'
import { stocktakeLocked } from '../composables/stocktakeLock.js'
import { sessionMode } from '../composables/sessionScreenState.js'
import { showsSection, settingsTitle } from '../utils/settingsSections'

const props = withDefaults(defineProps<{
  isGuest?: boolean
  // 'all'|'import'|'axis'|'general'（以前のまとめ）| 設定タブの1項目ずつ: 'device'|'push'|'weather'|'hints'|'cache'|'info'|'analytics'|'legal'|'account'
  section?: string
  canRestore?: boolean // 進行中セッション中のみ「結果CSVから復元」を出す
}>(), { isGuest: false, section: 'all', canRestore: false })
const emit = defineEmits<{
  close: []
  openUpgrade: [msg: string]
  restoreInventory: [rows: unknown]
}>()
useEscapeKey(() => emit('close'))

const _show = (s: string) => showsSection(props.section, s)
// 棚卸の画面を開いているとき（ホームを通らずに再読み込みで戻ったときも）は、一覧を読む前でも棚卸の最中
const stocktakeNow = computed(() => stocktakeLocked.value || (props.canRestore && sessionMode.value === 'stock'))
const sheetTitle = computed(() => settingsTitle(props.section))

const { config, itemCount } = useConfig()

const {
  status, importUndoAvailable, onUndoImport, onRestoreFile, handleFile,
  showImporter, importerFile, onImporterClose, onImporterImported, onImporterMapColumns,
  showMapper, mapperCsvText, mapperFilename, mapperPdfFile, mapperPdf, mapperPdfPages,
  mapperExpectRecipe, showGridBack, backToGrid, onGridBackReady, onMapperImported,
  previewSource, onPreviewImported, onPreviewMapColumns,
  askRecipe, recipeName, savedRecipe, recipes, recipeNames, confirmSaveRecipe, removeRecipe,
} = useSettingsImport({
  onUpgrade: (msg: string) => emit('openUpgrade', msg),
  onRestore: (rows: unknown) => emit('restoreInventory', rows),
  onClose: () => emit('close'),
})

const restoreInput   = ref<HTMLInputElement | null>(null)
const dragging       = ref(false)
const recipeDragging = ref(false)
const fileInput      = ref<HTMLInputElement | null>(null)
const recipeInput    = ref<HTMLInputElement | null>(null)

// 選んだ・落としたファイル（1つめ）。input でない・ファイルが無ければ undefined
const chosenFile  = (e: Event) => (e.target instanceof HTMLInputElement ? e.target.files?.[0] : undefined)
const droppedFile = (e: DragEvent) => e.dataTransfer?.files[0]

function onFileChange(e: Event) { handleFile(chosenFile(e)) }
function onRestoreChange(e: Event) {
  const f = chosenFile(e)
  if (f) onRestoreFile(f)
}
// 品目が0件の画面で先に選んだファイル（その場でファイル選択を開く・2026-10-14）。開いたらそのまま読み込む
onMounted(() => {
  const f = pendingImportFile.value
  if (f && props.section === 'import') { pendingImportFile.value = null; handleFile(f) }
})
function onDrop(e: DragEvent) { dragging.value = false; handleFile(droppedFile(e)) }
// 保存した読み方の入口。通る道は同じで、当たらなかったときに理由を出せるようにするだけ。
function onRecipeFileChange(e: Event) { handleFile(chosenFile(e), { fromRecipe: true }) }
function onRecipeDrop(e: DragEvent)    { recipeDragging.value = false; handleFile(droppedFile(e), { fromRecipe: true }) }
</script>

<template>
  <div class="modal-overlay" @click.self="$emit('close')">
    <div class="modal-sheet">
      <div class="sheet-handle"></div>
      <div class="sheet-title">{{ sheetTitle }}</div>

      <!-- 現在の状態 -->
      <div v-if="_show('import')" class="status-bar" :class="config.isCustom ? 'custom' : 'default'">
        <span class="status-icon"><LineIcon :name="config.isCustom ? 'note' : 'clipboard'" tone /></span>
        <span>
          {{ config.isCustom ? '登録している品目' : 'サンプルの品目' }}
          {{ itemCount }}件
        </span>
      </div>

      <template v-if="_show('import')">
      <!-- ゲストは品目変更不可 -->
      <div v-if="props.isGuest" class="guest-notice">
        参加中はまとめ役が品目を管理します。<br>品目の変更はまとめ役の端末から行ってください。
      </div>

      <!-- 入口は2つ。「はじめての形」と「覚えている形」で道を分ける ※ゲストには非表示。
           どちらも通る先は同じ列指定フローで、違うのは問いが出るかどうかだけ。 -->
      <template v-else>
        <div
          class="drop-zone"
          :class="{ over: dragging }"
          @dragover.prevent="dragging = true"
          @dragleave="dragging = false"
          @drop.prevent="onDrop"
          @click="fileInput?.click()"
        >
          <div class="drop-icon"><LineIcon name="folder" tone /></div>
          <div class="drop-label">はじめて取り込む形</div>
          <div class="drop-hint">ドラッグ or タップして選ぶ ・ CSV / Excel ・ PDF はβ</div>
          <div class="drop-sub">どの列が何かを1つずつ決めます。決めた読み方は、取り込んだ後に保存できます</div>
          <!-- 拡張子だけを並べると、iOSやAndroidのpickerが対応する種類を見つけられず
               「PDFしか選べない」状態になる。MIMEも併記して選択肢を出す。実際に受け
               付ける種類は handleFile() がファイル名の拡張子で判定する。 -->
          <input
            ref="fileInput" type="file" class="hidden-input import-file"
            accept=".csv,.txt,.pdf,.xlsx,.xls,text/csv,text/comma-separated-values,text/plain,application/pdf,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
            @change="onFileChange"
          />
        </div>

        <!-- 2回目以降の入口。覚えている名前を出しておかないと、どのファイルを
             入れる場所なのか分からず、結局はじめての入口へ戻ってしまう。 -->
        <div
          v-if="recipes.length"
          class="drop-zone recipe-zone"
          :class="{ over: recipeDragging }"
          @dragover.prevent="recipeDragging = true"
          @dragleave="recipeDragging = false"
          @drop.prevent="onRecipeDrop"
          @click="recipeInput?.click()"
        >
          <div class="drop-icon"><LineIcon name="book" tone /></div>
          <div class="drop-label">保存した読み方で取り込む</div>
          <div class="drop-hint">{{ recipeNames }}</div>
          <div class="drop-sub">前と同じ形のファイルなら、問いは1つも出ません</div>
          <input
            ref="recipeInput" type="file" class="hidden-input recipe-file"
            accept=".csv,.txt,.xlsx,.xls,text/csv,text/comma-separated-values,text/plain,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
            @change="onRecipeFileChange"
          />
        </div>

        <!-- ステータスメッセージ -->
        <div v-if="status" class="msg" :class="status.type">
          <LineIcon :name="status.type === 'success' ? 'check' : status.type === 'warning' ? 'alert' : 'stop'" /> {{ status.msg }}
          <button v-if="importUndoAvailable" class="undo-btn" @click="onUndoImport">取込前に戻す</button>
        </div>

        <!-- 取り込んだ後にだけ訊く。合っていたと分かる前に名前を付けさせない -->
        <div v-if="askRecipe" class="recipe-ask">
          <div class="recipe-ask-t">この読み方に名前を付けて保存しますか？</div>
          <p class="recipe-ask-b">
            次に同じ形のファイルを開いたとき、<b>問いを1つも出さずに</b>ここまで来ます。
            覚えるのは読み方（表の始まり・どの列が何か）だけで、品目の中身は覚えません。
          </p>
          <input v-model="recipeName" class="recipe-name" type="text" maxlength="24"
                 placeholder="例：東西酒販の請求書" />
          <div class="recipe-acts">
            <button class="recipe-skip" @click="askRecipe = null">あとで</button>
            <button class="recipe-save" @click="confirmSaveRecipe">保存する</button>
          </div>
        </div>
        <div v-if="savedRecipe" class="msg success">
          <LineIcon name="check" /> レシピ「{{ savedRecipe }}」として保存しました
        </div>
      </template>

      <!-- 保存したレシピ。取込の入口は上の📗なので、ここは持ち物の管理だけ -->
      <details v-if="!props.isGuest && recipes.length" class="recipe-list">
        <summary><LineIcon name="book" tone /> 保存した読み方の管理（{{ recipes.length }}）</summary>
        <p class="recipe-list-b">上の<LineIcon name="book" tone />から取り込むと、同じ形のファイルには自動で当たります。</p>
        <div v-for="r in recipes" :key="r.id" class="recipe-row">
          <div class="recipe-row-b">
            <div class="recipe-row-t">{{ r.name }}</div>
            <div class="recipe-row-s">
              {{ r.kind === 'pdf' ? 'PDF' : `${r.fp?.cols ?? '?'}列` }} ・ {{ (r.columns ?? []).length }}項目
            </div>
          </div>
          <button class="recipe-del" @click="removeRecipe(r.id)">削除</button>
        </div>
      </details>

      <!-- 棚卸結果CSVから入力を復元（進行中セッション中のみ・ゲスト非表示）-->
      <div v-if="!props.isGuest && canRestore" class="mapper-row">
        <button class="mapper-trigger" @click="restoreInput?.click()">
          <LineIcon name="wrench" tone /> 棚卸結果CSV/Excelから入力を復元
        </button>
        <input ref="restoreInput" type="file" accept=".csv,.txt,.xlsx,.xls,text/csv,text/comma-separated-values,application/vnd.ms-excel,text/plain,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" class="hidden-input restore-file" @change="onRestoreChange" />
        <p class="mapper-hint">ダウンロードした棚卸結果CSVを読み込み、同名の品目に数量を復元します（棚卸中に実行してください）。</p>
      </div>

      <ImportFormatHelp />
      </template>

      <SettingsGeneral :section="props.section" :is-guest="props.isGuest" @close="$emit('close')" />

      <button class="btn btn-primary close-btn" @click="$emit('close')">閉じる</button>
    </div>
  </div>

  <!-- 棚卸記入表 変換モーダル（PDF/Excel時に自動表示） -->
  <PdfImporterModal
    v-if="showImporter"
    :initial-file="importerFile ?? undefined"
    @close="onImporterClose"
    @imported="onImporterImported"
    @map-columns="onImporterMapColumns"
  />

  <!-- 列指定（問いを1つずつ → 元データの上に色で対応を書く）-->
  <ImportMapper
    v-if="showMapper"
    :csv-text="mapperCsvText"
    :filename="mapperFilename"
    :pdf-file="mapperPdfFile ?? undefined"
    :axis-names="config.axisNames"
    :expect-recipe="mapperExpectRecipe"
    :can-back="!!mapperPdfFile && mapperPdfPages.length > 0"
    @imported="onMapperImported"
    @back="backToGrid"
    @close="showMapper = false"
  />

  <!-- 列指定から戻ってきた「PDFを表にする画面」。作り方はそのまま引き継ぐ -->
  <PdfGridSetup
    v-if="showGridBack"
    :file="mapperPdfFile ?? undefined"
    :pages="mapperPdfPages"
    :initial="mapperPdf?.grid ?? undefined"
    @ready="onGridBackReady"
    @close="showGridBack = false; showMapper = true"
  />

  <!-- 取込内容の確認（CSV / 列指定 / PDF・Excel 共通）-->
  <ItemImportPreviewModal
    v-if="previewSource"
    :origin="previewSource.origin"
    :csv-text="previewSource.csvText"
    :mapping="previewSource.mapping"
    :has-header="previewSource.hasHeader !== false"
    :header-row="previewSource.headerRow"
    :header-named="previewSource.headerNamed"
    :recipe-shape="previewSource.recipeShape"
    :matched-recipe="previewSource.matchedRecipe"
    :filename="previewSource.filename"
    :stocktake-open="stocktakeNow"
    @imported="onPreviewImported"
    @map-columns="onPreviewMapColumns"
    @close="previewSource = null"
  />
</template>

<style scoped>
/* レシピ（保存した読み方）*/
.recipe-ask { border: 1px solid var(--primary-border); background: var(--primary-weak);
  border-radius: 11px; padding: 11px 12px; margin-top: 10px; }
.recipe-ask-t { font-size: 13px; font-weight: 800; color: var(--primary); margin-bottom: 4px; }
.recipe-ask-b { font-size: 11.5px; line-height: 1.6; color: var(--text-muted); margin: 0 0 9px; }
.recipe-name { width: 100%; box-sizing: border-box; border: 1.5px solid var(--border);
  border-radius: 9px; padding: 10px 11px; font-size: 14px; font-weight: 700;
  color: var(--text); background: var(--surface); }
.recipe-name:focus { outline: none; border-color: var(--primary); }
.recipe-acts { display: flex; gap: 8px; margin-top: 9px; }
.recipe-acts button { flex: 1; border-radius: 9px; padding: 9px; font-size: 12.5px; font-weight: 800; cursor: pointer; }
.recipe-skip { border: 1.5px solid var(--border); background: var(--surface); color: var(--text-muted); }
.recipe-save { border: none; background: var(--accent); color: var(--on-accent); }

.recipe-list { border: 1px solid var(--border); border-radius: 10px; padding: 9px 11px; margin-top: 10px; }
.recipe-list summary { font-size: 12.5px; font-weight: 700; color: var(--text); cursor: pointer; }
.recipe-list-b { font-size: 11px; color: var(--text-muted); margin: 7px 0 8px; }
.recipe-row { display: flex; align-items: center; gap: 9px; border-top: 1px solid var(--border); padding: 8px 0; }
.recipe-row-b { flex: 1; min-width: 0; }
.recipe-row-t { font-size: 12.5px; font-weight: 800; color: var(--text);
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.recipe-row-s { font-size: 10.5px; color: var(--text-muted); margin-top: 1px; }
.recipe-del { border: 1px solid var(--border); background: var(--surface); color: var(--danger);
  font-size: 11px; font-weight: 800; border-radius: 7px; padding: 5px 9px; cursor: pointer; }

.modal-sheet {
  max-height: 88vh;
  overflow-y: auto;
}

.status-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 14px;
  border-radius: 10px;
  font-size: 14px;
  font-weight: 600;
  margin-bottom: 16px;
}
.status-bar.default { background: #edf5f7; color: var(--text-muted); }
.status-bar.custom  { background: var(--primary-weak); color: var(--primary); }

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
.drop-zone:hover { border-color: var(--primary); background: var(--primary-weak); }

.drop-zone.recipe-zone { border-style: solid; border-color: var(--primary-border); background: var(--primary-weak); }
.drop-zone.recipe-zone:hover { border-color: var(--primary); }
.drop-icon  { font-size: 36px; margin-bottom: 8px; }
.drop-sub   { font-size: 11px; line-height: 1.6; color: var(--text-muted); margin-top: 6px; }
.drop-label { font-size: 15px; font-weight: 600; color: var(--text); }
.drop-hint  { font-size: 12px; color: var(--text-muted); margin-top: 4px; }
.hidden-input { display: none; }

.msg {
  padding: 10px 14px;
  border-radius: 10px;
  font-size: 14px;
  font-weight: 600;
  margin-bottom: 14px;
}
.msg.success { background: #f0fdf4; color: var(--success); }
.msg.error   { background: #fef2f2; color: var(--danger); }
.msg.warning { background: #fffbeb; color: #b45309; }

.undo-btn {
  display: block; margin-top: 8px;
  border: 1px solid currentColor; border-radius: 8px;
  background: #fff; color: inherit; font-size: 12px; font-weight: 800; padding: 6px 12px; cursor: pointer;
  flex-shrink: 0; min-height: 40px; -webkit-tap-highlight-color: transparent; /* 消した style.css の .undo-btn から受けていた分 */
}

.actions {
  display: flex;
  gap: 10px;
  margin-bottom: 12px;
}

.close-btn  { width: 100%; margin-top: 4px; }

.mapper-row {
  margin-bottom: 10px;
}

.mapper-trigger {
  width: 100%;
  padding: 10px 14px;
  background: #f6fafb;
  border: 1.5px dashed var(--border);
  border-radius: 10px;
  font-size: 13px;
  font-weight: 600;
  color: var(--text-muted);
  cursor: pointer;
  text-align: left;
  -webkit-tap-highlight-color: transparent;
  transition: background 0.15s, border-color 0.15s;
}
.mapper-trigger:hover { background: var(--primary-weak); border-color: var(--primary); color: var(--primary); }

.mapper-hint {
  margin: 6px 2px 0;
  font-size: 11px;
  line-height: 1.5;
  color: var(--text-muted);
}

.guest-notice {
  padding: 14px 16px;
  background: #f3f4f3;
  border: 1.5px solid #e5e6e5;
  border-radius: 10px;
  font-size: 13px;
  font-weight: 600;
  color: #3d3e3d;
  line-height: 1.6;
  margin-bottom: 16px;
  text-align: center;
}

</style>
