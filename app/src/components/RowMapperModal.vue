<script setup lang="ts">
/**
 * 過去データ取込（納品・棚卸）の列指定画面。
 *
 * 品目マスタの列指定（`ImportMapper`）と同じ規約に従う:
 *   ・字句解析は `utils/csvParse.js` の共通トークナイザ
 *   ・**1行目が見出しかデータかはユーザーに明示的に選ばせる**（推測を既定値にしない）
 *   ・列名からの自動検出は「見出しがある」と選んだときだけ
 *
 * 違いは出力で、こちらは選んだ列を**正規のヘッダ名を持つ中間CSV**へ組み直して返す。
 * 検証・日付正規化・重複判定・確認画面は既存の取込経路をそのまま通す。
 */
import LineIcon from './LineIcon.vue'
import { ref, reactive, computed, watch } from 'vue'
import { tokenizeCSV } from '../utils/csvParse.js'
import { buildMappedCSV, detectColumn } from '../utils/rowMapping.js'
import { fingerprintTable, matchRecipe, applyRecipeColumns } from '../composables/importRecipes.js'
import type { ImportRecipe, NewRecipe } from '../composables/importRecipes.js'
import { useEscapeKey } from '../composables/useEscapeKey.js'

/** 取込の項目（rowMapping の STOCKTAKE_FIELDS・DELIVERY_FIELDS の1つ） */
interface MappingField { key: string, header: string, label: string, required?: boolean, hints?: readonly string[] }

/** 列指定の結果。読み方（recipeShape）は取り込めたあと名前を付けて保存できる */
export interface RowMappingResult {
  csvText: string
  filename: string
  recipeShape: Omit<NewRecipe, 'name'> & { askDate: boolean }
}

const props = withDefaults(defineProps<{
  csvText: string
  filename?: string
  title?: string
  // なぜこの画面に来たのか（自動で読めなかった理由）
  message?: string
  fields: readonly MappingField[]
  // どの取込の列指定か（'delivery' | 'stocktake'）。レシピを取り違えないために要る
  kind?: string
}>(), {
  filename: '',
  title: '列を指定して取り込む',
  message: '',
  kind: '',
})
const emit = defineEmits<{
  apply: [result: RowMappingResult]
  close: []
}>()
useEscapeKey(() => emit('close'))

const { rows: records, error: parseError } = tokenizeCSV(props.csvText)

const firstCols = records[0]?.cols.map(c => c.trim()) ?? []
const colCount  = records.reduce((n, r) => Math.max(n, r.cols.length), 0)

// null = 未選択。選ばれるまで取り込ませない（片方の解釈で黙って1行失わせない）。
const hasHeader    = ref<boolean | null>(null)
const headerChosen = computed(() => hasHeader.value !== null)

const headers = computed(() =>
  Array.from({ length: colCount }, (_, i) =>
    (hasHeader.value === true ? (firstCols[i] ?? '') : '') || `列${i + 1}`))

const dataRecords = computed(() => (hasHeader.value === true ? records.slice(1) : records))
const previewRows = computed(() => dataRecords.value.slice(0, 5).map(r => r.cols))
const totalRows   = computed(() => dataRecords.value.length)

const mapping = reactive<Record<string, number | null>>({})
for (const f of props.fields) mapping[f.key] = null

/**
 * 列ではなく**全行に同じ値**を入れる項目。いまは日付だけ。
 *
 * 紙の納品書・棚卸表は、日付が表の中ではなく**見出しに1回しか書かれていない**。
 * 列としては取れないので、日付が必須のこの画面では取り込めずに詰んでいた。
 * その場で日付を入れて全行に配れば、以降は普通の日付列として扱える。
 */
const fixedDate = ref('')
const constants = computed((): Partial<Record<string, string>> => (fixedDate.value ? { date: fixedDate.value } : {}))

// 見出し／データの選択を切り替えたら自動検出もやり直す
// （「1行目はデータ」に変えた瞬間、見出し語で当てた対応が残ると誤対応になる）。
function autoDetect() {
  for (const f of props.fields) {
    mapping[f.key] = hasHeader.value === true ? detectColumn(firstCols, f.hints ?? []) : null
  }
}
autoDetect()
watch(hasHeader, () => { if (!recipe.value) autoDetect() })

// ── レシピ（保存した読み方）─────────────────────────────────
// 品目リストの列指定（`ImportMapper`）と同じ扱いにする。仕入先の帳票は毎月同じ形で
// 来るので、2回目以降に答えることは本来1つも無い。当たったことはその場に書く ──
// 黙って埋まっていると、自分が選んだのかレシピが選んだのか分からない。
const recipe = ref<ImportRecipe | null>(null)
// recipe を宣言してから当てる（先に当てると、当たったときに画面が出ない）
tryRecipe()
function tryRecipe() {
  if (parseError || !records.length) return
  for (const r of [0, -1]) {
    const hit = matchRecipe(fingerprintTable(records, r))
    if (!hit || (hit.for ?? 'items') !== props.kind) continue
    hasHeader.value = r === 0
    const cols = applyRecipeColumns(hit, r >= 0 ? (records[r]?.cols ?? []) : [])
    for (const f of props.fields) mapping[f.key] = cols[f.key] ?? null
    recipe.value = hit
    return
  }
}
/** 当たったレシピが違ったとき、その場で外していつもの問いに戻る */
function dropRecipe() {
  recipe.value = null
  hasHeader.value = null
  for (const f of props.fields) mapping[f.key] = null
  fixedDate.value = ''
}

const requiredFields = computed(() => props.fields.filter(f => f.required))
const missingRequired = computed(() =>
  requiredFields.value.filter(f =>
    !constants.value[f.key] && (mapping[f.key] === null || mapping[f.key] === undefined)))

const canApply = computed(() =>
  !parseError && headerChosen.value && missingRequired.value.length === 0 && totalRows.value > 0)

function preview(colIdx: number | null | undefined, rowIdx: number): string {
  if (colIdx === null || colIdx === undefined) return ''
  return previewRows.value[rowIdx]?.[colIdx]?.trim() ?? ''
}

function onApply(): void {
  if (!canApply.value) return
  const named = hasHeader.value === true
  emit('apply', {
    csvText: buildMappedCSV(records, mapping, props.fields, named, constants.value),
    filename: props.filename,
    // 保存できる形の「読み方」。取り込んだあと、名前を付けてレシピにできる。
    // 列番号だけでなく見出しの名前も控える ── 来月そのファイルの列が1本増えても、
    // 名前が同じならそこへ付け直せる
    recipeShape: {
      kind: 'table',
      fp: fingerprintTable(records, named ? 0 : -1),
      headerRow: named ? 0 : -1,
      headerNamed: named,
      columns: props.fields.flatMap(f => {
        const col = mapping[f.key]
        if (col === null || col === undefined) return []
        return [{ field: f.key, col, head: named ? (firstCols[col] ?? '') : '' }]
      }),
      // 日付を手で入れたことは覚えておく。**日付そのものは覚えない** ── 翌月は
      // 別の日なので、値を焼き付けると去年の日付で取り込んでしまう
      askDate: !!constants.value.date && mapping.date === null,
    },
  })
}
</script>

<template>
  <div class="modal-overlay" @click.self="emit('close')">
    <div class="modal-sheet rm-sheet" role="dialog" aria-modal="true">
      <div class="sheet-handle"></div>
      <div class="sheet-title">{{ title }}</div>

      <!-- レシピが当たったときだけ出る1行。問いを飛ばした事実を、飛ばした場所に書く -->
      <div v-if="recipe" class="rm-recipe">
        <span class="rm-recipe-t">読み方「{{ recipe.name }}」で当てました</span>
        <button class="rm-recipe-off" @click="dropRecipe">使わない</button>
      </div>
      <div v-else-if="message" class="rm-why">{{ message }}</div>

      <div class="rm-hint">
        ファイルの列を、取込に必要な項目へ対応づけてください。
        <span v-if="filename" class="rm-file">{{ filename }}</span>
        （データ{{ totalRows }}行）
      </div>

      <!-- 構造エラー（未閉じ引用符など）。ここから先へ進ませない -->
      <div v-if="parseError" class="rm-error" role="alert"><LineIcon name="alert" /> {{ parseError.message }}</div>

      <!-- 先頭行の扱い。推測で確定させず、必ず明示的に選ばせる -->
      <div class="rm-header-block">
        <div class="rm-label">1行目の扱い（選択してください）</div>
        <label class="rm-opt" :class="{ on: hasHeader === true }">
          <input v-model="hasHeader" type="radio" :value="true" />
          <span class="rm-opt-body">
            <span class="rm-opt-name">1行目は見出し（列名）</span>
            <span class="rm-opt-desc">1行目は取り込まず、列名として使います。</span>
          </span>
        </label>
        <label class="rm-opt" :class="{ on: hasHeader === false }">
          <input v-model="hasHeader" type="radio" :value="false" />
          <span class="rm-opt-body">
            <span class="rm-opt-name">1行目からデータ</span>
            <span class="rm-opt-desc">見出しの無いファイル。<b>1行目も取り込みます。</b></span>
          </span>
        </label>
        <p v-if="!headerChosen" class="rm-blocked" role="status">どちらかを選ぶまで取り込めません。</p>
      </div>

      <!-- プレビュー -->
      <div class="rm-preview-wrap">
        <div class="rm-label">
          プレビュー（{{ headerChosen ? 'データの' : 'ファイルの' }}先頭{{ previewRows.length }}行）
        </div>
        <div class="rm-preview-scroll">
          <table class="rm-table">
            <thead>
              <tr>
                <th class="rm-num">#</th>
                <th v-for="(h, i) in headers" :key="i" class="rm-head">{{ h }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(row, ri) in previewRows" :key="ri">
                <td class="rm-num">{{ ri + 1 }}</td>
                <td v-for="(_, ci) in headers" :key="ci" class="rm-cell">{{ row[ci]?.trim() }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <!-- 列の対応設定 -->
      <div class="rm-map">
        <div class="rm-label">列の対応設定</div>
        <div v-for="def in fields" :key="def.key" class="mapping-row">
          <div class="rm-field">
            <span class="mapping-field-name">{{ def.label }}</span>
            <span v-if="def.required" class="rm-required">必須</span>
          </div>
          <select
            v-model="mapping[def.key]"
            class="rm-select"
            :class="{ error: def.required && mapping[def.key] === null }"
          >
            <option :value="null">（使用しない）</option>
            <option v-for="(h, i) in headers" :key="i" :value="i">{{ i + 1 }}列: {{ h }}</option>
          </select>
          <div v-if="mapping[def.key] !== null" class="rm-chips">
            <span v-for="(_, ri) in previewRows" :key="ri" class="rm-chip">
              {{ preview(mapping[def.key], ri) || '…' }}
            </span>
          </div>

          <!-- 紙の帳票は日付が見出しに1回しか書かれていない。列が無くても進めるように -->
          <div v-if="def.key === 'date' && mapping[def.key] === null" class="rm-fixed">
            <label class="rm-fixed-l" :for="'rm-date'">日付の列が無いときは、ここで指定</label>
            <input id="rm-date" v-model="fixedDate" class="rm-fixed-in" type="date" />
            <span class="rm-fixed-n">入れた日付を、取り込む全部の行に付けます。</span>
          </div>
        </div>
      </div>

      <p v-if="headerChosen && missingRequired.length" class="rm-blocked" role="status">
        {{ missingRequired.map(f => f.label).join('・') }} の列を指定してください。
      </p>

      <div class="rm-actions">
        <button class="btn btn-secondary" @click="emit('close')">キャンセル</button>
        <button class="btn btn-primary" :disabled="!canApply" @click="onApply">この指定で取り込む</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.rm-sheet { max-height: 92vh; overflow-y: auto; }

.rm-why {
  background: #fffbeb; border: 1px solid #fde68a; border-radius: 10px;
  padding: 10px 12px; font-size: 12.5px; color: #92400e; font-weight: 600;
  line-height: 1.6; margin-bottom: 10px;
}
.rm-hint { font-size: 13px; color: var(--text-muted, #4c6a72); line-height: 1.5; margin-bottom: 12px; }
.rm-file { display: inline-block; font-weight: 700; color: var(--primary, #2f3130); margin-left: 4px; }
.rm-recipe { display: flex; align-items: center; gap: 8px; background: var(--primary-weak);
  border: 1px solid var(--primary-border); border-radius: 10px; padding: 7px 10px; margin-bottom: 10px; }
.rm-recipe-t { flex: 1; min-width: 0; font-size: 11.5px; font-weight: 800; color: var(--primary); }
.rm-recipe-off { flex-shrink: 0; border: 1px solid var(--primary-border); background: var(--surface);
  color: var(--primary); border-radius: 8px; padding: 4px 9px; font-size: 10.5px; font-weight: 800; cursor: pointer; }

.rm-fixed { grid-column: 1 / -1; border: 1px dashed var(--primary-border);
  background: var(--primary-weak); border-radius: 10px; padding: 8px 10px; margin-top: 6px; }
.rm-fixed-l { display: block; font-size: 11px; font-weight: 800; color: var(--primary); margin-bottom: 5px; }
.rm-fixed-in { border: 1.5px solid var(--border); border-radius: 9px; padding: 8px 10px;
  font-size: 14px; background: #fff; }
.rm-fixed-n { display: block; font-size: 10.5px; color: var(--text-muted); margin-top: 5px; }

.rm-error {
  background: #fef2f2; color: var(--danger, #dc2626); border-radius: 10px;
  padding: 10px 14px; font-size: 13px; font-weight: 700; margin-bottom: 12px;
}

.rm-label { font-size: 12px; font-weight: 800; color: #587076; margin-bottom: 6px; }
.rm-header-block { margin-bottom: 14px; }
.rm-opt {
  display: flex; align-items: flex-start; gap: 10px;
  border: 1.5px solid #d6e6ea; border-radius: 10px;
  padding: 10px 12px; margin-bottom: 8px; cursor: pointer;
}
.rm-opt.on { border-color: var(--primary, #2f3130); background: #f3f4f3; }
.rm-opt-body { display: flex; flex-direction: column; gap: 2px; }
.rm-opt-name { font-size: 13.5px; font-weight: 800; color: #12303a; }
.rm-opt-desc { font-size: 12px; color: #4c6a72; line-height: 1.5; }
.rm-blocked { font-size: 12px; color: #b45309; font-weight: 700; margin: 0 0 10px; }

.rm-preview-wrap { margin-bottom: 14px; }
.rm-preview-scroll { overflow-x: auto; border: 1px solid #d6e6ea; border-radius: 10px; }
.rm-table { border-collapse: collapse; font-size: 12px; white-space: nowrap; }
.rm-table th, .rm-table td { border-bottom: 1px solid #edf5f7; padding: 6px 10px; text-align: left; }
.rm-head { background: #f6fafb; color: #3d5a62; font-weight: 800; }
.rm-num { color: #bfd6dc; font-weight: 700; }
.rm-cell { color: #1f3d45; max-width: 160px; overflow: hidden; text-overflow: ellipsis; }

.mapping-row { display: flex; flex-direction: column; gap: 6px; margin-bottom: 12px; }
.rm-field { display: flex; align-items: center; gap: 6px; }
.mapping-field-name { font-size: 13.5px; font-weight: 700; color: #12303a; }
.rm-required {
  font-size: 10px; font-weight: 800; color: #b91c1c;
  background: #fef2f2; border-radius: 5px; padding: 2px 6px;
}
.rm-select {
  width: 100%; border: 1.5px solid #d6e6ea; border-radius: 10px;
  padding: 9px 10px; font-size: 13.5px; background: #fff; color: #12303a;
}
.rm-select.error { border-color: #fca5a5; }
.rm-chips { display: flex; flex-wrap: wrap; gap: 4px; }
.rm-chip {
  font-size: 11px; color: #3d5a62; background: #edf5f7;
  border-radius: 6px; padding: 2px 7px; max-width: 140px;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}

.rm-actions { display: flex; gap: 10px; margin-top: 16px; }
.btn { flex: 1; border: none; border-radius: 10px; padding: 12px; font-size: 14px; font-weight: 800; cursor: pointer; }
.btn-secondary { background: #edf5f7; color: #3d5a62; }
.btn-primary { background: var(--btn-bg); color: var(--btn-fg); }
.btn-primary:disabled { background: #bfd6dc; cursor: not-allowed; }
</style>
