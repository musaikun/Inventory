<script setup lang="ts">
/** リマインドの日時を選ぶ（TaskQuick の「リマインド」の中身）。押すだけの候補と、日時の指定。届くのは自分の端末だけ。UX-001 */
import { computed, ref } from 'vue'
import { reminderAt, remindChoices, setReminder, whenText } from '../composables/useReminders.js'
import { offerUndoBar } from '../composables/undoBar.js'
import { pushSubscribed, pushLoading, pushSupported, subscribePush, isIosBrowserTab } from '../composables/usePush.js'
import type { Task } from '../composables/useTasks.js'
import { errorText } from '../utils/errorText.js'

const props = defineProps<{ task: Task }>()
const emit = defineEmits<{ done: [] }>()
const now = new Date(), choices = computed(() => remindChoices(props.task, now))
const custom = ref(''), busy = ref(false), err = ref(''), pushErr = ref(false)
const ios = isIosBrowserTab()

async function save(at: Date | null) {
  if (busy.value) return
  if (at && !(at.getTime() > Date.now())) { err.value = 'これからの日時を選んでください'; return }
  const id = props.task.id, before = reminderAt(id)
  busy.value = true; err.value = ''
  try {
    await setReminder(id, at ? at.toISOString() : null)
    offerUndoBar(at ? `${whenText(at)}にリマインドします` : 'リマインドを取り消しました', () =>
      setReminder(id, before && Date.parse(before) > Date.now() ? before : null).catch(() => offerUndoBar('元に戻せませんでした', () => undefined, '閉じる')))
    if (pushSubscribed.value) emit('done')   // 通知がオフなら、オンにする案内を残す
  } catch (e) { err.value = errorText(e, 'リマインドを保存できませんでした。通信を確認してください') } finally { busy.value = false }
}
async function turnOn() { pushErr.value = !(await subscribePush()) }
</script>

<template>
  <div class="tr" role="group" aria-label="リマインド">
    <button v-for="c in choices" :key="c.label" type="button" :disabled="busy" @click="save(c.at)"><b>{{ c.label }}</b><span>{{ whenText(c.at, now) }}</span></button>
    <form @submit.prevent="save(new Date(custom))">
      <input v-model="custom" type="datetime-local" aria-label="リマインドの日時" required />
      <button type="submit" :disabled="busy || !custom">決定</button>
    </form>
    <button v-if="reminderAt(task.id)" type="button" class="off" :disabled="busy" @click="save(null)">リマインドを取り消す</button>
    <p v-if="err" role="alert">{{ err }}</p>
    <div v-if="!pushSubscribed" class="push">
      <template v-if="ios">iPhone・iPadでは、ホーム画面に追加したpantopsから開くと届きます</template>
      <template v-else-if="!pushSupported">このブラウザは通知に対応していません。通知をオンにしたほかの端末に届きます</template>
      <template v-else>
        <span>{{ pushErr ? '通知をオンにできませんでした。設定の「通知」で理由を確認してください' : 'この端末の通知がオフなので、ここには届きません' }}</span>
        <button type="button" :disabled="pushLoading" @click="turnOn">{{ pushLoading ? '設定中…' : '通知をオンにする' }}</button>
      </template>
    </div>
    <small v-else>自分の端末にだけ届きます</small>
  </div>
</template>

<style scoped>
.tr { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
.tr form, .tr .off, .tr p, .tr small, .push { grid-column: 1 / -1; }
.tr button { min-height: 48px; padding: 4px 6px; border: 0; border-radius: 12px; background: #fff; box-shadow: inset 0 0 0 1.5px #8fa9b1; color: #144631; font: inherit; font-size: 14.5px; font-weight: 700; cursor: pointer; }
.tr > button b, .tr > button span { display: block; line-height: 1.35; }
.tr > button b { font-weight: 700; }
.tr > button span { font-size: 13px; font-weight: 500; font-variant-numeric: tabular-nums; }
.tr button:disabled { opacity: .5; }
.tr form { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 8px; }
.tr form button { padding: 0 18px; background: #e8f6f0; box-shadow: none; }
.tr input { box-sizing: border-box; min-width: 0; width: 100%; height: 48px; padding: 0 11px; border: 1px solid #8fa9b1; border-radius: 12px; background: #fff; color: #12303a; font: inherit; font-size: 16px; }
.tr .off { color: #a11d1d; box-shadow: none; }
.tr small, .push { font-size: 13px; line-height: 1.5; color: #3f5a62; }
.push { display: grid; gap: 8px; }
.tr p { margin: 0; font-size: 13.5px; color: #a11d1d; }
</style>
