<script setup lang="ts">
/**
 * 帳票とデータ管理（取り込む・書き出す）。データ管理は1枚のシートに、取り込む種類（品目／過去の納品／過去の棚卸）と
 * 書き出しの入口を並べる（User 2027-01-01。以前は「取り込み」と、帳票の中の「データの書き出し」）。書き出しは ExportSheet.vue。
 * ホームのカードから open('data' | 'reports') で開く。取込の確認画面・列指定・PDF・読み方の保存もここに持つ
 */
import { registerRestorer } from '../composables/nav.js'
import { useLayerWhile } from '../composables/useEscapeKey.js'
import { notify } from '../composables/askConfirm.js'
import LineIcon from './LineIcon.vue'
import { can, denyMessage } from '../composables/useAuth.js'
import { ref, computed, onUnmounted } from 'vue'
import { settingsSection } from '../composables/appMenuState.js'
import { stocktakeLocked, stocktakeLockText } from '../composables/stocktakeLock.js'
import { useDataImport } from '../composables/useDataImport.js'
import DeliveryImportModal from './DeliveryImportModal.vue'
import PastStocktakeImportModal from './PastStocktakeImportModal.vue'
import RowMapperModal from './RowMapperModal.vue'
import ExportSheet from './ExportSheet.vue'
import ReportsPage from './ReportsPage.vue'
import PdfGridSetup from './PdfGridSetup.vue'

function _mayPick(_kind: string) {
  const perm = 'item.admin'   // 取り込み・書き出しは「データの更新」（User決定 2026-10-15）
  if (can(perm)) return true
  notify(denyMessage(perm))
  return false
}


// ── 過去データ取込（納品・棚卸）＋ 書き出し ─────────────────────
const {
  showDeliveryModal, deliveryCsv, deliveryFilename, importCtx, existingMovements,
  openDeliveryFromFile, closeDelivery, onDeliveryImported, downloadDeliveryTemplate,
  showStocktakeModal, stocktakePlan, stocktakeFilename,
  rowMapper, closeRowMapper, applyRowMapping, mapDeliveryColumns,
  pdfSetup, closePdfSetup, applyPdfSetup,
  askRecipe, recipeName, savedRecipe, recipes, confirmSaveRecipe, dismissRecipe,
  openStocktakeFromFile, closeStocktake, setStocktakeResolution,
  confirmStocktakeImport, undoStocktakeImport,
} = useDataImport()

const deliveryFileInput  = ref<HTMLInputElement | null>(null)
const stocktakeFileInput = ref<HTMLInputElement | null>(null)
function pickDelivery()  { deliveryFileInput.value?.click() }
function pickStocktake() { stocktakeFileInput.value?.click() }
// 選んだファイルを取り出して、欄は空に戻す（同じファイルを続けて選べるように）
function _picked(e: Event) { const el = e.target instanceof HTMLInputElement ? e.target : null; const f = el?.files?.[0]; if (el) el.value = ''; return f }
function onDeliveryFile(e: Event)  { openDeliveryFromFile(_picked(e)) }
function onStocktakeFile(e: Event) { openStocktakeFromFile(_picked(e)) }

// ── 各セクションのヘルプ（「?」で開閉） ─────────────────────────
const HELP: Record<string, string> = {
  import: 'CSV・Excel・PDFファイルから品目を一括登録・更新します。品目名が一致するものは上書き、無いものは追加され、ファイルに載っていない品目はそのまま残ります。取り込む前に追加・更新・除外の件数と差分を確認できます。ファイルの内容だけにする「全入れ替え」も確認画面から選べます。',
  delivery: '過去の納品履歴（CSV・Excel）を入庫として一括取り込みます。「種別」列に出庫（出荷・廃棄・ロス・返品）とある行は出庫として記録します。取込前に品目への対応づけ・重複チェックを確認できます。同じファイルを二度入れても二重になりません。取り込んだ日は履歴カレンダーに星が出ます。',
  stocktake: '過去の棚卸結果（日付つきCSV）を実行済みの棚卸として取り込みます。納品と両方を入れると、消費量・適正在庫・発注の理論値が過去に遡って算出されます。',
}
const activeHelp = ref('')
function toggleHelp(k: string) { activeHelp.value = activeHelp.value === k ? '' : k }

// ── 取り込む / 書き出す（押してから種類を選ぶ）──────────────
// 入口を1つずつにしたので、種類の選択はここで受ける。
// 入口に「何を覚えているか」を出す。名前が読めないと、どのファイルを入れる場所なのか
// 分からず、結局はじめての入口へ戻ってしまう
const _recipeNames = (kind: string) => {
  const names = (recipes.value ?? []).filter(r => (r.for ?? 'items') === kind).map(r => r.name)
  if (!names.length) return ''
  return names.length <= 2 ? names.join('・') : `${names.slice(0, 2).join('・')} ほか${names.length - 2}件`
}
const deliveryRecipes  = computed(() => _recipeNames('delivery'))
const stocktakeRecipes = computed(() => _recipeNames('stocktake'))

const picker = ref('')   // '' | 'reports'（帳票）| 'data'（データ管理）| 'export'（データ管理の中の書き出し）
function openPicker(kind: string) {
  if (!_mayPick(kind)) return
  activeHelp.value = ''; picker.value = kind
}
function closePicker()    { picker.value = ''; activeHelp.value = '' }
// 選んだらシートは閉じる。取込はこの後それぞれの確認画面が開く
function runPick(fn: () => void) { closePicker(); fn() }
// 戻るは、この画面を閉じる前にシートを閉じる（独自実装せず既存の段に乗せる）
useLayerWhile(() => picker.value, () => closePicker(), { key: () => `port:${picker.value === 'export' ? 'data' : picker.value}` })
useLayerWhile(() => picker.value === 'export', () => { picker.value = 'data' }, { key: 'port-export' })
onUnmounted(registerRestorer('port', k => { if (k === 'reports' || k === 'data') openPicker(k) }))
onUnmounted(registerRestorer('port-export', () => { if (picker.value === 'data') picker.value = 'export' }))

// 確認画面は計画があるときだけ開く。計画が無いときの空の結果（取り込みの ID が無い）は、取り込めなかったとして返す
async function confirmStocktake(dates?: string[]) {
  const r = await confirmStocktakeImport(dates)
  if (!('importBatchId' in r)) throw new Error('取り込む内容がありません')
  return r
}
defineExpose({ open: openPicker })
</script>

<template>
  <div class="mp-port">
    <ReportsPage v-if="picker === 'reports'" @close="closePicker" />
    <!-- 書き出す（種類・いつ・形式を選ぶ。2026-10-17）。閉じるとデータ管理へ戻る -->
    <ExportSheet v-if="picker === 'export'" @close="picker = 'data'" />
    <div v-if="picker === 'data'" class="mm-pick-back pt-fade" @click.self="closePicker">
      <div class="mm-pick" role="dialog" aria-modal="true" aria-label="データ管理">
        <div class="mm-pick-head">
          <span class="mm-pick-title">データ管理</span>
          <button class="mm-pick-close" aria-label="閉じる" @click="closePicker"><LineIcon name="close" /></button>
        </div>

        <section aria-label="取り込む">
          <h3 class="mm-pick-h">取り込む</h3>
          <div class="mm-row-wrap">
            <button class="mm-row" @click="runPick(() => settingsSection = 'import')">
              <span class="mm-row-ico"><LineIcon name="clipboard" tone /></span>
              <span class="mm-row-body">
                <span class="mm-row-title">品目</span>
                <span class="mm-row-sub">CSV・Excel から（PDF はβ）・既存の品目は消えません</span>
              </span>
              <span class="mm-help-btn" :class="{ on: activeHelp === 'import' }" @click.stop="toggleHelp('import')">?</span>
              <span class="mm-row-arrow"><LineIcon name="arrow" /></span>
            </button>
            <div v-if="activeHelp === 'import'" class="mm-help">{{ HELP.import }}</div>
          </div>
          <div class="mm-row-wrap">
            <button class="mm-row" :class="{ off: stocktakeLocked }" :aria-disabled="stocktakeLocked" @click="stocktakeLocked || runPick(pickDelivery)">
              <span class="mm-row-ico"><LineIcon name="receipt" tone /></span>
              <span class="mm-row-body">
                <span class="mm-row-title">過去の納品</span>
                <span v-if="stocktakeLocked" class="mm-row-sub">{{ stocktakeLockText }}</span>
                <span v-else class="mm-row-sub">
                  CSV・Excel・PDF から（既定は入庫・種別列で出庫も）
                  <template v-if="deliveryRecipes">・覚えている読み方: {{ deliveryRecipes }}</template>
                </span>
              </span>
              <span class="mm-help-btn" :class="{ on: activeHelp === 'delivery' }" @click.stop="toggleHelp('delivery')">?</span>
              <span class="mm-row-arrow"><LineIcon :name="stocktakeLocked ? 'lock' : 'arrow'" /></span>
            </button>
            <div v-if="activeHelp === 'delivery'" class="mm-help">
              {{ HELP.delivery }}
              <button class="mm-tmpl-link" @click="downloadDeliveryTemplate">テンプレCSVをダウンロード</button>
            </div>
          </div>
          <div class="mm-row-wrap">
            <button class="mm-row" @click="runPick(pickStocktake)">
              <span class="mm-row-ico"><LineIcon name="calculator" tone /></span>
              <span class="mm-row-body">
                <span class="mm-row-title">過去の棚卸</span>
                <span class="mm-row-sub">
                  CSV・Excel・PDF から。消費・適正在庫・発注の理論値に必要
                  <template v-if="stocktakeRecipes">・覚えている読み方: {{ stocktakeRecipes }}</template>
                </span>
              </span>
              <span class="mm-help-btn" :class="{ on: activeHelp === 'stocktake' }" @click.stop="toggleHelp('stocktake')">?</span>
              <span class="mm-row-arrow"><LineIcon name="arrow" /></span>
            </button>
            <div v-if="activeHelp === 'stocktake'" class="mm-help">{{ HELP.stocktake }}</div>
          </div>
        </section>

        <section aria-label="書き出す">
          <h3 class="mm-pick-h">書き出す</h3>
          <button class="mm-row" @click="activeHelp = ''; picker = 'export'">
            <span class="mm-row-ico"><LineIcon name="upload" tone /></span>
            <span class="mm-row-body">
              <span class="mm-row-title">Excel・CSV に書き出す</span>
              <span class="mm-row-sub">品目・棚卸・発注・入出庫・業務の記録</span>
            </span>
            <span class="mm-row-arrow"><LineIcon name="arrow" /></span>
          </button>
        </section>

      </div>
    </div>

    <!-- 取込ファイル入力（常設・非表示）-->
    <!-- 拡張子だけだと、iOSやAndroidのpickerがCSV/Excelを候補に出せないことがある。MIMEも併記する -->
    <input ref="deliveryFileInput" type="file" accept=".csv,.pdf,.xlsx,.xls,text/csv,text/comma-separated-values,text/plain,application/pdf,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel" class="mm-hidden-file" @change="onDeliveryFile" />
    <input ref="stocktakeFileInput" type="file" accept=".csv,.pdf,.xlsx,.xls,text/csv,text/comma-separated-values,text/plain,application/pdf,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel" class="mm-hidden-file" @change="onStocktakeFile" />

    <PastStocktakeImportModal
      v-if="showStocktakeModal && stocktakePlan"
      :plan="stocktakePlan"
      :filename="stocktakeFilename"
      :confirm-import="confirmStocktake"
      :undo-import="undoStocktakeImport"
      @resolve="({ date, resolution }) => setStocktakeResolution(date, resolution)"
      @close="closeStocktake"
    />

    <DeliveryImportModal
      v-if="showDeliveryModal"
      :csv-text="deliveryCsv"
      :filename="deliveryFilename"
      :ctx="importCtx"
      :existing-movements="existingMovements()"
      :stocktake-open="stocktakeLocked"
      @imported="onDeliveryImported"
      @map-columns="mapDeliveryColumns"
      @close="closeDelivery"
    />

    <!-- 自動で読み取れなかったファイルの受け皿（納品・棚卸で共通）-->
    <!-- 紙の納品書・棚卸表。表に均してから、CSV・Excel とまったく同じ経路へ合流する -->
    <PdfGridSetup
      v-if="pdfSetup"
      :file="pdfSetup.file"
      :pages="pdfSetup.pages"
      :initial="pdfSetup.initial"
      @ready="applyPdfSetup"
      @close="closePdfSetup"
    />

    <!-- 取り込めたあとで、この読み方に名前を付けて覚える。訊くのは**取り込んだ後**
         （合っていたと分かる前に名前を付けさせても、何に名前を付けているのか分からない） -->
    <div v-if="askRecipe" class="mm-rec-back pt-fade" @click.self="dismissRecipe">
      <div class="mm-rec pt-dialog" role="dialog" aria-modal="true" aria-label="読み方を保存">
        <div class="mm-rec-t">この読み方を覚えますか？</div>
        <p class="mm-rec-n">
          同じ形のファイルなら、次からは問いが出ません。
          <span v-if="askRecipe.filename" class="mm-rec-f">{{ askRecipe.filename }}</span>
        </p>
        <input v-model="recipeName" class="mm-rec-in" type="text" placeholder="読み方の名前" maxlength="40" />
        <div class="mm-rec-btns">
          <button class="btn btn-secondary" @click="dismissRecipe">覚えない</button>
          <button class="btn btn-primary" @click="confirmSaveRecipe">覚える</button>
        </div>
      </div>
    </div>
    <div v-else-if="savedRecipe" class="mm-rec-done"><LineIcon name="check" /> 読み方「{{ savedRecipe }}」を覚えました</div>

    <RowMapperModal
      v-if="rowMapper"
      :kind="rowMapper.kind"
      :csv-text="rowMapper.csvText"
      :filename="rowMapper.filename"
      :title="rowMapper.title"
      :message="rowMapper.message"
      :fields="rowMapper.fields"
      @apply="applyRowMapping"
      @close="closeRowMapper"
    />
  </div>
</template>

<style scoped>
.mp { min-height: 100vh; background: #f6fafb; }
.mp.embedded { min-height: 0; padding-bottom: 12px; }

.mm-row {
  width: 100%; display: flex; align-items: center; gap: 12px;
  background: #fff; border: 1px solid #d6e6ea; border-radius: 12px;
  padding: 14px; margin-bottom: 12px; cursor: pointer; text-align: left;
}
.mm-row.off { background: #f6f7f7; cursor: not-allowed; }
.mm-row.off .mm-row-ico, .mm-row.off .mm-row-title { opacity: 0.5; }
.mm-row:not(.off):active { background: #edf5f7; }
.mm-row-ico { font-size: 20px; }
.mm-row-body { flex: 1; min-width: 0; }
.mm-row-title { display: block; font-size: 15px; font-weight: 700; color: #1f3d45; }
.mm-row-sub { display: block; font-size: 12px; color: #587076; margin-top: 2px; }
.mm-row-arrow { color: #bfd6dc; font-size: 18px; }

.mm-row-wrap { margin-bottom: 12px; }
.mm-row-wrap .mm-row { margin-bottom: 0; }

/* 同じ用途の行は1枚のカードにまとめ、区切り線だけで分ける */

.mm-tmpl-link {
  display: block; margin-top: 8px; border: none; background: none;
  color: var(--primary, #2f3130); font-size: 12px; font-weight: 700;
  text-decoration: underline; cursor: pointer; padding: 0;
}

.mm-rec-back { position: fixed; inset: 0; z-index: 70; background: rgba(15, 23, 42, 0.5);
  display: flex; align-items: center; justify-content: center; padding: 18px; }
.mm-rec { background: var(--surface); border-radius: 14px; padding: 16px; width: 100%; max-width: 380px; }
.mm-rec-t { font-size: 15px; font-weight: 800; color: var(--text); margin-bottom: 6px; }
.mm-rec-n { font-size: 11.5px; line-height: 1.6; color: var(--text-muted); margin: 0 0 10px; }
.mm-rec-f { display: block; font-weight: 700; color: var(--text); }
.mm-rec-in { width: 100%; border: 1.5px solid var(--border); border-radius: 10px;
  padding: 10px 12px; font-size: 14px; margin-bottom: 12px; }
.mm-rec-btns { display: flex; gap: 10px; }
.mm-rec-btns .btn { flex: 1; }
.mm-rec-done { position: fixed; left: 50%; bottom: 18px; transform: translateX(-50%); z-index: 70;
  background: var(--accent); color: var(--on-accent); border-radius: 20px; padding: 8px 16px;
  font-size: 12px; font-weight: 800; }

.mm-hidden-file { display: none; }

.mm-help-btn {
  flex-shrink: 0;
  width: 22px; height: 22px;
  display: inline-flex; align-items: center; justify-content: center;
  margin-left: auto;
  border: 1px solid #bfd6dc; border-radius: 50%;
  background: #fff; color: #587076;
  font-size: 12px; font-weight: 800; line-height: 1;
  cursor: pointer;
}
.mm-help-btn.on { background: var(--accent); color: var(--on-accent); border-color: var(--accent); }
.mm-help-btn.danger.on { background: #dc2626; border-color: #dc2626; }

.mm-help {
  font-size: 12px; line-height: 1.7; color: #3d5a62;
  background: #f6fafb; border: 1px solid #d6e6ea;
  border-left: 3px solid var(--primary, #2f3130);
  border-radius: 8px; padding: 9px 12px; margin: 8px 0 2px;
}

/* データ管理のシート */
.mm-pick-back { position: fixed; inset: 0; z-index: 40; background: rgba(15, 23, 42, 0.45); display: flex; align-items: flex-end; justify-content: center; }
.mm-pick { width: 100%; max-width: 560px; max-height: 84vh; overflow-y: auto; background: #fff; border-radius: 18px 18px 0 0; padding: 4px 12px 22px; box-shadow: 0 -8px 30px rgba(0,0,0,0.25); animation: mm-pick-up 0.22s cubic-bezier(0.22,0.8,0.28,1); }
@keyframes mm-pick-up { from { transform: translateY(100%); } to { transform: translateY(0); } }
.mm-pick-head { display: flex; align-items: center; gap: 10px; padding: 12px 4px 10px; }
.mm-pick-h { margin: 6px 4px 8px; font-size: 13px; font-weight: 800; color: #3f5a62; }
.mm-pick-title { font-size: 15px; font-weight: 800; color: #12303a; }
.mm-pick-close { margin-left: auto; border: none; background: none; font-size: 18px; color: #587076; cursor: pointer; padding: 2px 6px; }
@media (prefers-reduced-motion: reduce) { .mm-pick { animation: none; } }
</style>
