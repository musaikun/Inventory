<script setup lang="ts">
/**
 * 在庫の画面で、品目の「入れる・減らす数」を直接入れるシート（User決定 2026-12-03）。
 * 行の数を押すと開く。＋100 のような大きい数も一度で。入れるときは期限か仕入れ日（ロット）も付けられる。
 * 入れるのは「入れる・減らす数」で、在庫の数を書き換える入力ではない（変えたあとの在庫を添えるだけ）。
 * 単位は 1個・間の単位（袋など）・ケース から選び、在庫の単位に直して下書きに足す（services/packUnits.js・D-050）。
 * ケース入数が決まっていない品目は「ケース（入数を決める）」から、その場で一度だけ決める（品目を直せる人だけ）。
 */
import { ref, computed } from 'vue'
import NumPad from './NumPad.vue'
import { useEscapeKey } from '../composables/useEscapeKey.js'
import { localDateKey } from '../utils/localDate.js'
import { unitChoices, packLabel, type Pack } from '../services/packUnits.js'

const props = withDefaults(defineProps<{
  item:        string
  unit?:       string
  stock?:      number | null   // 今の在庫（null は棚卸なし）
  current?:    { qty: number, lotDate?: string, lotKind?: string } | null   // 下書きにある分（qty は符号つき）
  pack:        Pack            // packOf()
  canSetPack?: boolean         // ケース入数をその場で決められる（品目を直せる人）
  dateKind?:   string          // 前にこの品目で使った日付の種類
  initialDir?: string          // 'in' | 'out'（品目の情報の「入れる・減らす」から）
}>(), { unit: '', stock: null, current: null, canSetPack: false, dateKind: 'buy', initialDir: '' })
const emit = defineEmits(['confirm', 'cancel', 'setPack'])
useEscapeKey(() => emit('cancel'))

const choices = computed(() => unitChoices(props.pack))
const dir = ref(props.initialDir || ((props.current?.qty ?? 0) < 0 ? 'out' : 'in'))
const uKey = ref('unit')
const uSize = computed(() => choices.value.find(c => c.key === uKey.value)?.size ?? 1)
const uLabel = computed(() => choices.value.find(c => c.key === uKey.value)?.label ?? props.unit)
function pickUnit(k: string) { uKey.value = k; if (k !== 'unit') buf.value = buf.value.split('.')[0] ?? '' }
// ケース入数をその場で決める（一度だけ・次からこれを使う）
const asking = ref(false)
const askCase = ref(''), askHasInner = ref(false), askInnerName = ref('袋'), askInnerSize = ref('')
function saveAsk() {
  const c = Number(askCase.value), i = Number(askInnerSize.value)
  if (!(c > 1)) return
  emit('setPack', { lotSize: c, inner: askHasInner.value && i > 0 ? { name: askInnerName.value || '袋', size: i } : null })
  asking.value = false
  uKey.value = 'case'
}
const _abs = Math.abs(props.current?.qty ?? 0)
const buf = ref(_abs ? String(_abs) : '')
const kind = ref(props.current?.lotKind ?? (props.dateKind === 'exp' ? 'exp' : 'buy'))
const lotDate = ref(props.current?.lotDate ?? (kind.value === 'buy' ? localDateKey() : ''))

const typed = computed(() => { const n = Number(buf.value); return Number.isFinite(n) && n > 0 ? n : 0 })
const base = computed(() => Math.round(typed.value * uSize.value * 1000) / 1000)
const after = computed(() => (props.stock == null ? null : Math.round((props.stock + (dir.value === 'out' ? -base.value : base.value)) * 1000) / 1000))

// 開いたときの数は、最初に打った数字で置き換える（足し打ちで 2→26 にならない）
let fresh = true
function digit(d: string) { buf.value = (fresh || buf.value === '0' ? '' : buf.value) + d; fresh = false }
function dot() { if (uKey.value === 'unit' && !buf.value.includes('.')) buf.value = (buf.value || '0') + '.' }
function back() { fresh = false; buf.value = buf.value.slice(0, -1) }
function clear() { buf.value = '' }
function setKind(k: string) { kind.value = k; if (k === 'buy' && !lotDate.value) lotDate.value = localDateKey() }
function confirm() {
  const qty = dir.value === 'out' ? -base.value : base.value
  emit('confirm', { qty, ...(qty > 0 && lotDate.value ? { lotDate: lotDate.value, lotKind: kind.value } : {}) })
}
</script>

<template>
  <div class="modal-overlay" @click.self="emit('cancel')">
    <div :class="['modal-sheet', 'sq', dir]" role="dialog" aria-modal="true" :aria-label="`${item}の入出庫`">
      <div class="sheet-handle"></div>
      <div class="sq-h">
        <b>{{ item }}<small v-if="stock != null"> ・ 今 {{ stock }}{{ unit }}</small></b>
        <span class="sq-io" role="group" aria-label="入れる・減らす">
          <button type="button" :class="{ on: dir === 'in' }" :aria-pressed="dir === 'in'" @click="dir = 'in'">入れる</button>
          <button type="button" :class="{ on: dir === 'out' }" :aria-pressed="dir === 'out'" @click="dir = 'out'">減らす</button>
        </span>
      </div>

      <div :class="['sq-v', { on: base > 0 }]">
        <span class="sq-num">{{ dir === 'out' ? '−' : '+' }}{{ buf || '0' }}</span>
        <span class="sq-u">{{ uLabel }}</span>
        <span class="sq-after">
          <template v-if="uKey !== 'unit' && base">＝ {{ base }}{{ unit }}</template>
          <template v-if="after != null && base"> → {{ after }}{{ unit }}</template>
        </span>
      </div>

      <div v-if="choices.length > 1 || canSetPack" class="sq-unit" role="group" aria-label="単位">
        <button v-for="c in choices" :key="c.key" type="button" :class="{ on: uKey === c.key }" @click="pickUnit(c.key)">{{ c.label }}<small v-if="c.size > 1">{{ c.size }}{{ unit }}</small></button>
        <button v-if="!pack.caseSize && canSetPack" type="button" class="ask" @click="asking = true">ケース<small>入数を決める</small></button>
      </div>
      <p v-if="pack.caseSize || pack.inner" class="sq-pk">{{ packLabel(pack) }}</p>

      <!-- ケース入数が未設定: その場で一度だけ（D-050） -->
      <div v-if="asking" class="sq-ask" role="group" aria-label="ケース入数を決める">
        <b>{{ item }} の 1ケースは何{{ unit || 'つ' }}ですか？</b>
        <p>はじめてケースで入れるので、一度だけ決めます。次からはこれを使います（品目の情報で直せます）。</p>
        <label class="sq-f">1ケース ＝ <input v-model="askCase" type="number" min="2" inputmode="numeric" aria-label="ケース入数" /> {{ unit }}</label>
        <label class="sq-ck"><input v-model="askHasInner" type="checkbox" /> 間に袋・箱がある</label>
        <label v-if="askHasInner" class="sq-f">1 <input v-model="askInnerName" type="text" maxlength="8" class="nm" aria-label="間の単位の名前" /> ＝ <input v-model="askInnerSize" type="number" min="1" inputmode="numeric" aria-label="間の単位の入数" /> {{ unit }}</label>
        <div class="sq-act"><button type="button" class="sq-btn sec" @click="asking = false">やめる</button><button type="button" class="sq-btn pri in" :disabled="!(Number(askCase) > 1)" @click="saveAsk">次からこれを使う</button></div>
      </div>

      <div v-if="dir === 'in'" class="sq-lot">
        <button type="button" :class="{ on: kind === 'buy' }" @click="setKind('buy')">仕入れ日</button>
        <button type="button" :class="{ on: kind === 'exp' }" @click="setKind('exp')">期限</button>
        <input v-model="lotDate" type="date" :aria-label="kind === 'exp' ? '期限' : '仕入れ日'" />
      </div>

      <NumPad @digit="digit" @dot="dot" @backspace="back" @clear="clear" />

      <div class="sq-act">
        <button type="button" class="sq-btn sec" @click="emit('cancel')">やめる</button>
        <button type="button" :class="['sq-btn', 'pri', dir]" @click="confirm">{{ base > 0 ? 'この数にする' : '取り消す' }}</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.sq { max-height: 92vh; overflow-y: auto; }
.sq-h { display: flex; align-items: center; gap: 8px; margin-bottom: 10px; }
.sq-h b { flex: 1; min-width: 0; font-size: 17px; font-weight: 900; color: #12303a; line-height: 1.3; }
.sq-h small { font-size: 12.5px; font-weight: 700; color: #4c6a72; }
.sq-io { flex: none; display: flex; gap: 3px; padding: 3px; border-radius: 10px; background: #eef4f6; }
.sq-io button { border: none; background: none; border-radius: 8px; padding: 6px 12px; font: inherit; font-size: 13px; font-weight: 800; color: #4c6a72; cursor: pointer; }
.sq.in .sq-io button.on { background: #16a34a; color: #fff; }
.sq.out .sq-io button.on { background: #dc2626; color: #fff; }
.sq-v { display: flex; align-items: baseline; gap: 6px; border: 1.5px solid #d6e6ea; border-radius: 12px; padding: 10px 14px; margin-bottom: 10px; background: #f6fafb; }
.sq.in .sq-v.on { border-color: #16a34a; background: #f0fdf4; }
.sq.out .sq-v.on { border-color: #dc2626; background: #fef2f2; }
.sq-num { font-size: 30px; font-weight: 900; color: #12303a; line-height: 1; font-variant-numeric: tabular-nums; }
.sq.in .sq-v.on .sq-num { color: #15803d; } .sq.out .sq-v.on .sq-num { color: #b91c1c; }
.sq-u { font-size: 14px; font-weight: 700; color: #4c6a72; }
.sq-after { margin-left: auto; font-size: 12px; font-weight: 700; color: #3d5a62; white-space: nowrap; }
.sq-unit { display: flex; gap: 6px; margin-bottom: 10px; }
.sq-unit button { flex: 1; min-height: 40px; border: 1.5px solid #d6e6ea; border-radius: 10px; background: #fff; font: inherit; font-size: 13px; font-weight: 800; color: #4c6a72; cursor: pointer; line-height: 1.2; }
.sq-unit button small { display: block; font-size: 10px; font-weight: 700; color: #94a3b8; }
.sq-unit button.on { border-color: var(--primary); background: var(--primary-weak); color: var(--primary); }
.sq-unit button.ask { border-style: dashed; color: #1f6b4f; }
.sq-pk { margin: -4px 0 10px; font-size: 11.5px; font-weight: 700; color: #4c6a72; }
.sq-ask { display: grid; gap: 8px; padding: 12px; margin-bottom: 10px; border-radius: 14px; background: #f1f8fa; border: 1px solid #cde3e9; }
.sq-ask b { font-size: 15px; font-weight: 900; color: #12303a; }
.sq-ask p { margin: 0; font-size: 12px; color: #4c6a72; line-height: 1.6; }
.sq-f { display: flex; align-items: center; gap: 6px; font-weight: 800; color: #12303a; }
.sq-f input { width: 86px; min-height: 38px; border: 1.5px solid #1f6b4f; border-radius: 9px; padding: 0 8px; font: inherit; font-size: 16px; text-align: right; background: #fff; }
.sq-f input.nm { width: 64px; text-align: center; border-color: #cbd5e1; }
.sq-ck { display: flex; align-items: center; gap: 6px; font-size: 13px; font-weight: 700; color: #12303a; }
.sq-btn:disabled { opacity: .5; }
.sq-lot { display: flex; gap: 6px; align-items: center; margin-bottom: 10px; }
.sq-lot button { flex: none; min-height: 36px; border: 1.5px solid #d6e6ea; border-radius: 9px; background: #fff; padding: 0 10px; font: inherit; font-size: 12.5px; font-weight: 800; color: #4c6a72; cursor: pointer; }
.sq-lot button.on { border-color: #16a34a; background: #f0fdf4; color: #15803d; }
.sq-lot input { flex: 1; min-width: 0; min-height: 36px; border: 1.5px solid #d6e6ea; border-radius: 9px; padding: 0 8px; font: inherit; font-size: 14px; background: #fff; color: #12303a; }
.sq-act { display: flex; gap: 10px; margin-top: 12px; }
.sq-btn { flex: 1; border: none; border-radius: 10px; padding: 13px; font: inherit; font-size: 14px; font-weight: 800; cursor: pointer; }
.sq-btn.sec { background: #edf5f7; color: #3d5a62; }
.sq-btn.pri.in { background: #16a34a; color: #fff; } .sq-btn.pri.out { background: #dc2626; color: #fff; }
</style>
