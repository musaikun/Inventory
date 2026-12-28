<script setup lang="ts">
import LineIcon from './LineIcon.vue'
import { errorText } from '../utils/errorText.js'
import type { BuiltReport } from '../services/reportBuild.js'
/**
 * 帳票（メニューの「帳票」・User決定 2026-12-04・モック https://claude.ai/artifact/3qCHeCwgRuQB8JVDCdPtwN）。
 * 月を選び、帳票を押すと確認のページ（ReportPreviewPage・2026-12-07。以前は同じシートの中の見本）。そこで PDF・Excel・CSV に出す。中身は services/reportBuild.js、ファイルは utils/reportFile.js。
 * 金額を見る権限（money）が無い人は、金額の列なしで出す。今までの「書き出す」は下の「データの書き出し」から
 */
import { ref, computed } from 'vue'
import { can, storeName } from '../composables/useAuth.js'
import { shopCode } from '../composables/useStore.js'
import { useConfig } from '../composables/useConfig.js'
import { useHistory } from '../composables/useHistory.js'
import { useMovements } from '../composables/useMovements.js'
import { runBusy } from '../composables/useBusy.js'
import { notify } from '../composables/askConfirm.js'
import { monthRange, buildStocktakeReport, buildLedgerReport, buildMovementLedger } from '../services/reportBuild.js'
import { viewCols, downloadReport, printReport } from '../utils/reportFile.js'
import ReportPreviewPage from './ReportPreviewPage.vue'
import { localDateKey } from '../utils/localDate.js'

const emit = defineEmits(['close', 'data'])
// 戻るは DataPort の層が受ける（開いているのは DataPort の picker）
const { config } = useConfig()
const { getSnapshots } = useHistory()
const { getMovements, getAllMovements } = useMovements()

const today = localDateKey()
const months = (() => {
  const out: string[] = []
  const [y = 0, m = 1] = today.split('-').map(Number)
  for (let i = 0; i < 13; i++) {
    const d = new Date(y, m - 1 - i, 1)
    out.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`)
  }
  return out
})()
const _mLabel = (ym: string) => { const [y, m] = ym.split('-').map(Number); return `${y}年${m}月` }
// 月の初め（10日まで）は、ふつう前の月の帳票を出すので前の月を選んでおく
const month = ref((Number(today.slice(8, 10)) <= 10 ? months[1] : months[0]) ?? '')
const range = computed(() => monthRange(month.value))

const KINDS = [
  { k: 'stocktake', ic: '棚', t: '棚卸表' },
  { k: 'ledger', ic: '受', t: '在庫受払表' },
  { k: 'moves', ic: '台', t: '入出庫台帳' },
  { k: 'order', ic: '発', t: '発注書', soon: true },
  { k: 'daily', ic: '日', t: '日報', soon: true },
  { k: 'haccp', ic: '衛', t: '衛生管理の記録', soon: true },
]
const kind = ref('stocktake')
const viewing = ref(false)   // 確認のページを開いている
function pick(k: string) { kind.value = k; viewing.value = true }
const money = computed(() => can('money'))
const rep = computed(() => {
  const opt = { ...range.value, money: money.value }
  if (kind.value === 'stocktake') return buildStocktakeReport(getSnapshots(), config, opt)
  if (kind.value === 'ledger') return buildLedgerReport(getSnapshots(), getMovements(), config, opt)
  if (kind.value === 'moves') return buildMovementLedger(getAllMovements(), config, opt)
  return null
})
const cols = computed(() => (rep.value ? viewCols(rep.value) : []))
const store = computed(() => [storeName.value, shopCode.value ? `（${shopCode.value}）` : ''].join(''))
const _base = (r: BuiltReport) => `${r.title}_${month.value}`

async function out(fmt: string) {
  const r = rep.value
  if (!r) return
  if (fmt === 'pdf') {
    const t = new Date()
    printReport(r, { store: store.value, at: `${today.replaceAll('-', '/')} ${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}` })
    return
  }
  try { await runBusy('出力しています', () => downloadReport(r, fmt, _base(r))) } catch (e) { notify(errorText(e, '出力できませんでした')) }
}
</script>

<template>
  <div class="rpp-bg pt-fade" @click.self="emit('close')">
    <section class="rpp pt-sheet" role="dialog" aria-modal="true" aria-label="帳票">
      <header class="rpp-h">
        <b>帳票</b>
        <button type="button" class="rpp-x" aria-label="閉じる" @click="emit('close')"><LineIcon name="close" /></button>
      </header>
      <div class="rpp-body">
        <div class="rpp-side">
          <select v-model="month" class="rpp-m" aria-label="期間">
            <option v-for="m in months" :key="m" :value="m">{{ _mLabel(m) }}（{{ Number(monthRange(m).to.slice(5, 7)) }}/1〜{{ Number(monthRange(m).to.slice(5, 7)) }}/{{ Number(monthRange(m).to.slice(8)) }}）</option>
          </select>
          <div class="rpp-list" aria-label="帳票の種類">
            <button v-for="r in KINDS" :key="r.k" type="button"
              :class="['rpp-k', { soon: r.soon }]" :disabled="r.soon" @click="pick(r.k)">
              <i aria-hidden="true">{{ r.ic }}</i>
              <b>{{ r.t }}</b>
              <em v-if="r.soon">準備中</em>
              <span v-else class="rpp-go" aria-hidden="true"><LineIcon name="right" /></span>
            </button>
          </div>
          <button type="button" class="rpp-data" @click="emit('data')">
            <b>データの書き出し</b><span aria-hidden="true"><LineIcon name="right" /></span>
          </button>
        </div>
      </div>
    </section>
    <ReportPreviewPage
      v-if="viewing" :rep="rep ?? undefined" :cols="cols" :money="money" :title="KINDS.find(r => r.k === kind)?.t || ''"
      :empty="`${_mLabel(month)}の記録はありません${kind === 'stocktake' ? '（この月に完了した棚卸がありません）' : ''}`"
      @close="viewing = false" @out="out"
    />
  </div>
</template>

<style scoped>
.rpp-bg { position: fixed; inset: 0; z-index: 100; background: rgba(6, 34, 43, .35); display: flex; align-items: flex-end; justify-content: center; }
.rpp { box-sizing: border-box; width: 100%; max-width: 560px; max-height: 94vh; display: flex; flex-direction: column; background: var(--bg, #edf5f7); border-radius: 18px 18px 0 0; box-shadow: 0 -8px 30px rgba(0, 0, 0, .25); overflow: hidden; }
.rpp-h { display: flex; align-items: center; padding: 14px 16px 8px; }
.rpp-h b { flex: 1; font-size: 17px; font-weight: 900; color: var(--text, #12303a); }
.rpp-x { border: none; background: none; font-size: 18px; font-weight: 800; color: #4c6a72; cursor: pointer; padding: 4px 8px; }
.rpp-body { flex: 1; min-height: 0; overflow-y: auto; display: grid; gap: 12px; padding: 0 12px calc(14px + env(safe-area-inset-bottom, 0px)); align-content: start; }
.rpp-side { min-width: 0; display: grid; gap: 8px; align-content: start; }
.rpp-m { width: 100%; min-height: 44px; border: 1.5px solid #d6e6ea; border-radius: 10px; padding: 0 10px; font: inherit; font-size: 15px; font-weight: 800; background: #fff; color: #12303a; }
.rpp-list { display: grid; gap: 6px; }
.rpp-k { display: flex; align-items: center; gap: 10px; width: 100%; padding: 10px 12px; border: 1.5px solid #d6e6ea; border-radius: 14px; background: #fff; font: inherit; text-align: left; color: #12303a; cursor: pointer; }
.rpp-k.soon { opacity: .5; cursor: default; }
.rpp-k i { flex: none; width: 34px; height: 34px; border-radius: 10px; background: #f2f3f2; display: grid; place-items: center; font-style: normal; font-weight: 900; color: var(--primary, #2f3130); font-size: 13px; }
.rpp-k b { flex: 1; min-width: 0; font-size: 15px; }
.rpp-go { flex: none; font-size: 18px; font-weight: 700; color: #a9bcc2; }
.rpp-k em { flex: none; font-style: normal; font-size: 11px; font-weight: 800; color: #4c6a72; background: #edf5f7; border-radius: 6px; padding: 2px 6px; }
.rpp-data { display: flex; align-items: center; gap: 8px; width: 100%; margin-top: 4px; padding: 10px 12px; border: 1.5px dashed #c6d9de; border-radius: 14px; background: none; font: inherit; text-align: left; color: #12303a; cursor: pointer; }
.rpp-data b { flex: 1; min-width: 0; font-size: 14px; }
@media (min-width: 860px) {
  .rpp-bg { align-items: center; }
  .rpp { border-radius: 18px; }
}
</style>
