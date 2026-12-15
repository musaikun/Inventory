<script setup>
/**
 * 品目マスタ取込の確認画面（IMPORT-001）。
 *
 * 取り込む前に「何件が追加・更新・変更なしになり、何行が除外・エラーになるか」を必ず見せる。
 * **プレビューに出した計画オブジェクトをそのまま取込へ渡す**ので、表示と実際の書き換えは
 * 同じデータに基づく（同じファイルから2回組み立て直さない）。
 * 全入れ替えは既定から外し、明示的な確認を通した時だけ実行する。
 */
import LineIcon from './LineIcon.vue'
import { ref, computed, watch } from 'vue'
import {
  useConfig, IMPORT_MODE_MERGE, IMPORT_MODE_REPLACE,
  ALIAS_KEEP_EXISTING, ALIAS_TAKEOVER,
} from '../composables/useConfig.js'
import { useEscapeKey } from '../composables/useEscapeKey.js'
import { FREE_ITEM_LIMIT, limitsEnforced } from '../utils/planLimits.js'
import { confirmMasterImport } from '../utils/masterImportWarning.js'
import { summaryCounts, IMPORT_ERROR_NO_HEADER } from '../utils/itemImport.js'
import { runBusy, HEAVY_ROWS } from '../composables/useBusy.js'
import LoadingSpinner from './LoadingSpinner.vue'

const props = defineProps({
  // origin: 'csv'（推奨フォーマット）| 'mapped'（列指定）| 'pdf'（PDF/Excelから変換済み）
  origin:   { type: String, default: 'csv' },
  csvText:  { type: String, required: true },
  mapping:  { type: Object, default: null },
  filename: { type: String, default: '' },
  // 列指定取込で「1行目は見出し／データ」のどちらを選んだか。
  // マッピング画面 → 確認画面 → 確定処理まで同じ値を運ぶ（画面の説明と結果を一致させる）。
  hasHeader: { type: Boolean, default: true },
  // 表がファイルの途中から始まるファイル用。hasHeader より優先する。
  headerRow:   { type: Number, default: null },
  headerNamed: { type: Boolean, default: null },
  // 取込のあと「この読み方を保存」でレシピにする材料（列指定経路から渡る）
  recipeShape:   { type: Object, default: null },
  matchedRecipe: { type: Object, default: null },
})
const emit = defineEmits(['imported', 'close', 'mapColumns'])

// キャンセル・Escape・オーバーレイクリックが重なっても、閉じる処理は1回だけ。
// このモーダルは閉じる経路で config を一切変更しない（取込は onConfirm だけ）。
const closed = ref(false)
function requestClose() {
  if (closed.value) return
  closed.value = true
  emit('close')
}
useEscapeKey(requestClose)

const { itemCount, planCSVImport, planMappedImport, applyImportPlan, setItemPack, config } = useConfig()
// 規格から読んだ入数の候補（D-050④）。人が確かめる: 使う／使わない・数は直せる。取り込んだあとで品目へ入れる
const packOff = ref({})       // 品目 → true（使わない）
const packEdit = ref({})      // 品目 → { caseSize, innerSize }（直した値）
const packHints = computed(() => (plan.value?.packHints ?? []).map(h => {
  const e = packEdit.value[h.name] ?? {}
  if (!h.inner) { const caseSize = e.caseSize ?? h.caseSize; return { ...h, caseSize } }
  const count = e.count ?? Math.round(h.caseSize / h.inner.size), innerSize = e.innerSize ?? h.inner.size
  return { ...h, count, innerSize, caseSize: count * innerSize }
}))
function editPack(name, key, v) { packEdit.value = { ...packEdit.value, [name]: { ...(packEdit.value[name] ?? {}), [key]: Number(v) || 0 } } }
const packUnit = name => plan.value?.units?.[name] || config.units?.[name] || ''
function _applyPacks() {
  for (const h of packHints.value) {
    if (packOff.value[h.name] || !(h.caseSize > 1)) continue
    setItemPack(h.name, { lotSize: h.caseSize, ...(h.inner && h.innerSize > 0 ? { inner: { name: h.inner.name, size: h.innerSize } } : {}) })
  }
}

const mode             = ref(IMPORT_MODE_MERGE)
const aliasPolicy      = ref(null)          // null = 未選択（衝突があるうちは取込不可）
const replaceConfirmed = ref(false)
const importing        = ref(false)
const importError      = ref('')   // 取込実行時のエラー（解析エラーは preview 側）
const showDiff         = ref(false)
const showSkipped      = ref(false)
const showErrors       = ref(true)  // エラーは既定で開く（黙って除外しない）
// 小計・区分見出しらしい行を品目として取り込むか。既定は外す（黙って足さない）。
// 本当に「小計」という名前の品目がある店のために、ここから戻せる（黙って捨てもしない）。
const keepMeta         = ref(false)
// 同名・別コードの行を、名前にコードを付けて別々に登録するか。
// 帳票が品目名を印字幅で切り詰めるせいで、サイズ違いの別商品が同じ名前になる。
const splitByCode      = ref(false)
// 前に削除した品目を入れ直すか。既定は入れない（削除は取込元と別に決めたことなので黙って戻さない）
const restoreDeleted   = ref(false)

const isMapped  = computed(() => props.origin === 'mapped')
const isReplace = computed(() => mode.value === IMPORT_MODE_REPLACE)

// 取込方法を選び直したら、確認チェックとエイリアスの解決もやり直す
watch(mode, () => { replaceConfirmed.value = false; aliasPolicy.value = null })

// 解析できないファイルはここでエラーになる。計画と一緒に1つの computed で持つ。
const preview = computed(() => {
  try {
    const opts = {
      mode: mode.value,
      aliasPolicy: aliasPolicy.value ?? ALIAS_KEEP_EXISTING,
      keepMeta: keepMeta.value,
      splitByCode: splitByCode.value,
      restoreDeleted: restoreDeleted.value,
    }
    const plan = isMapped.value
      ? planMappedImport(props.csvText, props.mapping, {
          ...opts,
          hasHeader: props.hasHeader,
          ...(props.headerRow   !== null ? { headerRow: props.headerRow } : {}),
          ...(props.headerNamed !== null ? { headerNamed: props.headerNamed } : {}),
        })
      : planCSVImport(props.csvText, opts)
    return {
      plan, error: '', errorCode: '', rowErrors: [], skippedRows: [],
      unreadable: [], metaRows: [], codeCollisions: [],
    }
  } catch (err) {
    // 1行も取り込めない場合も、行番号・列・理由は出す（何が悪かったのか消さない）
    return {
      plan: null, error: err.message, errorCode: err.code ?? '',
      rowErrors: err.errors ?? [], skippedRows: err.skipped ?? [], unreadable: err.unreadable ?? [],
      metaRows: err.metaRows ?? [], codeCollisions: err.codeCollisions ?? [],
    }
  }
})

const plan      = computed(() => preview.value.plan)
const summary   = computed(() => plan.value?.summary ?? null)
const error     = computed(() => importError.value || preview.value.error)
const needsMapping = computed(() => preview.value.errorCode === IMPORT_ERROR_NO_HEADER)

// 解析に失敗したファイルは、この画面から列指定インポートへ渡せるようにする。
// 「形式を確認してください」で行き止まりにすると、推奨フォーマットに合わない
// 仕入先のCSVを取り込む手段が画面から消える（別画面のボタンを自力で探させない）。
const canMapColumns = computed(() => !!error.value && !!props.csvText)
const mapColumnsLabel = computed(() => (isMapped.value ? '列の指定をやり直す' : '列を指定して取り込む'))
function onMapColumns() {
  if (closed.value) return
  closed.value = true
  emit('mapColumns', { csvText: props.csvText, filename: props.filename })
}

const counts = computed(() => (summary.value ? summaryCounts(summary.value) : null))

const LIST_CAP = 20   // 長いリストは先頭だけ出し、残りは件数で示す
const cap = (list) => (list ?? []).slice(0, LIST_CAP)
const updatedSample   = computed(() => cap(summary.value?.updated))
const removedSample   = computed(() => cap(summary.value?.removed))
const skippedSample   = computed(() => cap(summary.value?.skipped))
const errorSample     = computed(() => cap(summary.value?.errors))
// 1件も取り込めなかったときの明細。読めない値では行を捨てなくなったので、
// ここへ来る理由は「品目名が空」などの除外が主になる。理由を出さないと直しようがない。
const failRows = computed(() => [
  ...(preview.value.rowErrors ?? []).map(e => ({ line: e.line, what: e.columnLabel, reason: e.reason })),
  ...(preview.value.skippedRows ?? []).map(sk => ({ line: sk.line, what: sk.name || '—', reason: sk.reason })),
].sort((a, b) => a.line - b.line))
const failSample = computed(() => cap(failRows.value))
const conflicts       = computed(() => summary.value?.aliasConflicts ?? [])
const conflictSample  = computed(() => cap(conflicts.value))
// 衝突の種類ごとに文言を変える（「既存を守る」と「先頭行を守る」は別の話なので混ぜない）
const CONFLICT_KIND_LABEL = {
  existing: '既存の別名',
  item:     '既存の品目名',
  file:     'ファイル内で重複',
}
const conflictKinds = computed(() => {
  const kinds = { existing: false, item: false, file: false }
  for (const c of conflicts.value) if (c.kind in kinds) kinds[c.kind] = true
  return kinds
})
// 読めなかった欄。行は入っているが、その欄だけ触っていない。
// 件数と元の値を出さないと「黙って壊さない」が守れない（捨てるのをやめた代わりに、言う）。
const unreadable      = computed(() => summary.value?.unreadable ?? preview.value.unreadable ?? [])
const unreadableSample = computed(() => cap(unreadable.value))
const columnMismatch  = computed(() => summary.value?.columnMismatch ?? [])
const metaRows        = computed(() => summary.value?.metaRows ?? preview.value.metaRows ?? [])
const metaSample      = computed(() => cap(metaRows.value))
const codeCollisions  = computed(() => summary.value?.codeCollisions ?? preview.value.codeCollisions ?? [])
const collisionSample = computed(() => cap(codeCollisions.value))
const deletedSkipped  = computed(() => summary.value?.deletedSkipped ?? [])
const truncatedNames  = computed(() => summary.value?.truncatedNames ?? [])
const categoryCodeChanges = computed(() => cap(summary.value?.categoryCodeChanges))
const axisNameChanges = computed(() => summary.value?.axisNameChanges ?? [])
const reorderCleared  = computed(() => summary.value?.reorderPointsCleared ?? [])

// エイリアス衝突が残っているうちは取り込ませない（どちらを優先するか明示させる）
const aliasUnresolved = computed(() => conflicts.value.length > 0 && aliasPolicy.value === null)

const canImport = computed(() =>
  !!plan.value && !importing.value && !aliasUnresolved.value
  && (!isReplace.value || replaceConfirmed.value)
)

async function onConfirm() {
  if (!canImport.value) return
  // 全置換だけは最後にもう一段の同意を取る（S2 の確認をこの操作にだけ残した）。
  // 追加・更新は既存品目を消さないため確認を挟まない。
  if (isReplace.value && !await confirmMasterImport(itemCount.value)) return
  importing.value   = true
  importError.value = ''
  try {
    // 適用は同期で、品目が多いと数百ms止まる。止まっている間は旗を立てても描画されない
    // ので、多いときだけ先に描いてから始める（少ないときに待たせないため）。
    // プレビューで見せたものと同じ計画をそのまま適用する
    await runBusy('取り込み中…', () => {
      const res = applyImportPlan(plan.value)
      _applyPacks()
      emit('imported', res)
    }, { paintFirst: itemCount.value >= HEAVY_ROWS })
  } catch (err) {
    importError.value = err.message
  } finally {
    importing.value = false
  }
}
</script>

<template>
  <div class="modal-overlay" @click.self="requestClose">
    <div class="modal-sheet preview-sheet" role="dialog" aria-modal="true" aria-labelledby="import-preview-title">
      <div class="sheet-handle"></div>
      <div class="sheet-title" id="import-preview-title">取込内容の確認</div>

      <p class="src-line">
        <span v-if="filename" class="src-file">{{ filename }}</span>
        <span v-if="origin === 'pdf'" class="beta-tag">PDF/Excel 読み取り（β）</span>
        <span v-if="isMapped" class="header-tag">
          {{ hasHeader ? '1行目は見出し' : '1行目からデータ' }}
        </span>
        <span class="src-now">現在の登録：{{ itemCount }}件</span>
      </p>

      <div v-if="error" class="msg error" role="alert" aria-live="assertive">
        ✗ {{ error }}
        <span v-if="needsMapping" class="msg-hint">
          列を指定して取り込み、<b>「1行目からデータ」</b>を選ぶと、1行目も品目として取り込めます。
        </span>
      </div>

      <!-- 推奨フォーマットに合わないファイルの受け皿。列を自分で指定して取り込む -->
      <button v-if="canMapColumns" class="map-columns-btn" @click="onMapColumns">
        <LineIcon name="folders" /> {{ mapColumnsLabel }}
      </button>

      <!-- 1件も取り込めなかった場合でも、行番号・列・理由は出す -->
      <div v-if="!counts && failRows.length > 0" class="detail-block">
        <div class="detail-head">取り込めなかった行（{{ failRows.length }}行）</div>
        <div class="skip-list">
          <div v-for="(e, i) in failSample" :key="i" class="skip-row">
            <span class="skip-line">{{ e.line }}行目</span>
            <span class="skip-name">{{ e.what }}</span>
            <span class="skip-reason">{{ e.reason }}</span>
          </div>
          <p v-if="failRows.length > failSample.length" class="more">ほか{{ failRows.length - failSample.length }}行</p>
        </div>
      </div>

      <template v-if="counts">
        <!-- 取込方法 -->
        <div class="mode-block">
          <div class="mode-label">取込の方法</div>
          <label class="mode-opt" :class="{ on: !isReplace }">
            <input type="radio" :value="IMPORT_MODE_MERGE" v-model="mode" />
            <span class="mode-body">
              <span class="mode-name">追加・更新（推奨）</span>
              <span class="mode-desc">
                ファイルに無い品目はそのまま残ります。同じ品目名はファイルの値で更新します。
                取込の直後にかぎり「取込前に戻す」で1回だけ戻せます。
              </span>
            </span>
          </label>
          <label class="mode-opt danger" :class="{ on: isReplace }">
            <input type="radio" :value="IMPORT_MODE_REPLACE" v-model="mode" />
            <span class="mode-body">
              <span class="mode-name">全入れ替え</span>
              <span class="mode-desc">
                現在の品目をすべて捨て、ファイルの内容だけにします。
                こちらも戻せるのは取込の直後に1回だけです。
              </span>
            </span>
          </label>
        </div>

        <!-- 件数サマリー -->
        <div class="counts">
          <div class="count-cell add">
            <span class="count-num">{{ counts.added }}</span><span class="count-label">追加</span>
          </div>
          <div class="count-cell upd">
            <span class="count-num">{{ counts.updated }}</span><span class="count-label">更新</span>
          </div>
          <div class="count-cell same">
            <span class="count-num">{{ counts.unchanged }}</span><span class="count-label">変更なし</span>
          </div>
          <div class="count-cell skip">
            <span class="count-num">{{ counts.skipped }}</span><span class="count-label">除外</span>
          </div>
          <div class="count-cell err">
            <span class="count-num">{{ counts.errors }}</span><span class="count-label">エラー</span>
          </div>
          <div v-if="counts.unreadable" class="count-cell warnc">
            <span class="count-num">{{ counts.unreadable }}</span><span class="count-label">読めず</span>
          </div>
          <div v-if="isReplace" class="count-cell del">
            <span class="count-num">{{ counts.removed }}</span><span class="count-label">削除</span>
          </div>
        </div>
        <p class="total-line">取込後の登録品目は <b>{{ counts.total }}件</b> になります。</p>

        <!-- エイリアスの取り合い。どちらを優先するか選ぶまで取り込めない -->
        <div v-if="conflicts.length" class="warn alias-warn">
          <p class="warn-title">エイリアスが{{ conflicts.length }}件ぶつかっています</p>
          <p class="warn-body">
            同じ別名を複数の品目が使おうとしています。どちらを優先するか選んでください。
            <span v-if="conflictKinds.file">ファイルの中で取り合っている別名も含みます。</span>
          </p>
          <ul class="conflict-list">
            <li v-for="(c, i) in conflictSample" :key="i">
              <b>{{ c.alias }}</b>
              <span class="conflict-line">{{ c.line }}行目</span>
              <span class="conflict-kind">{{ CONFLICT_KIND_LABEL[c.kind] ?? '' }}</span>
              <span class="conflict-move">{{ c.from }} → {{ c.to }}</span>
            </li>
            <li v-if="conflicts.length > conflictSample.length" class="more">
              ほか{{ conflicts.length - conflictSample.length }}件
            </li>
          </ul>
          <label class="alias-opt">
            <input type="radio" :value="ALIAS_KEEP_EXISTING" v-model="aliasPolicy" />
            {{ conflictKinds.file && !conflictKinds.existing && !conflictKinds.item
               ? '先に出てきた行を優先する（ファイルの先頭側の品目が別名を持つ）'
               : '今のままにする（既存の割り当て・ファイルの先頭行を保持する）' }}
          </label>
          <label class="alias-opt">
            <input type="radio" :value="ALIAS_TAKEOVER" v-model="aliasPolicy" />
            ファイルの指定を優先する（別名をあとの行の品目へ付け替える）
          </label>
        </div>

        <!-- 前に削除した品目。既定で入れず、ここで選び直せる（User決定 2026-10-07） -->
        <div v-if="deletedSkipped.length || restoreDeleted" class="warn unread-warn deleted-warn">
          <p class="warn-title">
            {{ restoreDeleted ? '前に削除した品目も入れます' : `前に削除した品目が${deletedSkipped.length}件あるので、入れません` }}
          </p>
          <ul v-if="!restoreDeleted" class="name-list">
            <li v-for="n in deletedSkipped.slice(0, 8)" :key="n">{{ n }}</li>
            <li v-if="deletedSkipped.length > 8" class="more">ほか{{ deletedSkipped.length - 8 }}件</li>
          </ul>
          <label class="meta-opt">
            <input type="checkbox" v-model="restoreDeleted" />
            前に削除した品目も入れる
          </label>
        </div>

        <!-- 同名・別コード。「重複」に混ぜると、別商品が消えたことに気づけない -->
        <div v-if="codeCollisions.length || splitByCode" class="warn unread-warn">
          <p class="warn-title">
            {{ splitByCode
               ? '同じ名前・違うコードの品目に、コードを付けて別々に登録します'
               : `${codeCollisions.length}行が同じ名前・違う商品コードでした` }}
          </p>
          <p class="warn-body">
            帳票が品目名を途中で切って印字していると、サイズ違いの別商品が同じ名前になります。
            コードが違うので別の商品の可能性が高く、1件にまとめると棚卸の数が合わなくなります。
          </p>
          <ul v-if="!splitByCode" class="name-list">
            <li v-for="(c, i) in collisionSample" :key="i">
              {{ c.line }}行目: {{ c.name }}（コード {{ c.code }}）
            </li>
            <li v-if="codeCollisions.length > collisionSample.length" class="more">
              ほか{{ codeCollisions.length - collisionSample.length }}行
            </li>
          </ul>
          <label class="meta-opt">
            <input type="checkbox" v-model="splitByCode" />
            コードを名前に付けて、別々の品目として登録する
          </label>
        </div>

        <!-- 品目に見えない行。既定で外し、理由を出して1タップで戻せるようにする -->
        <div v-if="metaRows.length || keepMeta" class="warn unread-warn">
          <p class="warn-title">
            {{ keepMeta ? '小計・見出しらしい行も取り込みます' : `${metaRows.length}行を品目ではないと判断して外しました` }}
          </p>
          <p class="warn-body">
            小計・合計・【野菜】のような区分の見出しは、そのまま入れると単価つきの品目として
            品目に残ります。本当に品目ならここで戻せます。
          </p>
          <ul v-if="!keepMeta" class="name-list">
            <li v-for="(m, i) in metaSample" :key="i">{{ m.line }}行目: {{ m.name }}（{{ m.reason }}）</li>
            <li v-if="metaRows.length > metaSample.length" class="more">
              ほか{{ metaRows.length - metaSample.length }}行
            </li>
          </ul>
          <label class="meta-opt">
            <input type="checkbox" v-model="keepMeta" />
            これらも品目として取り込む
          </label>
        </div>

        <!-- 読めなかった欄。行は取り込むが、その欄は変えていない -->
        <div v-if="unreadable.length" class="warn unread-warn">
          <p class="warn-title">{{ unreadable.length }}件の値が読めませんでした</p>
          <p class="warn-body">
            その行は取り込みます。<b>読めなかった欄だけ</b>を変更せずに残します
            （新しい品目なら、その欄は空のままになります）。
          </p>
          <ul class="name-list">
            <li v-for="(u, i) in unreadableSample" :key="i">
              {{ u.line }}行目<span v-if="u.name">・{{ u.name }}</span>：{{ u.reason }}
            </li>
            <li v-if="unreadable.length > unreadableSample.length" class="more">
              ほか{{ unreadable.length - unreadableSample.length }}件
            </li>
          </ul>
        </div>

        <!-- 列数がヘッダと違う行。読めた列だけ使っている -->
        <div v-if="columnMismatch.length" class="warn unread-warn">
          <p class="warn-title">{{ columnMismatch.length }}行は列数がヘッダと違います</p>
          <p class="warn-body">読めた列だけを使って取り込みます（前置きや区切りの行はここに出ます）。</p>
          <ul class="name-list">
            <li v-for="(c, i) in columnMismatch.slice(0, 5)" :key="i">{{ c.line }}行目: {{ c.value }}</li>
            <li v-if="columnMismatch.length > 5" class="more">ほか{{ columnMismatch.length - 5 }}行</li>
          </ul>
        </div>

        <!-- 品目名の切り詰め -->
        <div v-if="truncatedNames.length" class="warn limit-warn">
          <p class="warn-title">{{ truncatedNames.length }}件の品目名を{{ truncatedNames[0].after.length }}文字に切り詰めます</p>
          <ul class="name-list">
            <li v-for="(t, i) in truncatedNames.slice(0, 5)" :key="i">{{ t.line }}行目: {{ t.after }}…</li>
          </ul>
        </div>

        <!-- 分類コード（カテゴリ単位なので品目の差分には出ない） -->
        <div v-if="categoryCodeChanges.length" class="detail-block">
          <div class="detail-head">分類コードの変更（{{ summary.categoryCodeChanges.length }}件）</div>
          <div class="diff-list">
            <div v-for="(c, i) in categoryCodeChanges" :key="i" class="diff-row">
              <span class="diff-field">{{ c.category }}</span>
              <span class="diff-before">{{ c.before ?? '（なし）' }}</span>
              <span class="diff-arrow">→</span>
              <span class="diff-after">{{ c.after ?? '（なし）' }}</span>
            </div>
          </div>
        </div>

        <!-- 並び替え軸の名前をファイルの列名から採用する場合 -->
        <div v-if="axisNameChanges.length" class="detail-block">
          <div class="detail-head">並び替え軸の名前をファイルから設定します</div>
          <div class="diff-list">
            <div v-for="c in axisNameChanges" :key="c.index" class="diff-row">
              <span class="diff-field">並び替え{{ c.index === 0 ? '①' : '②' }}</span>
              <span class="diff-before">（未設定）</span>
              <span class="diff-arrow">→</span>
              <span class="diff-after">{{ c.after }}</span>
            </div>
          </div>
        </div>

        <!-- このアプリの品目リスト（非表示の列あり）から: 非表示を置き直す（2026-10-17） -->
        <p v-if="summary.hiddenChanges && (summary.hiddenChanges.hide || summary.hiddenChanges.unhide)" class="policy-note">
          「非表示」の列のとおりに、<template v-if="summary.hiddenChanges.hide"><b>{{ summary.hiddenChanges.hide }}品目を非表示</b></template><template v-if="summary.hiddenChanges.hide && summary.hiddenChanges.unhide">・</template><template v-if="summary.hiddenChanges.unhide"><b>{{ summary.hiddenChanges.unhide }}品目を表示</b></template>にします。
        </p>

        <!-- 発注点をどう扱うか。実装（列の有無で決まる）と同じ文言にする -->
        <p class="policy-note">
          <template v-if="summary.reorderPointsFromFile">
            このファイルには<b>発注点の列</b>があります。値のある行は更新し、
            <b>空欄の行は発注点を解除します</b>（{{ reorderCleared.length }}件が解除対象）。
          </template>
          <template v-else>
            このファイルには発注点の列がないため、<b>今の発注点はそのまま残ります</b>。
          </template>
        </p>

        <!-- 全入れ替えの警告と確認 -->
        <div v-if="isReplace" class="warn danger-warn">
          <p class="warn-title"><LineIcon name="alert" /> {{ counts.removed }}件の品目が削除されます</p>
          <p class="warn-body">
            単価・別名・分類など、削除される品目に紐づく設定も一緒に消えます。
            取込の直後にかぎり「取込前に戻す」で1回だけ戻せますが、この端末のメモリ上だけの退避です。
            画面を再読み込みしたり、品目を他の操作で変更したりすると戻せなくなります。
            <span v-if="counts.removed > 0">先に「データの書き出し › 品目」でバックアップを取ることをおすすめします。</span>
          </p>
          <ul v-if="removedSample.length" class="name-list">
            <li v-for="n in removedSample" :key="n">{{ n }}</li>
            <li v-if="counts.removed > removedSample.length" class="more">ほか{{ counts.removed - removedSample.length }}件</li>
          </ul>
          <label class="confirm-check">
            <input type="checkbox" v-model="replaceConfirmed" />
            上記を理解したうえで全入れ替えする
          </label>
        </div>

        <!-- Free 上限による切り捨て -->
        <div v-if="counts.truncated > 0" class="warn limit-warn">
          <p class="warn-title">無料プランの上限（{{ FREE_ITEM_LIMIT }}品目）を超えています</p>
          <p class="warn-body">
            {{ counts.truncated }}件は取り込まれません。取込後も既存の品目は削除されません。
          </p>
        </div>
        <p v-else-if="limitsEnforced()" class="limit-note">
          無料プランは{{ FREE_ITEM_LIMIT }}品目まで登録できます（取込後 {{ counts.total }}/{{ FREE_ITEM_LIMIT }}件）。
        </p>

        <!-- 更新される品目の差分 -->
        <div v-if="counts.updated > 0" class="detail-block">
          <button class="detail-toggle" @click="showDiff = !showDiff">
            {{ showDiff ? '▲' : '▼' }} 更新される品目の変更内容（{{ counts.updated }}件）
          </button>
          <div v-if="showDiff" class="diff-list">
            <div v-for="u in updatedSample" :key="u.name" class="diff-item">
              <div class="diff-name">{{ u.name }}</div>
              <div v-for="(c, i) in u.changes" :key="i" class="diff-row">
                <span class="diff-field">{{ c.field }}</span>
                <span class="diff-before">{{ c.before || '（なし）' }}</span>
                <span class="diff-arrow">→</span>
                <span class="diff-after">{{ c.after || '（なし）' }}</span>
              </div>
            </div>
            <p v-if="counts.updated > updatedSample.length" class="more">
              ほか{{ counts.updated - updatedSample.length }}件
            </p>
          </div>
        </div>

        <!-- 取り込めなかった行（数値が読めない・列数が合わない等）。既定で開く -->
        <div v-if="counts.errors > 0" class="detail-block">
          <button class="detail-toggle err-toggle" @click="showErrors = !showErrors">
            {{ showErrors ? '▲' : '▼' }} 取り込めなかった行（{{ counts.errors }}行）
          </button>
          <div v-if="showErrors" class="skip-list" role="alert" aria-live="polite">
            <div v-for="(e, i) in errorSample" :key="i" class="skip-row">
              <span class="skip-line">{{ e.line }}行目</span>
              <span class="skip-name">{{ e.columnLabel }}{{ e.name ? `（${e.name}）` : '' }}</span>
              <span class="skip-reason">{{ e.reason }}</span>
            </div>
            <p v-if="counts.errors > errorSample.length" class="more">
              ほか{{ counts.errors - errorSample.length }}行
            </p>
          </div>
        </div>

        <!-- 除外された行 -->
        <div v-if="counts.skipped > 0" class="detail-block">
          <button class="detail-toggle" @click="showSkipped = !showSkipped">
            {{ showSkipped ? '▲' : '▼' }} 除外された行（{{ counts.skipped }}行）
          </button>
          <div v-if="showSkipped" class="skip-list">
            <div v-for="(s, i) in skippedSample" :key="i" class="skip-row">
              <span class="skip-line">{{ s.line }}行目</span>
              <span class="skip-name">{{ s.name || '—' }}</span>
              <span class="skip-reason">{{ s.reason }}</span>
            </div>
            <p v-if="counts.skipped > skippedSample.length" class="more">
              ほか{{ counts.skipped - skippedSample.length }}行
            </p>
          </div>
        </div>
      </template>

      <!-- 規格から読んだ入数（D-050④）: 候補として出し、人が確かめる -->
      <section v-if="packHints.length" class="pk-sec" aria-label="規格から読んだ入数">
        <h3>規格から入数を読み取りました（{{ packHints.length }}品目）</h3>
        <p class="pk-note">合っていれば、そのまま取り込みます。違うものは数を直すか、「使わない」にしてください。読めなかった品目は、在庫の画面でケースで入れるときに訊きます。</p>
        <div v-for="h in packHints" :key="h.name" :class="['pk-row', { off: packOff[h.name] }]">
          <div class="pk-h"><b>{{ h.name }}</b><small>規格「{{ h.text }}」</small></div>
          <div class="pk-v">
            1ケース ＝
            <template v-if="h.inner">
              <input type="number" min="1" :value="h.count" :aria-label="`${h.name}の1ケースの${h.inner.name}の数`" @input="e => editPack(h.name, 'count', e.target.value)" />{{ h.inner.name }} ×
              <input type="number" min="1" :value="h.innerSize" :aria-label="`${h.name}の1${h.inner.name}の数`" @input="e => editPack(h.name, 'innerSize', e.target.value)" /> ＝
              <b>{{ h.caseSize }}</b>{{ packUnit(h.name) }}
            </template>
            <template v-else><input type="number" min="2" :value="h.caseSize" :aria-label="`${h.name}のケース入数`" @input="e => editPack(h.name, 'caseSize', e.target.value)" />{{ packUnit(h.name) }}</template>
            <button type="button" class="pk-off" :aria-pressed="!!packOff[h.name]" @click="packOff = { ...packOff, [h.name]: !packOff[h.name] }">{{ packOff[h.name] ? '使う' : '使わない' }}</button>
          </div>
        </div>
      </section>

      <p v-if="aliasUnresolved" class="blocked-note" role="status">
        エイリアスの扱いを選ぶと取り込めます。
      </p>
      <div class="actions">
        <button class="btn btn-secondary" @click="requestClose">キャンセル</button>
        <button class="btn btn-primary" :class="{ danger: isReplace }" :disabled="!canImport" @click="onConfirm">
          <LoadingSpinner v-if="importing" size="sm" inline label="取り込み中" />
          <span>{{ importing ? '取り込み中…' : (isReplace ? '全入れ替えする' : '取り込む') }}</span>
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.preview-sheet { max-height: 88vh; overflow-y: auto; }

.src-line { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; font-size: 12px; color: #4c6a72; margin: 0 0 12px; }
.src-file { font-weight: 700; color: #1f3d45; word-break: break-all; }
.src-now  { margin-left: auto; }
.beta-tag { border: 1px solid #fde68a; background: #fffbeb; color: #b45309; border-radius: 6px; padding: 2px 7px; font-size: 11px; font-weight: 800; }

.msg { padding: 10px 14px; border-radius: 10px; font-size: 14px; font-weight: 600; margin-bottom: 12px; }
.msg.error { background: #fef2f2; color: var(--danger, #dc2626); }

.mode-block { margin-bottom: 14px; }
.mode-label { font-size: 12px; font-weight: 800; color: #587076; margin-bottom: 6px; }
.mode-opt {
  display: flex; align-items: flex-start; gap: 10px;
  border: 1.5px solid #d6e6ea; border-radius: 10px;
  padding: 10px 12px; margin-bottom: 8px; cursor: pointer;
}
.mode-opt.on        { border-color: var(--primary, #0e7490); background: var(--primary-weak, #ecfeff); }
.mode-opt.danger.on { border-color: #dc2626; background: #fef2f2; }
.mode-opt input { margin-top: 3px; width: 16px; height: 16px; flex-shrink: 0; }
.mode-body { display: flex; flex-direction: column; gap: 2px; }
.mode-name { font-size: 14px; font-weight: 800; color: #1f3d45; }
.mode-desc { font-size: 12px; color: #4c6a72; line-height: 1.5; }

.counts { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 8px; }
.count-cell {
  flex: 1 1 68px; display: flex; flex-direction: column; align-items: center; gap: 2px;
  border: 1px solid #d6e6ea; border-radius: 10px; padding: 8px 4px; background: #fff;
}
.count-num   { font-size: 20px; font-weight: 800; line-height: 1; }
.count-label { font-size: 11px; font-weight: 700; color: #587076; }
.count-cell.add  .count-num { color: #16a34a; }
.count-cell.upd  .count-num { color: var(--primary, #0e7490); }
.count-cell.same .count-num { color: #587076; }
.count-cell.skip .count-num { color: #b45309; }
.count-cell.err  .count-num { color: #dc2626; }
.count-cell.del  .count-num { color: #dc2626; }
.count-cell.warnc .count-num { color: #b45309; }

.total-line { font-size: 13px; color: #3d5a62; margin: 0 0 12px; }

.warn { border-radius: 10px; padding: 10px 12px; margin-bottom: 12px; }
.warn-title { font-size: 13px; font-weight: 800; margin: 0 0 4px; }
.warn-body  { font-size: 12px; line-height: 1.6; margin: 0; }
.danger-warn { background: #fef2f2; border: 1px solid #fecaca; }
.danger-warn .warn-title { color: #dc2626; }
.danger-warn .warn-body  { color: #7f1d1d; }
/* 読めなかった欄・列数違い。行は入っているので危険色ではなく注意色にする */
.unread-warn { background: #fffbeb; border: 1px solid #fde68a; }
.unread-warn .warn-title { color: #b45309; }
.unread-warn .warn-body  { color: #78350f; }
.unread-warn .name-list  { color: #78350f; }
.meta-opt { display: flex; align-items: center; gap: 7px; margin-top: 9px; font-size: 12px;
  font-weight: 700; color: #78350f; cursor: pointer; }
.meta-opt input { width: 16px; height: 16px; }
.limit-warn { background: #fffbeb; border: 1px solid #fde68a; }
.limit-warn .warn-title { color: #b45309; }
.limit-warn .warn-body  { color: #78350f; }
.limit-note { font-size: 12px; color: #587076; margin: 0 0 12px; }
.alias-warn { background: #fffbeb; border: 1px solid #fde68a; }
.alias-warn .warn-title { color: #b45309; }
.alias-warn .warn-body  { color: #78350f; }
.conflict-list { margin: 8px 0; padding-left: 18px; font-size: 12px; color: #78350f; line-height: 1.7; }
.conflict-list .more { list-style: none; margin-left: -18px; color: #587076; }
.conflict-line { color: #b45309; font-weight: 800; margin-left: 6px; }
.conflict-kind { color: #92400e; font-size: 11px; margin-left: 6px; }
.header-tag { border: 1px solid #bfd6dc; border-radius: 6px; padding: 2px 7px; font-size: 11px; font-weight: 700; color: #3d5a62; }
.conflict-move { color: #3d5a62; margin-left: 6px; }
.alias-opt {
  display: flex; align-items: flex-start; gap: 8px;
  font-size: 13px; font-weight: 700; color: #78350f;
  margin-top: 6px; cursor: pointer; line-height: 1.5;
}
.alias-opt input { width: 16px; height: 16px; margin-top: 2px; flex-shrink: 0; }
.policy-note { font-size: 12px; color: #3d5a62; line-height: 1.6; margin: 0 0 12px; }
.detail-head {
  border: 1px solid #d6e6ea; border-radius: 10px 10px 0 0;
  background: #f6fafb; color: #3d5a62; font-size: 13px; font-weight: 700; padding: 9px 12px;
}
.msg-hint { display: block; font-weight: 600; font-size: 12px; margin-top: 4px; line-height: 1.6; }

/* 解析に失敗したときの受け皿。エラーの直下に置き、次の操作をこの画面で完結させる */
.map-columns-btn {
  width: 100%; margin-bottom: 12px; padding: 12px;
  border: 1.5px solid #a5f3fc; border-radius: 10px;
  background: #ecfeff; color: #155e75;
  font-size: 14px; font-weight: 800; cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}
.map-columns-btn:active { background: #cffafe; }
.blocked-note { font-size: 12px; color: #b45309; font-weight: 700; margin: 0 0 8px; }
.err-toggle { border-color: #fecaca; background: #fef2f2; color: #b91c1c; }

.name-list { margin: 8px 0 0; padding-left: 18px; font-size: 12px; color: #7f1d1d; line-height: 1.6; }
.name-list .more { list-style: none; margin-left: -18px; color: #587076; }

.confirm-check {
  display: flex; align-items: center; gap: 8px;
  font-size: 13px; font-weight: 700; color: #7f1d1d;
  margin-top: 10px; cursor: pointer;
}
.confirm-check input { width: 16px; height: 16px; }

.detail-block { margin-bottom: 12px; }
.detail-toggle {
  width: 100%; text-align: left; border: 1px solid #d6e6ea; border-radius: 10px;
  background: #f6fafb; color: #3d5a62; font-size: 13px; font-weight: 700;
  padding: 9px 12px; cursor: pointer;
}

.diff-list, .skip-list { border: 1px solid #d6e6ea; border-top: none; border-radius: 0 0 10px 10px; padding: 8px 12px; }
.diff-item { padding: 6px 0; border-bottom: 1px solid #edf5f7; }
.diff-item:last-child { border-bottom: none; }
.diff-name { font-size: 13px; font-weight: 800; color: #1f3d45; margin-bottom: 3px; }
.diff-row { display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px; font-size: 12px; line-height: 1.7; }
.diff-field  { color: #587076; min-width: 68px; }
.diff-before { color: #587076; text-decoration: line-through; }
.diff-arrow  { color: #bfd6dc; }
.diff-after  { color: var(--primary, #0e7490); font-weight: 700; }

.skip-row { display: flex; flex-wrap: wrap; gap: 8px; font-size: 12px; padding: 5px 0; border-bottom: 1px solid #edf5f7; }
.skip-row:last-child { border-bottom: none; }
.skip-line   { color: #b45309; font-weight: 800; min-width: 56px; }
.skip-name   { color: #1f3d45; flex: 1; min-width: 0; word-break: break-all; }
.skip-reason { color: #587076; }

.more { font-size: 12px; color: #587076; margin: 6px 0 0; }

.actions { display: flex; gap: 10px; margin-top: 6px; }
.btn { flex: 1; border: none; border-radius: 10px; padding: 12px; font-size: 14px; font-weight: 800; cursor: pointer; }
.btn-secondary { background: #edf5f7; color: #3d5a62; }
.btn-primary   { background: var(--btn-bg); color: var(--btn-fg); }
.btn-primary.danger { background: #dc2626; }
.btn-primary:disabled { background: #bfd6dc; cursor: not-allowed; }
.pk-sec { display: grid; gap: 8px; margin: 12px 0; padding: 12px; border-radius: 14px; background: #f1f8fa; border: 1px solid #cde3e9; }
.pk-sec h3 { margin: 0; font-size: 14px; font-weight: 900; color: #12303a; }
.pk-note { margin: 0; font-size: 12px; color: #4c6a72; line-height: 1.6; }
.pk-row { display: grid; gap: 4px; padding: 8px 10px; border-radius: 10px; background: #fff; border: 1px solid #d6e6ea; }
.pk-row.off { opacity: .5; }
.pk-h { display: flex; align-items: baseline; gap: 8px; } .pk-h b { font-size: 13.5px; } .pk-h small { font-size: 11px; color: #94a3b8; }
.pk-v { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; font-size: 13px; font-weight: 800; color: #0e7490; }
.pk-v input { width: 56px; min-height: 32px; border: 1.5px solid #cbd5e1; border-radius: 8px; padding: 0 6px; font: inherit; text-align: right; }
.pk-off { margin-left: auto; border: 1.5px solid #d6e6ea; border-radius: 8px; background: #fff; padding: 4px 10px; font: inherit; font-size: 12px; font-weight: 800; color: #4c6a72; cursor: pointer; }
</style>
