<script setup lang="ts">
/**
 * 品目リストの取込確認のうち、ファイルの行についての警告。
 * 前に削除した品目・同名で別コードの行・品目に見えない行は、既定で外して理由を出し、
 * ここから戻せる（黙って足さない・黙って捨てない）。読めない欄・列数の違い・名前の切り詰めは知らせるだけ。
 */
import { computed } from 'vue'
import { cap } from '../composables/useItemImportPreview.js'
import type { ImportCodeCollision, ImportIssue, ImportSkip, ParsedImport } from '../utils/itemImportParse.js'

const props = defineProps<{
  deletedSkipped: readonly string[]
  codeCollisions: readonly ImportCodeCollision[]
  metaRows: readonly ImportSkip[]
  unreadable: readonly ImportIssue[]
  columnMismatch: ParsedImport['columnMismatch']
  truncatedNames: ParsedImport['truncatedNames']
}>()
const restoreDeleted = defineModel<boolean>('restoreDeleted', { required: true })
const splitByCode    = defineModel<boolean>('splitByCode', { required: true })
const keepMeta       = defineModel<boolean>('keepMeta', { required: true })

const collisionSample  = computed(() => cap(props.codeCollisions))
const metaSample       = computed(() => cap(props.metaRows))
const unreadableSample = computed(() => cap(props.unreadable))
</script>

<template>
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
    <p class="warn-title">{{ truncatedNames.length }}件の品目名を{{ truncatedNames[0]?.after.length }}文字に切り詰めます</p>
    <ul class="name-list">
      <li v-for="(t, i) in truncatedNames.slice(0, 5)" :key="i">{{ t.line }}行目: {{ t.after }}…</li>
    </ul>
  </div>
</template>

<style scoped>
.warn { border-radius: 10px; padding: 10px 12px; margin-bottom: 12px; }
.warn-title { font-size: 13px; font-weight: 800; margin: 0 0 4px; }
.warn-body  { font-size: 12px; line-height: 1.6; margin: 0; }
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
.name-list { margin: 8px 0 0; padding-left: 18px; font-size: 12px; color: #7f1d1d; line-height: 1.6; }
.name-list .more { list-style: none; margin-left: -18px; color: #587076; }
.more { font-size: 12px; color: #587076; margin: 6px 0 0; }
</style>
