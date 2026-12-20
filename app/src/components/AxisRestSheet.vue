<script setup lang="ts">
// まだ分けていない品目を「その他」へまとめる（数えていない品目は非表示も選べる）。
// REF-001 で AxisAssignFocus から分けた。処理は composables/useAxisCountOrder.ts。
import LineIcon from './LineIcon.vue'
import { REST_GROUP } from '../composables/useAxisCountOrder.js'

defineProps<{
  /** まだ分けていない品目の数 */
  count: number
  /** そのうち直近3回数えていない品目の数 */
  unused: number
  /** 処理中の文言（空でなければ押せない） */
  busy: string
  hasRestGroup: boolean
}>()
const emit = defineEmits<{ apply: [hideUnused: boolean], close: [] }>()
</script>

<template>
  <div class="af-dialog-bg af-rest-bg pt-fade" @click.self="emit('close')">
    <div class="af-rest" role="dialog" aria-modal="true" aria-label="まだ分けていない品目をまとめる">
      <div class="af-dialog-title">まだ分けていない {{ count }}品目</div>
      <p class="af-rest-p">今は扱っていない品目が混ざっていても、ここでまとめれば分け終えられます。あとから1つずつ別の場所へ移せます。</p>
      <button type="button" class="af-rest-opt pri" :disabled="!!busy" @click="emit('apply', false)">
        <b><LineIcon name="box" /> 「{{ REST_GROUP }}」にまとめる（{{ count }}品目）</b>
        <small>数える品目のまま、棚卸の一覧の最後にまとまります<template v-if="!hasRestGroup">。「{{ REST_GROUP }}」の場所を作ります</template></small>
      </button>
      <button v-if="unused" type="button" class="af-rest-opt" :disabled="!!busy" @click="emit('apply', true)">
        <b><LineIcon name="eye-off" /> 直近3回数えていない {{ unused }}品目は非表示にする</b>
        <small>棚卸にも出なくなります<template v-if="count > unused">。残り{{ count - unused }}品目は「{{ REST_GROUP }}」へ</template></small>
      </button>
      <button type="button" class="af-rest-cancel" :disabled="!!busy" @click="emit('close')">やめる</button>
    </div>
  </div>
</template>

<style scoped>
.af-dialog-bg { position: fixed; inset: 0; z-index: 70; background: rgba(15,23,42,0.45); display: flex; align-items: center; justify-content: center; padding: 22px; }
.af-dialog-title { font-size: 15px; font-weight: 800; color: #12303a; }
.af-dialog-bg.af-rest-bg { align-items: flex-end; padding: 0; }
.af-rest-cancel { min-height: 42px; border: 1px solid #d6e6ea; background: #fff; color: #4c6a72; border-radius: 11px; font-size: 13.5px; font-weight: 700; cursor: pointer; }
.af-rest { width: 100%; max-width: 520px; background: #fff; border-radius: 18px 18px 0 0; padding: 16px 16px calc(16px + env(safe-area-inset-bottom)); display: grid; gap: 10px; }
.af-rest-p { margin: 0; font-size: 12.5px; color: #4c6a72; line-height: 1.6; }
.af-rest-opt { display: grid; gap: 3px; text-align: left; border: 1.5px solid #d6e6ea; background: #fff; border-radius: 12px; padding: 10px 12px; font: inherit; color: #12303a; cursor: pointer; }
.af-rest-opt b { font-size: 14px; }
.af-rest-opt small { font-size: 11.5px; color: #4c6a72; line-height: 1.5; }
.af-rest-opt.pri { border-color: #22d3ee; background: #ecfeff; }
.af-rest-opt:disabled, .af-rest-cancel:disabled { opacity: .5; cursor: default; }
</style>
