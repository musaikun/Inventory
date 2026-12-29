<script setup lang="ts">
/**
 * 取込の列指定。**取込元のファイルを見せたまま**、どの列が何かを決める画面。
 *
 * 前の形（CsvMapperModal）は、1画面に「1行目の扱い」「プレビュー表」「9項目の
 * select 一覧」を同時に置いていた。初めて使う人は、どこから手を付けるのかも、
 * いま何が起きたのかも分からない。ここでは
 *
 *   ① 必要な問いを **1つずつ・順番を固定して** 訊く（ファイルの形で画面が変わらない）
 *   ② 決めたら、見ていた元データの上に **色で対応を書く**（別の抽象に置き換えない）
 *
 * の2段にする。①の順番を固定するのは、使うたびに「今回はどの画面だっけ」から
 * 始めさせないため。ファイルの形で問いの形が変わると、学習が積み上がらない。
 */
import LineIcon from './LineIcon.vue'
import { ref, computed } from 'vue'
import { useEscapeKey } from '../composables/useEscapeKey.js'
import { useImportMapper, type ImportMapperResult } from '../composables/useImportMapper.js'
import ImportBuildPreview from './ImportBuildPreview.vue'
import PdfPageViewer from './PdfPageViewer.vue'

const props = withDefaults(defineProps<{
  csvText: string
  filename?: string
  axisNames?: readonly string[]
  // PDFから来た表のときだけ渡る元ファイル。表に均したあとでも
  // 「紙ではどう書いてあったか」を確かめられないと、列の当て方に確信が持てない。
  pdfFile?: File | null
  // 「保存した読み方で取り込む」入口から来たか。当たらなかったときに、
  // なぜ問いが出るのかをその場で言うためだけに使う。
  expectRecipe?: boolean
  // ひとつ前（PDFを表にする画面）へ戻れるか。PDFから来たときだけ立つ。
  // ここは人から見ると一続きの流れの3つめなので、行き止まりにしない。
  canBack?: boolean
}>(), {
  filename: '',
  axisNames: () => ['', ''],
  pdfFile: null,
  expectRecipe: false,
  canBack: false,
})
const emit = defineEmits<{
  imported: [result: ImportMapperResult]
  close: []
  back: []
}>()

// 元のPDFを見ている最中の Esc は、そちらだけ閉じる（画面ごと消えると見失う）
const pdfOpen = ref(false)
useEscapeKey(() => { if (pdfOpen.value) pdfOpen.value = false; else emit('close') })

const {
  records, parseError, FIELDS, fieldOf,
  headerRow, headerNamed, pickCol, replacing, recipe, previewOpen, previewMode, filledKey,
  colCount, headerName, question, headerGuess, headerPick, byCol, openFields, unusedCount,
  canImport, peekRows, mapRows, cellText, previewRows, rowGuess,
  dropRecipe, tapHeaderRow, goHeaderRow, onPeekCell, backToHeaderRow,
  tapColumn, assign, unassign, pickForField, openStay, onImport,
} = useImportMapper(props, (r) => emit('imported', r))

// 何行目をどう読んでいるか（答える前は出さない）
const readingAs = computed(() => headerNamed.value
  ? `${(headerRow.value ?? 0) + 1}行目を見出し`
  : `${(headerRow.value ?? 0) + 2}行目からデータ`)
/** 項目が入った列は、その項目の色で塗る */
function colStyle(i: number): Record<string, string> | null {
  const f = byCol.value[i]
  return f ? { '--fc': f.color, '--fw': f.weak } : null
}
/** 項目を選ばせている列の「使わない」。入っていた項目を外す（何も無ければ閉じるだけ） */
function onNoneChip(): void {
  const f = pickCol.value === null ? undefined : byCol.value[pickCol.value]
  if (f) unassign(f.key)
  else pickCol.value = null
}
</script>

<template>
  <div class="modal-overlay" @click.self="emit('close')">
    <div class="modal-sheet imp-sheet">
      <div class="sheet-handle"></div>

      <div class="imp-head">
        <div class="imp-file">
          <div class="imp-name">{{ filename || '取り込むファイル' }}</div>
          <div class="imp-sub">{{ records.length.toLocaleString() }}行</div>
        </div>
        <button v-if="pdfFile" class="imp-pdf" @click="pdfOpen = true"><LineIcon name="file" tone /> 元のPDF</button>
        <button class="imp-x" aria-label="閉じる" @click="emit('close')"><LineIcon name="close" /></button>
      </div>

      <!-- レシピが当たったときだけ出る1行。問いを飛ばした事実を、飛ばした場所に書く -->
      <div v-if="recipe" class="imp-recipe">
        <span class="imp-recipe-t">レシピ「{{ recipe.name }}」で読みました</span>
        <button class="imp-recipe-off" @click="dropRecipe">使わない</button>
      </div>
      <!-- 保存した読み方の入口から来たのに当たらなかったとき。行き止まりにはせず、
           覚えていないことだけ言って、いつもの問いへ落とす -->
      <div v-else-if="expectRecipe" class="imp-unknown">
        この形はまだ覚えていません。読み方を決めると、取り込んだ後に保存できます。
      </div>

      <div v-if="parseError" class="imp-error" role="alert"><LineIcon name="alert" /> {{ parseError.message }}</div>

      <!-- ① 問い。ここでは他に何も出さない -->
      <template v-else-if="question">
        <div v-if="canBack" class="imp-step">3 / 3</div>
        <div class="imp-q">
          <template v-if="question.kind === 'headerRow'">見出しの行を選んでください</template>
          <template v-else-if="question.kind === 'firstItem'">最初の品目名を選んでください</template>
          <template v-else>どの列が「{{ question.field.label }}」ですか？</template>
        </div>

        <!-- 読み込み元のファイルそのもの。問いの真横に置く -->
        <div class="peek" :class="question.kind">
          <div class="peek-cap">ファイルの中身</div>
          <div class="peek-body">
            <div v-for="(r, ri) in peekRows" :key="ri" class="peek-row"
                 :class="{ picked: question.kind === 'headerRow' && ri === headerPick,
                           guess: question.kind === 'headerRow' && ri === headerGuess && ri !== headerPick }"
                 @click="question.kind === 'headerRow' ? tapHeaderRow(ri) : null">
              <span class="peek-no">{{ ri + 1 }}</span>
              <span class="peek-cells">
                <span v-for="ci in colCount" :key="ci" class="peek-c"
                      :class="{ pick: question.kind !== 'headerRow' }"
                      @click="onPeekCell(ri, ci - 1, $event)">
                  {{ cellText(r.cols, ci - 1) || '\u3000' }}
                </span>
              </span>
              <span v-if="question.kind === 'headerRow' && ri === headerPick" class="peek-flag on">見出しの行</span>
              <span v-else-if="question.kind === 'headerRow' && ri === headerGuess" class="peek-flag">これ？</span>
            </div>
          </div>
        </div>

        <p class="imp-note">
          <template v-if="question.kind === 'headerRow'">
            列の名前（品名・単価…）が並んでいる行をタップしてから、下のボタンで進みます。
          </template>
          <template v-else-if="question.kind === 'firstItem'">
            1件目の品目の名前をタップします。その列が品目名になり、そこから下がデータになります。
          </template>
          <template v-else>上の表で、その列のどこかをタップしてください。</template>
        </p>

        <div v-if="question.kind === 'headerRow'" class="imp-row">
          <button v-if="canBack" class="imp-prev" @click="emit('back')">戻る</button>
          <button class="imp-next" @click="goHeaderRow">
            {{ headerPick === null ? '見出しの行なしで進む' : '進む' }}
          </button>
        </div>
        <button v-else class="imp-back" @click="backToHeaderRow">
          {{ readingAs }}として読んでいます ・ 変える
        </button>
      </template>

      <!-- ② マッピング面。見ていた元データをそのまま出し続け、その上に色で対応を書く -->
      <template v-else>
        <button class="imp-back small" @click="backToHeaderRow">
          {{ readingAs }}として読んでいます ・ 変える
        </button>

        <div class="imp-cap">
          <span>{{ replacing ? `「${fieldOf(replacing)?.label}」に入れる列をタップ`
                             : pickCol !== null ? '項目を選んでください' : 'どの列が何かを決めます' }}</span>
          <span class="imp-unused">{{ unusedCount ? `使わない列 ${unusedCount}` : '全部の列を使用中' }}</span>
        </div>

        <div class="peek mapped">
          <div class="peek-body">
            <div class="peek-row peek-head">
              <span class="peek-no"></span>
              <span class="peek-cells">
                <span v-for="ci in colCount" :key="ci" class="peek-c mc"
                      :class="{ mapped: byCol[ci - 1], picking: pickCol === ci - 1 }"
                      :style="colStyle(ci - 1)"
                      @click="tapColumn(ci - 1)">
                  <span class="mc-no">{{ ci }}</span>
                  <span class="mc-src">{{ headerName(ci - 1) }}</span>
                  <span class="mc-f">{{ byCol[ci - 1]?.label ?? '使わない' }}</span>
                </span>
              </span>
            </div>
            <div v-for="(r, ri) in mapRows" :key="ri" class="peek-row rest">
              <span class="peek-no">{{ ri + 1 }}</span>
              <span class="peek-cells">
                <span v-for="ci in colCount" :key="ci" class="peek-c mc"
                      :class="{ mapped: byCol[ci - 1], picking: pickCol === ci - 1 }"
                      :style="colStyle(ci - 1)"
                      @click="tapColumn(ci - 1)">{{ cellText(r.cols, ci - 1) || '\u3000' }}</span>
              </span>
            </div>
          </div>
        </div>

        <!-- 列を押したら、その場で項目を選ばせる -->
        <div v-if="pickCol !== null" class="fbar">
          <div class="fbar-t">「{{ headerName(pickCol) }}」は何の項目？</div>
          <div class="fbar-chips">
            <button v-for="f in FIELDS" :key="f.key" class="fchip"
                    :class="{ on: byCol[pickCol]?.key === f.key }"
                    :style="{ '--fc': f.color }" @click="assign(f.key, pickCol)">
              {{ f.label }}<span v-if="f.required" class="req">*</span>
            </button>
            <button class="fchip none" @click="onNoneChip">
              使わない
            </button>
          </div>
        </div>

        <div class="todo">
          <template v-if="openFields.length">
            <span class="todo-t">まだ決まっていない</span>
            <button v-for="f in openFields" :key="f.key" class="tchip"
                    :class="{ req: f.required, waiting: replacing === f.key }"
                    :style="{ '--fc': f.color }" @click="pickForField(f.key)">{{ f.label }}</button>
          </template>
          <span v-else class="todo-ok"><LineIcon name="check" /> {{ FIELDS.length }}項目ぜんぶ決まりました</span>
        </div>

        <div class="imp-foot">
          <div class="imp-count"><b>{{ rowGuess.toLocaleString() }}</b>件が入ります</div>
          <button class="imp-pv" @click="openStay">プレビュー</button>
          <button class="imp-go" :disabled="!canImport" @click="onImport">取り込む</button>
        </div>
      </template>
    </div>

    <!-- 元のPDF。表に均したものと見比べられるように、この画面の上に重ねて出す -->
    <div v-if="pdfOpen && pdfFile" class="pdfview pt-fade" @click.self="pdfOpen = false">
      <div class="pdfview-sheet pt-sheet">
        <div class="pdfview-head">
          <span class="pdfview-t">元のPDF（{{ filename || 'PDF' }}）</span>
          <button class="imp-x" aria-label="閉じる" @click="pdfOpen = false"><LineIcon name="close" /></button>
        </div>
        <PdfPageViewer :file="pdfFile" />
      </div>
    </div>

    <ImportBuildPreview
      v-if="previewOpen"
      :rows="previewRows.list"
      :total="previewRows.total"
      :fields="FIELDS"
      :mode="previewMode"
      :filled="filledKey"
      :title="recipe && !filledKey ? `レシピ「${recipe.name}」で読みました` : ''"
      @close="previewOpen = false"
      @stay="previewMode = 'stay'"
    />
  </div>
</template>

<style scoped>
.imp-sheet { max-height: 92vh; display: flex; flex-direction: column; padding-bottom: 0; }

.imp-head { display: flex; align-items: center; gap: 8px; margin-bottom: 10px; }
.imp-file { flex: 1; min-width: 0; }
.imp-name { font-size: 14px; font-weight: 800; color: var(--text);
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.imp-sub { font-size: 11.5px; color: var(--text-muted); }
.imp-x { border: 1px solid var(--border); background: var(--surface); color: var(--text-muted);
  border-radius: 8px; width: 32px; height: 32px; font-size: 14px; cursor: pointer; flex-shrink: 0; }
.imp-pdf { border: 1.5px solid var(--primary-border); background: var(--surface); color: var(--primary);
  border-radius: 8px; padding: 7px 10px; font-size: 11.5px; font-weight: 800; cursor: pointer; flex-shrink: 0; }

/* 元のPDF。取込の画面より前に出す（見比べている最中に後ろへ回ると探し直しになる） */
.pdfview { position: fixed; inset: 0; z-index: 60; background: rgba(15, 23, 42, 0.55);
  display: flex; align-items: center; justify-content: center; padding: 12px; }
.pdfview-sheet { background: var(--surface); border-radius: 14px; padding: 12px;
  width: 100%; max-width: 720px; max-height: 90vh; overflow-y: auto; }
.pdfview-head { display: flex; align-items: center; gap: 8px; margin-bottom: 8px; }
.pdfview-t { flex: 1; min-width: 0; font-size: 13px; font-weight: 800; color: var(--text);
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

.imp-unknown { padding: 8px 10px; margin-bottom: 10px; border-radius: 9px;
  border: 1px solid var(--border); background: var(--surface-weak, #f6fafb);
  font-size: 12px; font-weight: 700; line-height: 1.6; color: var(--text-muted); }
.imp-recipe { display: flex; align-items: center; gap: 8px; padding: 8px 10px; margin-bottom: 10px;
  background: var(--primary-weak); border: 1px solid var(--primary-border); border-radius: 10px; }
.imp-recipe-t { flex: 1; min-width: 0; font-size: 12px; font-weight: 800; color: var(--primary);
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.imp-recipe-off { flex-shrink: 0; border: 1px solid var(--primary-border); background: var(--surface);
  color: var(--primary); font-size: 11px; font-weight: 800; border-radius: 7px; padding: 5px 9px; cursor: pointer; }

.imp-error { background: #fef2f2; border: 1px solid #fecaca; color: #b91c1c;
  border-radius: 10px; padding: 10px 12px; font-size: 13px; }

.imp-q { font-size: 17px; font-weight: 800; line-height: 1.45; margin-bottom: 10px; color: var(--text); }
.imp-note { font-size: 11.5px; color: var(--text-muted); line-height: 1.6; margin: 8px 0 10px; }
.imp-back { display: block; width: 100%; border: 1.5px solid var(--primary-border);
  background: var(--primary-weak); color: var(--primary); border-radius: 11px;
  padding: 12px; font-size: 12.5px; font-weight: 800; cursor: pointer; margin-bottom: 12px; }
.imp-back:active { transform: scale(.99); }
.imp-back.small { padding: 8px 10px; font-size: 11.5px; margin-bottom: 8px; }
.imp-row { display: flex; gap: 8px; align-items: stretch; }
.imp-row .imp-back { flex: 1; }
.imp-prev { flex-shrink: 0; border: 1px solid var(--border); background: var(--surface);
  color: var(--text-muted); border-radius: 11px; padding: 11px 18px; font-size: 12.5px;
  font-weight: 800; cursor: pointer; }
.imp-next { flex: 1; border: none; background: var(--accent); color: var(--on-accent);
  border-radius: 11px; padding: 12px 10px; font-size: 13px; font-weight: 800; cursor: pointer; }
.imp-next:active { transform: scale(.99); }
.imp-step { font-size: 11px; font-weight: 800; color: var(--text-muted); margin-bottom: 4px; }

/* 元データの表。列は全部出して横に流す（切り捨てると判断材料が隠れる） */
.peek { border: 1px solid var(--border); border-radius: 10px; overflow: hidden;
  background: var(--surface); flex: 1; min-height: 0; display: flex; flex-direction: column; }
.peek-cap { font-size: 10.5px; font-weight: 700; color: var(--text-muted);
  padding: 5px 9px; border-bottom: 1px solid var(--border); background: var(--bg); flex-shrink: 0; }
.peek-body { overflow: auto; -webkit-overflow-scrolling: touch;
  touch-action: pan-x pan-y; overscroll-behavior-x: contain; }
.peek-row { display: flex; align-items: stretch; border-bottom: 1px solid var(--border);
  font-size: 11.5px; position: relative; }
.peek-row:last-child { border-bottom: none; }
.peek-no { flex-shrink: 0; width: 30px; padding: 6px 4px; text-align: right;
  color: #587076; font-size: 10px; background: var(--bg); position: sticky; left: 0; z-index: 1;
  border-right: 1px solid var(--border); font-variant-numeric: tabular-nums; }
.peek-cells { display: flex; }
.peek-c { flex-shrink: 0; width: 96px; padding: 6px 7px; border-right: 1px solid var(--border);
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: var(--text); }
.peek-c:last-child { border-right: none; }
.peek-row.rest .peek-c { color: var(--text-muted); }

.peek.headerRow .peek-row { cursor: pointer; }
.peek.headerRow .peek-row:active { background: var(--primary-soft); }
.peek-row.guess { background: var(--primary-weak); }
/* 選んでいる行。見当（これ？）と見分けがつく強さにする ── そこが分からないまま
   進むと、1行ずれた読み方で取り込んでしまう */
.peek-row.picked { background: var(--primary-weak); box-shadow: inset 3px 0 0 var(--primary); }
.peek-row.picked .peek-no { color: var(--primary); font-weight: 800; }
.peek-flag { position: sticky; right: 4px; align-self: center; margin-left: auto;
  background: var(--primary); color: #fff; font-size: 9.5px; font-weight: 800;
  border-radius: 5px; padding: 2px 6px; flex-shrink: 0; opacity: .55; }
.peek-flag.on { opacity: 1; }
.peek-c.pick { cursor: pointer; }
.peek-c.pick:active { background: var(--primary-soft); }

/* マッピング面。元データの上に、どの列が何かを色で書く */
.peek-head { position: sticky; top: 0; z-index: 2; background: var(--surface); }
.peek-c.mc { cursor: pointer; }
.peek-head .peek-c.mc { display: flex; flex-direction: column; gap: 1px; padding: 5px 7px;
  background: var(--bg); border-bottom: 1px solid var(--border); }
.mc-no { font-size: 9px; color: #587076; font-variant-numeric: tabular-nums; }
.mc-src { font-size: 11px; font-weight: 700; color: var(--text);
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.mc-f { font-size: 10px; font-weight: 800; color: #587076;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.peek-c.mc.mapped { background: var(--fw); box-shadow: inset 0 -2px 0 var(--fc); }
.peek-head .peek-c.mc.mapped .mc-f { color: var(--fc); }
.peek-c.mc.picking { outline: 2px solid var(--primary); outline-offset: -2px; }

.imp-cap { display: flex; align-items: baseline; gap: 8px; margin-bottom: 6px; }
.imp-cap > span:first-child { font-size: 12.5px; font-weight: 800; color: var(--text); }
.imp-unused { margin-left: auto; font-size: 10.5px; color: var(--text-muted); }

.fbar { border: 1px solid var(--primary-border); background: var(--primary-weak);
  border-radius: 10px; padding: 8px 10px; margin-top: 8px; }
.fbar-t { font-size: 11.5px; font-weight: 800; color: var(--primary); margin-bottom: 6px; }
.fbar-chips { display: flex; flex-wrap: wrap; gap: 5px; }
.fchip { border: 1.5px solid var(--fc); background: var(--surface); color: var(--fc);
  border-radius: 8px; padding: 6px 9px; font-size: 11.5px; font-weight: 800; cursor: pointer; }
.fchip.on { background: var(--fc); color: #fff; }
.fchip .req { color: var(--danger); margin-left: 1px; }
.fchip.none { border-color: var(--border); color: var(--text-muted); }

.todo { display: flex; flex-wrap: wrap; align-items: center; gap: 5px; margin-top: 8px; }
.todo-t { font-size: 10.5px; color: var(--text-muted); }
.tchip { border: 1px dashed var(--fc); background: var(--surface); color: var(--fc);
  border-radius: 7px; padding: 4px 8px; font-size: 11px; font-weight: 700; cursor: pointer; }
.tchip.req { border-style: solid; font-weight: 800; }
.tchip.waiting { background: var(--fc); color: #fff; }
.todo-ok { font-size: 11.5px; font-weight: 800; color: var(--success); }

.imp-foot { display: flex; align-items: center; gap: 8px; padding: 10px 0 calc(10px + env(safe-area-inset-bottom));
  margin-top: 8px; border-top: 1px solid var(--border); flex-shrink: 0; }
.imp-count { flex: 1; font-size: 12px; color: var(--text-muted); }
.imp-count b { font-size: 15px; color: var(--text); font-variant-numeric: tabular-nums; }
.imp-pv { border: 1.5px solid var(--border); background: var(--surface); color: var(--text);
  border-radius: 10px; padding: 10px 12px; font-size: 12.5px; font-weight: 800; cursor: pointer; }
.imp-go { border: none; background: var(--accent); color: var(--on-accent); border-radius: 10px;
  padding: 10px 16px; font-size: 13px; font-weight: 800; cursor: pointer; }
.imp-go:disabled { background: #bfd6dc; cursor: not-allowed; }
</style>
