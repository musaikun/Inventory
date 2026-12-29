<script setup lang="ts">
// 初回の使い方（棚卸の画面に初めて入ったときに1度だけ）。App.vue から移した（TS-001 段階A）。
// 「はじめる」か外側を押すと読んだことにする。画面を離れたら畳むが、読んだことにはしない。
import { ref, watch } from 'vue'
import LineIcon from './LineIcon.vue'
import { STORAGE_KEYS } from '../utils/storageKeys.js'
import { useLayerWhile } from '../composables/useEscapeKey.js'

const props = defineProps({
  view: { type: String, required: true },   // App の currentView
  mode: { type: String, default: 'stock' }, // App の sessionMode
})

const _ONBOARD_KEY   = STORAGE_KEYS.onboarded
const showOnboarding = ref(false)

watch(() => props.view, (v) => {
  // 説明は棚卸の数え方なので、発注では出さない（2026-11-09 触診）
  if (v === 'session' && props.mode !== 'order' && !localStorage.getItem(_ONBOARD_KEY)) {
    showOnboarding.value = true
  } else if (v !== 'session') {
    showOnboarding.value = false   // 画面を離れたら畳む（読んだことにはしない。次に入ったときにまた出る）
  }
})

function dismissOnboarding() {
  showOnboarding.value = false
  localStorage.setItem(_ONBOARD_KEY, '1')
}

useLayerWhile(() => showOnboarding.value && props.view === 'session', () => dismissOnboarding())
</script>

<template>
  <Transition name="onboard">
    <!-- 棚卸・発注の画面の説明なので、その画面にいる間だけ出す。ホストの完了でランディングへ戻された
         参加者の画面に、閉じていない説明が重なったまま残っていた（2026-11-14 実機確認） -->
    <div v-if="showOnboarding && view === 'session'" class="onboard-overlay" @click.self="dismissOnboarding">
      <div class="onboard-card pt-dialog">
        <div class="onboard-title">pantopsの使い方</div>
        <ol class="onboard-steps">
          <!-- 声で数えるは推さない（User決定 2026-10-19）。みんなで同時に数えるを先に -->
          <li class="onboard-step">
            <span class="onboard-icon"><LineIcon name="users" tone /></span>
            <div>
              <strong>みんなで同時に数える</strong>
              <p>「招待して始める」のQRで仲間のスマホをつなぐ。入れた数はすぐ全員の画面にそろいます</p>
            </div>
          </li>
          <li class="onboard-step">
            <span class="onboard-icon"><LineIcon name="box" tone /></span>
            <div>
              <strong>場所ごとに手分け</strong>
              <p>冷蔵庫・冷凍庫など、担当の場所を開いて上から数えます。誰かが入力中の品目は黄色</p>
            </div>
          </li>
          <li class="onboard-step">
            <span class="onboard-icon"><LineIcon name="check" /></span>
            <div>
              <strong>品目を押して数を打つ</strong>
              <p>確定すると次の品目が開きます</p>
            </div>
          </li>
          <li class="onboard-step">
            <span class="onboard-icon"><LineIcon name="clipboard" tone /></span>
            <div>
              <strong>品目がない場合は追加</strong>
              <p>「＋ 品目を追加」フォームからその場で登録できます</p>
            </div>
          </li>
        </ol>
        <button class="onboard-btn" @click="dismissOnboarding">はじめる</button>
      </div>
    </div>
  </Transition>
</template>

<style scoped>
/* ── 初回オンボーディング ── */
.onboard-overlay {
  position: fixed;
  inset: 0;
  background: rgba(15, 23, 42, 0.72);
  backdrop-filter: blur(4px);
  z-index: 5000;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
}

.onboard-card {
  background: #fff;
  border-radius: 20px;
  padding: 28px 24px 24px;
  width: 100%;
  max-width: 400px;
  box-shadow: 0 20px 60px rgba(0,0,0,0.3);
  animation: onboardIn 0.35s cubic-bezier(0.34, 1.56, 0.64, 1);
}

@keyframes onboardIn {
  from { transform: scale(0.88) translateY(20px); opacity: 0; }
  to   { transform: scale(1)    translateY(0);    opacity: 1; }
}

.onboard-title {
  font-size: 18px;
  font-weight: 800;
  color: var(--text);
  text-align: center;
  margin-bottom: 22px;
  letter-spacing: -0.02em;
}

.onboard-steps {
  list-style: none;
  padding: 0;
  margin: 0 0 22px;
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.onboard-step {
  display: flex;
  align-items: flex-start;
  gap: 14px;
}

.onboard-icon {
  font-size: 22px;
  width: 38px;
  height: 38px;
  background: #f0f6ff;
  border-radius: 10px;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  line-height: 1;
}

.onboard-step strong {
  display: block;
  font-size: 14px;
  font-weight: 700;
  color: var(--text);
  margin-bottom: 2px;
}

.onboard-step p {
  font-size: 12px;
  color: var(--text-muted);
  margin: 0;
  line-height: 1.5;
}

.onboard-btn {
  width: 100%;
  padding: 15px;
  background: var(--accent);
  color: var(--on-accent);
  border: none;
  border-radius: 14px;
  font-size: 16px;
  font-weight: 800;
  cursor: pointer;
  letter-spacing: 0.02em;
  -webkit-tap-highlight-color: transparent;
  transition: opacity 0.15s;
}
.onboard-btn:active { opacity: 0.85; }

.onboard-enter-active { transition: opacity 0.2s ease; }
.onboard-leave-active { transition: opacity 0.25s ease; }
.onboard-enter-from,
.onboard-leave-to     { opacity: 0; }
</style>
