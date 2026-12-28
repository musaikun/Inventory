<script setup lang="ts">
/**
 * 帳票の確認ページ（帳票で種類を押すと開く・User 2026-12-07「見本が横にはみ出す・縦に長くて確認が大変」）。
 * 画面いっぱいに表を出し、縦横にスクロールできる。見出しの行と1列目は止めておく。下で PDF・Excel・CSV に出す。
 * 戻る・Escape で帳票の一覧へ
 */
import LineIcon from './LineIcon.vue'
import { useEscapeKey } from '../composables/useEscapeKey.js'
import { fmtCell, type ReportCol, type ReportDoc } from '../utils/reportFile.js'

withDefaults(defineProps<{
  rep?:   ReportDoc | null   // services/reportBuild.js の結果（無ければ「記録はありません」）
  cols?:  ReportCol[]
  title?: string
  empty?: string
  money?: boolean
}>(), { rep: null, cols: () => [], title: '', empty: '', money: true })
const emit = defineEmits(['close', 'out'])
useEscapeKey(() => emit('close'))
</script>

<template>
  <Teleport to="body">
    <div class="rv pt-page" role="dialog" :aria-label="rep?.title || title">
      <header class="rv-h">
        <button type="button" class="rv-back" @click="emit('close')"><LineIcon name="left" /> 帳票</button>
        <b>{{ rep?.title || title }}</b>
        <span class="rv-sp" aria-hidden="true"></span>
      </header>
      <template v-if="rep">
        <div class="rv-meta"><span v-for="m in rep.meta" :key="m">{{ m }}</span></div>
        <div class="rv-scroll">
          <table>
            <thead><tr><th v-for="c in cols" :key="c.key" :class="{ n: c.num }">{{ c.label }}</th></tr></thead>
            <tbody>
              <tr v-for="(r, i) in rep.rows" :key="i">
                <td v-for="c in cols" :key="c.key" :class="{ n: c.num, neg: c.sign && Number(r[c.key]) < 0 }">{{ fmtCell(c, r[c.key]) }}</td>
              </tr>
              <tr v-if="rep.total" class="sum">
                <td v-for="c in cols" :key="c.key" :class="{ n: c.num, neg: c.sign && Number(rep.total[c.key]) < 0 }">{{ fmtCell(c, rep.total[c.key]) }}{{ c.key === 'diff_qty' && rep.total._diffYen && rep.total[c.key] != null ? '円' : '' }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p v-if="!money" class="rv-note">金額を見る権限が無いので、金額の列は出しません</p>
      </template>
      <p v-else class="rv-empty">{{ empty }}</p>
      <div class="rv-fmt">
        <button type="button" class="go" :disabled="!rep" @click="emit('out', 'pdf')">PDF</button>
        <button type="button" :disabled="!rep" @click="emit('out', 'xlsx')">Excel</button>
        <button type="button" :disabled="!rep" @click="emit('out', 'csv')">CSV</button>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.rv { position: fixed; inset: 0; z-index: 130; display: flex; flex-direction: column; background: #fff; color: #12303a; }
.rv-h { flex: none; display: flex; align-items: center; gap: 8px; padding: 12px 14px; padding-top: calc(12px + env(safe-area-inset-top, 0px)); border-bottom: 1px solid #d6e6ea; }
.rv-back { width: 72px; text-align: left; border: none; background: none; color: var(--primary, #2f3130); font: inherit; font-size: 14px; font-weight: 700; cursor: pointer; padding: 4px 2px; }
.rv-h b { flex: 1; min-width: 0; text-align: center; font-size: 15px; font-weight: 800; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rv-sp { width: 72px; }
.rv-meta { flex: none; display: flex; flex-wrap: wrap; gap: 2px 14px; padding: 8px 14px; font-size: 12px; color: #4c6a72; border-bottom: 1px solid #e4edef; }
.rv-scroll { flex: 1; min-height: 0; overflow: auto; overscroll-behavior: contain; -webkit-overflow-scrolling: touch; }
table { border-collapse: separate; border-spacing: 0; min-width: 100%; font-size: 13px; font-variant-numeric: tabular-nums; }
th { position: sticky; top: 0; z-index: 2; background: #eef5f7; font-weight: 800; text-align: left; padding: 7px 8px; border-bottom: 1px solid #c9dade; white-space: nowrap; }
td { padding: 7px 8px; border-bottom: 1px solid #e4edef; white-space: nowrap; background: #fff; }
/* 1列目（品目など）は横に流しても残す */
th:first-child, td:first-child { position: sticky; left: 0; z-index: 1; box-shadow: 1px 0 0 #e4edef; }
th:first-child { z-index: 3; }
.n { text-align: right; }
.neg { color: #b91c1c; font-weight: 800; }
tr.sum td { font-weight: 900; border-top: 2px solid #12303a; border-bottom: none; position: sticky; bottom: 0; background: #f6fafb; }
.rv-note { flex: none; margin: 0; padding: 6px 14px; font-size: 12px; color: #4c6a72; }
.rv-empty { flex: 1; margin: 0; padding: 60px 16px; text-align: center; font-size: 14px; font-weight: 700; color: #4c6a72; }
.rv-fmt { flex: none; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; padding: 10px 12px calc(10px + env(safe-area-inset-bottom, 0px)); border-top: 1px solid #d6e6ea; background: #fff; }
.rv-fmt button { min-height: 50px; border-radius: 12px; border: 1.5px solid #d6e6ea; background: #fff; color: #12303a; font: inherit; font-weight: 900; font-size: 15px; cursor: pointer; }
.rv-fmt button.go { background: var(--accent); border-color: var(--accent); color: var(--on-accent); }
.rv-fmt button:disabled { opacity: .45; cursor: default; }
</style>
