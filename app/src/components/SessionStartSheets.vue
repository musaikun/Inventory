<script setup lang="ts">
/**
 * 棚卸・発注の開始シートと破棄の確認（SessionListPage から分けた）。中身を出すだけで、動きは親が持つ（押したら emit）。
 * 確認はブラウザの confirm ではなく下から出るシートで訊く（OK/キャンセルの意味が読みにくかった・User 2026-09-30）
 */
import LineIcon from './LineIcon.vue'
import { startedLabel } from '../utils/sessionDay'
import type { SessionRow } from '../utils/sessionDay'

defineProps<{
  /** null | 'stock' | 'order' | { discard: セッション } */
  sheet: unknown
  /** 同じ日の2回目のとき、今日の棚卸 */
  sameDay: SessionRow | null
  activeSession: SessionRow | null
  activeOrderSession: SessionRow | null
  discardTarget: SessionRow | null
  discardKind: string
  hasOwnList: boolean
  lastStock: string | null
  itemCount: number
  reorderCount: number
  todaySchedules: readonly string[]
  startingKind: string | null
  restoringId: string | null
  deletingId: string | null
  discardedStock: readonly SessionRow[]
  discardedOrder: readonly SessionRow[]
  error: string
  /** 入力済みの品目の数（ルームが開いていればルームの数） */
  countOf: (s: SessionRow | null) => number
  /** 破棄して元に戻せる残り時間 */
  discardRemain: (d: SessionRow) => string
}>()
const emit = defineEmits<{
  close: []
  resume: [s: SessionRow | null]
  resumeSameDay: []
  startStock: [opts: { room?: boolean, force?: boolean }]
  startStockEmpty: []
  pickItemFile: []
  startOrder: [opts: { room?: boolean }]
  restore: [d: SessionRow]
  confirmDiscard: []
}>()
</script>

<template>
  <!-- ── 棚卸の開始シート ── -->
  <div v-if="sheet === 'stock'" class="sh-bg pt-fade" @click.self="emit('close')">
    <div class="sh pt-sheet" role="dialog" aria-modal="true" aria-label="棚卸を始める">
      <div class="sh-handle"></div>
      <!-- 中断中の棚卸がある：新しく始めずに再開を勧める（同時に1つ） -->
      <template v-if="activeSession">
        <div class="sh-t">中断中の棚卸があります</div>
        <div class="sh-s">{{ startedLabel(activeSession.startedAt) }} 開始 ・ {{ countOf(activeSession) }}品目入力済み</div>
        <button class="bb stock" type="button" @click="emit('resume', activeSession)"><LineIcon name="play" /><span>続きから再開</span></button>
        <div class="note">やめる場合は、棚卸の画面のごみ箱から破棄できます（始めた人と管理者だけ）。</div>
      </template>
      <!-- 同じ日の2回目 -->
      <template v-else-if="sameDay">
        <div class="sh-t">今日はもう棚卸をしています</div>
        <div class="sh-s">{{ startedLabel(sameDay.startedAt) }} 開始 ・ 完了済み</div>
        <div class="note blue">たいていは続きか数え直しです。続きから開くと、数量・変更履歴・時間がそのまま残ります。</div>
        <button class="bb stock" type="button" @click="emit('resumeSameDay')"><LineIcon name="undo" /><span>続きから開く<small>今日の棚卸を直す</small></span></button>
        <button class="bb" type="button" :disabled="startingKind === 'stock'" @click="emit('startStock', { force: true })"><LineIcon name="plus" /><span>{{ startingKind === 'stock' ? '始めています…' : '別の棚卸として新しく始める' }}<small>本当に2回数える日だけ</small></span></button>
      </template>
      <template v-else>
        <!-- 品目がまだ無い（サンプルのまま） -->
        <template v-if="!hasOwnList">
          <div class="sh-t">品目がまだありません</div>
          <div class="sh-s">数えながら、その場で品目を登録できます。</div>
          <button class="bb stock" type="button" :disabled="startingKind === 'stock'" @click="emit('startStockEmpty')"><LineIcon name="users" /><span>{{ startingKind === 'stock' ? '始めています…' : '数えながら登録して始める' }}</span></button>
          <button class="bb" type="button" @click="emit('close'); emit('pickItemFile')"><LineIcon name="file" tone /><span>ファイルから品目を取り込む</span></button>
        </template>
        <template v-else>
          <div class="sh-t">棚卸を始める</div>
          <div class="sh-s">数えた数が、今の在庫として確定します。</div>
          <div class="info"><div>前回<b>{{ lastStock || 'まだありません' }}</b></div><div>数える品目<b>{{ itemCount }}</b></div></div>
          <button class="bb stock" type="button" :disabled="startingKind === 'stock'" @click="emit('startStock', {})"><LineIcon name="user" /><span>{{ startingKind === 'stock' ? '始めています…' : 'ひとりで始める' }}<small>この端末だけで数える</small></span></button>
          <button class="bb stock-soft" type="button" :disabled="startingKind === 'stock'" @click="emit('startStock', { room: true })"><LineIcon name="users" tone /><span>招待して始める<small>QRを出して、スタッフのスマホをつなぐ</small></span></button>
        </template>
        <!-- 破棄して24時間以内の棚卸は、ここから元に戻して続きから始める（ホームの上に帯を出さない・User決定 2026-10-04） -->
        <button
          v-for="d in discardedStock" :key="d.id" class="bb restore" type="button"
          :disabled="restoringId === d.id" @click="emit('restore', d)"
        ><LineIcon name="undo" /><span>{{ restoringId === d.id ? '戻しています…' : `破棄した棚卸を元に戻して始める（${discardRemain(d)}）` }}<small>{{ d.itemCount }}品目 ・ {{ startedLabel(d.startedAt) }} 開始</small></span></button>
      </template>
      <div v-if="error" class="home-err">{{ error }}</div>
    </div>
  </div>

  <!-- ── 発注の開始シート ── -->
  <div v-if="sheet === 'order'" class="sh-bg pt-fade" @click.self="emit('close')">
    <div class="sh pt-sheet" role="dialog" aria-modal="true" aria-label="発注を始める">
      <div class="sh-handle"></div>
      <template v-if="activeOrderSession">
        <div class="sh-t">中断中の発注があります</div>
        <div class="sh-s">{{ startedLabel(activeOrderSession.startedAt) }} 開始 ・ {{ countOf(activeOrderSession) }}品目</div>
        <button class="bb order" type="button" @click="emit('resume', activeOrderSession)"><LineIcon name="play" /><span>続きから再開</span></button>
        <div class="note">やめる場合は、発注の画面のごみ箱から破棄できます（始めた人と管理者だけ）。</div>
      </template>
      <template v-else>
        <div class="sh-t">発注を始める</div>
        <!-- 発注は確認・記録まで（仕入先へ送らない）。誤解すると実害が出るので、ここで1回はっきり言う -->
        <div class="note orange"><LineIcon name="note" tone /> <b>このアプリは発注内容の確認と記録までです。</b>仕入先へは送信されません。完了後に CSV やコピーで共有できます。</div>
        <div class="info">
          <div>要補充<b class="warn">{{ reorderCount }}品目</b></div>
          <div>今日の発注日<b>{{ todaySchedules.length ? todaySchedules.join('・') : 'なし' }}</b></div>
        </div>
        <button class="bb order" type="button" :disabled="startingKind === 'order'" @click="emit('startOrder', {})"><LineIcon name="receipt" /><span>{{ startingKind === 'order' ? '始めています…' : 'ひとりで始める' }}</span></button>
        <button class="bb order-soft" type="button" :disabled="startingKind === 'order'" @click="emit('startOrder', { room: true })"><LineIcon name="users" tone /><span>招待して発注する<small>QRを出して、スタッフのスマホをつなぐ</small></span></button>
        <button
          v-for="d in discardedOrder" :key="d.id" class="bb restore" type="button"
          :disabled="restoringId === d.id" @click="emit('restore', d)"
        ><LineIcon name="undo" /><span>{{ restoringId === d.id ? '戻しています…' : `破棄した発注を元に戻して始める（${discardRemain(d)}）` }}<small>{{ d.itemCount }}品目 ・ {{ startedLabel(d.startedAt) }} 開始</small></span></button>
      </template>
      <div v-if="error" class="home-err">{{ error }}</div>
    </div>
  </div>

  <!-- ── 破棄の確認 ── -->
  <div v-if="discardTarget" class="sh-bg pt-fade" @click.self="emit('close')">
    <div class="sh pt-sheet" role="alertdialog" aria-modal="true" :aria-label="`${discardKind}を破棄`">
      <div class="sh-handle"></div>
      <div class="sh-t ng">この{{ discardKind }}を破棄しますか？</div>
      <div class="note red">
        <b>入力済みの {{ countOf(discardTarget) }}品目</b>と変更履歴を破棄します。履歴カレンダーには残りません。<br>
        <b>24時間以内なら、ホームの「{{ discardKind }}」のボタンから元に戻して始められます。</b>過ぎると完全に消えます。
      </div>
      <div class="note blue">あとで続けるだけなら、破棄せずにそのまま置いておけます（「再開」で続きから）。</div>
      <div class="two">
        <button class="btn" type="button" @click="emit('close')">やめる</button>
        <button class="btn ng" type="button" :disabled="deletingId === discardTarget.id" @click="emit('confirmDiscard')">破棄する</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.home-err { font-size: 12.5px; color: #b91c1c; background: #fef2f2; border: 1px solid #fecaca; border-radius: 10px; padding: 8px 10px; }



.sh-bg { position: fixed; inset: 0; z-index: 50; background: rgba(15, 23, 42, .45); display: flex; align-items: flex-end; justify-content: center; }
.sh { width: 100%; max-width: 600px; background: #fff; border-radius: 18px 18px 0 0; padding: 12px 16px calc(18px + env(safe-area-inset-bottom)); max-height: 90vh; overflow-y: auto; }
.sh-handle { width: 40px; height: 4px; border-radius: 2px; background: #bfd6dc; margin: 0 auto 12px; }
.sh-t { font-size: 18px; font-weight: 800; color: #12303a; }
.sh-t.ng { color: #b91c1c; }
.sh-s { font-size: 12.5px; color: #4c6a72; margin: 4px 0 12px; line-height: 1.5; }
.info { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-bottom: 12px; }
.info div { background: #f6fafb; border: 1px solid #d6e6ea; border-radius: 10px; padding: 8px 10px; font-size: 11.5px; color: #4c6a72; font-weight: 700; }
.info b { display: block; font-size: 15px; color: #0b2229; margin-top: 2px; }
.info b.warn { color: #c2410c; }
.bb {
  display: flex; align-items: center; gap: 12px; width: 100%; text-align: left; font-family: inherit;
  border-radius: 13px; padding: 13px 14px; margin-bottom: 9px; font-size: 22px; cursor: pointer;
  background: #fff; color: #1f3d45; border: 1.5px solid #bfd6dc;
}
.bb span { flex: 1; font-size: 15px; font-weight: 800; display: flex; flex-direction: column; gap: 2px; }
.bb small { font-size: 11.5px; font-weight: 600; opacity: .85; }
.bb:disabled { opacity: .6; cursor: default; }
.bb.stock { background: var(--accent); color: var(--on-accent); border-color: var(--accent); }
.bb.restore { border: 1.5px dashed #587076; background: #fff; color: #1f3d45; }
.bb.stock-soft { background: #f3f4f3; color: #1f2120; border-color: #9a9f9d; }
.bb.order { background: #ea580c; color: #fff; border-color: #ea580c; }
.bb.order-soft { background: #fff7ed; color: #c2410c; border-color: #fdba74; }
.bb.ng { color: #b91c1c; border-color: #fca5a5; }

.note { border-radius: 10px; padding: 9px 11px; font-size: 12.5px; line-height: 1.6; margin-bottom: 12px; }
.note.orange { background: #fff7ed; border: 1px solid #fdba74; color: #9a3412; }
.note.blue { background: #f3f4f3; border: 1px solid #9a9f9d; color: #2d2e2d; }
.note.red { background: #fef2f2; border: 1px solid #fca5a5; color: #7f1d1d; }
.two { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.btn { border: 1.5px solid #bfd6dc; background: #edf5f7; color: #1f3d45; border-radius: 11px; padding: 13px 0; font-weight: 800; font-size: 15px; cursor: pointer; font-family: inherit; }
.btn.ng { background: #b91c1c; color: #fff; border-color: #b91c1c; }
</style>
