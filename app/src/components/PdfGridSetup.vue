<script setup lang="ts">
/**
 * PDFを「表」に均してから、CSV・Excel と同じ列指定画面（`ImportMapper`）へ渡す。
 *
 * **一度で正しく組み上がる前提を置かない。** 専用の解析を持つ帳票（棚卸記入表）は
 * ごく一部で、普通は初めて見る紙が来る。座標だけで組んだ表は、行が割れたり
 * 列がずれたりする。だからここでは組み上がった表をそのまま見せて、
 * その場で直せるようにする。
 *
 * 直せるのは**値ではなく読み方**（枚数・割り方・行の高さ・列の境界）。値を書き換える
 * 直し方はその場しか直らないが、読み方なら**同じ紙なら翌月も同じように効く**ので、
 * そのままレシピとして残せる（`ImportMapper` の列の対応づけと1本にまとまる）。
 *
 * ## 進み方
 *
 * 下の **戻る / 次へ** だけで進む。以前は枚数のボタンを押すこと自体が「次へ」だったが、
 * 自動判定が選択済みに見えるため、**すでに選ばれているものをもう一度押さないと進めない**
 * という状態になっていた。押す＝選ぶ、進む＝次へ、に分ける。
 */
import LineIcon from './LineIcon.vue'
import { ref } from 'vue'
import { GRID_MAX } from '../utils/pdfGrid.js'
import { useEscapeKey } from '../composables/useEscapeKey.js'
import { usePdfGridSetup, TOTAL_STEPS, ROW_STEPS, type GridReady } from '../composables/usePdfGridSetup.js'
import PdfPageViewer from './PdfPageViewer.vue'

const props = withDefaults(defineProps<{
  file?: File | null                 // PDF本体・実物の表示用
  pages?: readonly unknown[]         // parsePdfFile が返すページ（生座標＋rotate）。読めるものだけ使う
  initial?: unknown                  // 当たったレシピの作り方（あれば問いを飛ばす）。読めるものだけ使う
}>(), { file: null, pages: () => [], initial: undefined })
const emit = defineEmits<{
  close: []
  ready: [payload: GridReady]
}>()

const countEl = ref<HTMLElement | null>(null)

// 状態と操作は composables/usePdfGridSetup.ts（ここは見せ方だけ）
const {
  step, count, rowStep, edges, oddOnly, detected, pdfOpen, picked,
  cands, layout, headCands, rows, colCount, oddSet, shown, paperCols, pickedText,
  canGo, blockedWhy, nextLabel, backLabel,
  onLoaded, pickCount, cycleLayout, headOn, toggleHead, cell, isOdd,
  mergeLeft, splitCol, canSplit, resetEdges, fixRowSplit, fixRowStuck, tapCell,
  back, next, onEscape,
} = usePdfGridSetup(props, {
  close: () => emit('close'),
  ready: (p) => emit('ready', p),
  countEl,
})

useEscapeKey(onEscape)
</script>

<template>
  <div class="modal-overlay" @click.self="emit('close')">
    <div class="modal-sheet grid-sheet">
      <div class="sheet-handle"></div>
      <div class="sheet-head">
        <div class="sheet-title">PDFを表にして読み取る</div>
        <button class="gs-x" aria-label="閉じる" @click="emit('close')"><LineIcon name="close" /></button>
      </div>

      <div class="gs-body">
        <!-- ① 枚数。読んだ後では「右半分が無いこと」に気づけないので、紙を見せながら先に訊く -->
        <template v-if="step === 1">
          <div class="gs-q">1ページの中に、同じ形の表がいくつありますか？</div>
          <p class="gs-note">
            <b>PDFのページ数ではありません。</b>1枚の紙の中に、同じ形の表が何個刷られているかです。
            縦に並んでいても横に並んでいても、数だけ答えてください。
            少なく選ぶと、その分の品目は取り込まれません。
          </p>

          <div ref="countEl" class="gs-nums">
            <button v-for="n in GRID_MAX" :key="n" class="gs-num" :class="{ on: count === n }"
                    :aria-pressed="count === n" @click="pickCount(n)">
              <span class="gs-num-n">{{ n }}</span>
              <span class="gs-num-l">個</span>
            </button>
          </div>

          <!-- 図は「選択肢」ではなく「こう割った」という返事。違えばタップで次の候補へ -->
          <button class="gs-fig" :class="{ tappable: cands.length > 1 }"
                  :disabled="cands.length < 2" @click="cycleLayout">
            <span class="gs-fig-box"
                  :style="{ gridTemplateColumns: `repeat(${layout.cols}, 1fr)`,
                            gridTemplateRows: `repeat(${layout.rows}, 1fr)` }">
              <i v-for="i in layout.cols * layout.rows" :key="i"></i>
            </span>
            <span class="gs-fig-txt">
              <b>横{{ layout.cols }} × 縦{{ layout.rows }}</b> に割って読みます
              <em v-if="detected && detected.count === count">自動判定</em>
              <span v-if="cands.length > 1" class="gs-fig-sw">ちがう並びなら、この図をタップ</span>
            </span>
          </button>

          <PdfPageViewer :file="file" @loaded="onLoaded" />
        </template>

        <!-- ② 組み上がった表。ずれていたらここで直す -->
        <template v-else>
          <div class="gs-bar">
            <span class="gs-bar-t">横{{ layout.cols }} × 縦{{ layout.rows }}（1ページに{{ count }}個）で読んだ表</span>
            <button class="gs-back" @click="pdfOpen = true"><LineIcon name="file" tone /> 元のPDF</button>
          </div>

          <p class="gs-guide">
            この表のまま取り込みます。ずれている場所があれば、<b>そのセルをタップ</b>してください。
          </p>

          <!-- 紙の見出しにしか書いていない情報を、列に変える -->
          <div v-if="headCands.length" class="gs-heads">
            <div class="gs-heads-t">紙の見出しにある言葉。<b>タップすると全行に付きます</b></div>
            <div class="gs-heads-row">
              <button v-for="(t, i) in headCands" :key="i" class="gs-head"
                      :class="{ on: headOn(t) }" :aria-pressed="headOn(t)" @click="toggleHead(t)">
                {{ t.text }}
              </button>
            </div>
          </div>

          <!-- 表 -->
          <div class="gs-table-wrap">
            <table class="gs-table">
              <thead>
                <tr>
                  <th class="gs-no"></th>
                  <th v-for="i in colCount" :key="i"
                      :class="{ on: picked && picked.col === i - 1, add: i - 1 >= paperCols }">
                    <span class="gs-cn">{{ i - 1 >= paperCols ? '見出し' : i }}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="x in shown" :key="x.i" :class="{ odd: isOdd(x.i) }">
                  <td class="gs-no">{{ x.i + 1 }}</td>
                  <td v-for="i in colCount" :key="i"
                      :class="{ on: picked && picked.col === i - 1,
                                here: picked && picked.col === i - 1 && picked.row === x.i,
                                add: i - 1 >= paperCols }"
                      @click="tapCell(x.i, i - 1)">
                    {{ cell(x.r, i - 1) || '\u3000' }}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <div class="gs-count">
            全 {{ rows.length.toLocaleString() }}行 / {{ colCount }}列
            <button v-if="oddSet.size" class="gs-odd" :class="{ on: oddOnly }" :aria-pressed="oddOnly"
                    @click="oddOnly = !oddOnly">
              そろっていない行 {{ oddSet.size.toLocaleString() }}件{{ oddOnly ? ' ・ 全部見る' : ' ・ だけ見る' }}
            </button>
            <button v-if="edges" class="gs-reset" @click="resetEdges">列の直しを取り消す</button>
          </div>

          <!-- 選んだセルから、どう直すかを選ぶ -->
          <div v-if="picked" class="gs-fix">
            <div class="gs-fix-t">
              {{ picked.row + 1 }}行目 {{ picked.col + 1 }}列目
              <b>{{ pickedText || '（空）' }}</b>
            </div>
            <button class="gs-fixb" :disabled="picked.col === 0 || picked.col >= paperCols"
                    @click="mergeLeft(picked.col)">この値は左の列のもの</button>
            <button class="gs-fixb" :disabled="picked.col >= paperCols || !canSplit(picked.col)"
                    @click="splitCol(picked.col)">この列に2つ入っている</button>
            <button class="gs-fixb" :disabled="rowStep >= ROW_STEPS.length - 1"
                    @click="fixRowSplit">1つの品目が2行に割れている</button>
            <button class="gs-fixb" :disabled="rowStep <= 0"
                    @click="fixRowStuck">2つの品目が1行になっている</button>
            <p class="gs-fix-n">どの直しも表ぜんぶに効きます（1行だけは直せません）</p>
            <button class="gs-fix-x" @click="picked = null">閉じる</button>
          </div>

          <!-- 行き止まりの答え。以前はここから「紙の上で直接指定する」別の画面へ逃げていたが、
               同じ仕事に考え方が2つあると、片方で覚えたことがもう片方で効かない -->
          <p v-if="!canGo" class="gs-dead">
            この紙は表に組み立てられませんでした。<b>枚数を変える</b>か<b>行の高さを直す</b>と
            読めることがあります。それでも表にならない紙は、自動では読み取れません
            （品目をCSVで用意するか、手で登録してください）。
          </p>
        </template>
      </div>

      <!-- どの段階でも、進むのはここだけ -->
      <div class="gs-foot">
        <button class="btn btn-secondary" @click="back">{{ backLabel }}</button>
        <div class="gs-foot-mid">
          <span v-if="blockedWhy" class="gs-foot-why" role="alert">{{ blockedWhy }}</span>
          <span v-else class="gs-foot-step">{{ step }} / {{ TOTAL_STEPS }}</span>
        </div>
        <button class="btn btn-primary" :disabled="step >= 2 && !canGo" @click="next">{{ nextLabel }}</button>
      </div>
    </div>

    <div v-if="pdfOpen" class="gs-pdfview pt-fade" @click.self="pdfOpen = false">
      <div class="gs-pdfsheet pt-sheet">
        <div class="sheet-head">
          <div class="sheet-title">元のPDF</div>
          <button class="gs-x" aria-label="閉じる" @click="pdfOpen = false"><LineIcon name="close" /></button>
        </div>
        <PdfPageViewer :file="file" />
      </div>
    </div>
  </div>
</template>

<style scoped>
/* 本文だけがスクロールし、下の 戻る/次へ は常に見えている（進み方を見失わせない） */
.grid-sheet { max-height: 94vh; display: flex; flex-direction: column; }
.gs-body { flex: 1; min-height: 0; overflow-y: auto; -webkit-overflow-scrolling: touch; }
.sheet-head { display: flex; align-items: center; gap: 8px; }
.sheet-head .sheet-title { flex: 1; min-width: 0; }
.gs-x { border: 1px solid var(--border); background: var(--surface); color: var(--text-muted);
  border-radius: 8px; width: 32px; height: 32px; font-size: 14px; cursor: pointer; flex-shrink: 0; }

.gs-q { font-size: 17px; font-weight: 800; line-height: 1.45; color: var(--text); margin-bottom: 6px; }
.gs-note { font-size: 11.5px; line-height: 1.6; color: var(--text-muted); margin: 0 0 10px; }
.gs-note b { color: var(--text); }

/* 枚数は横スクロール。4枚できっちり切ると「4までしかない」に見えるので5枚目を覗かせる */
.gs-nums { display: flex; gap: 8px; overflow-x: auto; scroll-snap-type: x proximity;
  padding: 2px 34px 8px 2px; margin-right: -12px; -webkit-overflow-scrolling: touch; }
.gs-num { flex: 0 0 auto; width: 58px; scroll-snap-align: center;
  display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 0;
  border: 1.5px solid var(--border); background: var(--surface); border-radius: 12px;
  padding: 9px 4px; cursor: pointer; }
.gs-num:active { transform: scale(.97); }
.gs-num.on { border-color: var(--primary); background: var(--primary-weak); }
.gs-num-n { font-size: 20px; font-weight: 800; color: var(--text); font-variant-numeric: tabular-nums; }
.gs-num-l { font-size: 10px; color: var(--text-muted); }

.gs-fig { display: flex; align-items: center; gap: 12px; width: 100%; text-align: left;
  border: 1.5px solid var(--primary-border); background: var(--primary-weak);
  border-radius: 12px; padding: 10px 12px; margin-bottom: 12px; }
.gs-fig.tappable { cursor: pointer; }
.gs-fig:disabled { cursor: default; }
.gs-fig-box { display: grid; gap: 2px; width: 52px; height: 62px; flex-shrink: 0; }
.gs-fig-box i { border: 1.5px solid var(--primary); border-radius: 2px; background: #fff; }
.gs-fig-txt { font-size: 12px; line-height: 1.55; color: var(--text); }
.gs-fig-txt b { color: var(--primary); font-size: 13px; }
.gs-fig-txt em { display: inline-block; font-style: normal; background: var(--accent); color: var(--on-accent);
  font-size: 9px; font-weight: 800; border-radius: 5px; padding: 1px 5px; margin-left: 5px;
  vertical-align: 1px; }
.gs-fig-sw { display: block; font-size: 10.5px; color: var(--text-muted); margin-top: 2px; }

.gs-bar { display: flex; align-items: center; gap: 8px; margin: 8px 0; }
.gs-bar-t { flex: 1; min-width: 0; font-size: 11.5px; font-weight: 800; color: var(--text-muted); }
.gs-back { border: 1.5px solid var(--primary-border); background: var(--surface);
  color: var(--primary); border-radius: 10px; padding: 8px 10px; font-size: 11.5px;
  font-weight: 800; cursor: pointer; flex-shrink: 0; }
.gs-guide { font-size: 12.5px; line-height: 1.55; color: var(--text); background: var(--primary-weak);
  border: 1px solid var(--primary-border); border-radius: 9px; padding: 8px 10px; margin: 0 0 8px; }
.gs-guide b { color: var(--primary); }

.gs-heads { border: 1px solid var(--border); border-radius: 10px; padding: 8px 10px; margin-bottom: 8px; }
.gs-heads-t { font-size: 11.5px; line-height: 1.5; color: var(--text-muted); margin-bottom: 6px; }
.gs-heads-t b { color: var(--text); }

.gs-heads-row { display: flex; flex-wrap: wrap; gap: 6px; }
.gs-head { border: 1px solid var(--border); background: var(--surface); color: var(--text);
  border-radius: 16px; padding: 5px 11px; font-size: 11.5px; font-weight: 700; cursor: pointer;
  max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.gs-head.on { border-color: var(--accent); background: var(--accent); color: var(--on-accent); }

.gs-table-wrap { border: 1px solid var(--border); border-radius: 10px; overflow: auto;
  max-height: 42vh; -webkit-overflow-scrolling: touch; }
.gs-table { border-collapse: collapse; font-size: 11.5px; white-space: nowrap; }
.gs-table th, .gs-table td { border: 1px solid var(--border); padding: 4px 7px; text-align: left;
  max-width: 190px; overflow: hidden; text-overflow: ellipsis; cursor: pointer; }
.gs-table th { position: sticky; top: 0; background: var(--surface); z-index: 1; cursor: default; }
/* 全行出すので、画面の外の行は描かせない（1000行でも重くならない） */
.gs-table tbody tr { content-visibility: auto; contain-intrinsic-size: auto 25px; }
/* そろっていない行。ずれは目で探させない */
.gs-table tbody tr.odd td { background: #fff7ed; }
.gs-table tbody tr.odd td.gs-no { background: #fed7aa; color: #9a3412; font-weight: 800; }
.gs-table th.on, .gs-table td.on { background: var(--primary-weak); }
.gs-table td.here { outline: 2px solid var(--primary); outline-offset: -2px; }
.gs-table th.on { border-color: var(--primary); }
/* 見出しから足した列。紙の上に境界が無いので、合わせる・分けるの対象にしない */
.gs-table th.add, .gs-table td.add { background: #f6fafb; color: var(--text-muted); cursor: default; }
.gs-cn { font-size: 10.5px; font-weight: 800; color: var(--text-muted); }
.gs-no { width: 30px; color: var(--text-muted); text-align: right; background: var(--surface); cursor: default; }

.gs-count { display: flex; align-items: center; gap: 8px; font-size: 11px;
  color: var(--text-muted); margin: 6px 0 8px; }
.gs-odd { border: 1px solid #fdba74; background: #fff7ed; color: #9a3412;
  border-radius: 14px; padding: 3px 10px; font-size: 10.5px; font-weight: 800; cursor: pointer; }
.gs-odd.on { background: #ea580c; border-color: #ea580c; color: #fff; }
.gs-reset { margin-left: auto; border: none; background: none; color: var(--danger);
  font-size: 11px; cursor: pointer; }

.gs-fix { border: 1.5px solid var(--primary); border-radius: 12px; background: var(--surface);
  padding: 10px 11px; margin-bottom: 10px; }
.gs-fix-t { font-size: 11.5px; color: var(--text-muted); margin-bottom: 8px; }
.gs-fix-t b { color: var(--primary); font-size: 13px; margin-left: 4px; }
.gs-fixb { display: block; width: 100%; text-align: left; border: 1px solid var(--border);
  background: #fff; color: var(--text); border-radius: 9px; padding: 10px 12px;
  font-size: 12.5px; font-weight: 700; cursor: pointer; margin-bottom: 6px; }
.gs-fixb:disabled { opacity: .3; cursor: not-allowed; }
.gs-fix-n { font-size: 10.5px; color: var(--text-muted); margin: 8px 0 6px; }
.gs-fix-x { width: 100%; border: none; background: none; color: var(--text-muted);
  font-size: 11.5px; font-weight: 700; padding: 4px; cursor: pointer; }

.gs-dead { font-size: 12px; line-height: 1.6; color: #b91c1c; background: #fef2f2;
  border: 1px solid #fecaca; border-radius: 10px; padding: 9px 11px; margin: 0 0 4px; }
.gs-dead b { color: #b91c1c; }

.gs-foot { display: flex; align-items: center; gap: 10px; padding-top: 10px; margin-top: 8px;
  border-top: 1px solid var(--border); flex-shrink: 0; }
.gs-foot .btn { flex-shrink: 0; }
.gs-foot-mid { flex: 1; min-width: 0; text-align: center; }
.gs-foot-step { font-size: 11px; font-weight: 800; color: var(--text-muted); }
.gs-foot-why { font-size: 11px; line-height: 1.45; color: var(--danger); font-weight: 700; }
.btn:disabled { opacity: 0.4; cursor: not-allowed; }

.gs-pdfview { position: fixed; inset: 0; z-index: 60; background: rgba(15, 23, 42, 0.55);
  display: flex; align-items: center; justify-content: center; padding: 12px; }
.gs-pdfsheet { background: var(--surface); border-radius: 14px; padding: 12px;
  width: 100%; max-width: 720px; max-height: 90vh; overflow-y: auto; }
</style>
