<script setup lang="ts">
import type { IScannerControls } from '@zxing/browser'
import { isRecord } from '../composables/configShape.js'
import { errorText } from '../utils/errorText.js'
import LineIcon from './LineIcon.vue'
import { useEscapeKey } from '../composables/useEscapeKey.js'
import { ref, onMounted, onUnmounted } from 'vue'

const emit = defineEmits(['scanned', 'close'])
// 戻る・Escape で閉じる（モーダルの層）
useEscapeKey(() => emit('close'))

// recentCode: 直前に読み取ったコード。連続スキャンで同じ商品を即再検出しないよう、
// カメラ再起動から一定時間このコードだけ無視する（別コードは即読み取り可能）。
const props = defineProps({
  recentCode: { type: String, default: '' },
})

const videoRef = ref<HTMLVideoElement | null>(null)
const status   = ref('loading') // 'loading' | 'scanning' | 'error'
const errorMsg = ref('')

let _controls: IScannerControls | null = null   // decodeFromConstraints が返す止め口
let _stopped  = false
let _startAt = 0
const RECENT_IGNORE_MS = 2000

async function start() {
  try {
    const { BrowserMultiFormatReader } = await import('@zxing/browser')
    const reader = new BrowserMultiFormatReader()
    _startAt = Date.now()
    status.value = 'scanning'

    const controls = await reader.decodeFromConstraints(
      { video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } } },
      videoRef.value ?? undefined,
      (result) => {
        if (result) {
          const text = result.getText()
          // 直前と同じコードは再起動直後の一定時間だけ無視（同一商品の連続誤検出を防ぐ）
          if (text === props.recentCode && Date.now() - _startAt < RECENT_IGNORE_MS) return
          if (navigator.vibrate) navigator.vibrate(35)   // 読み取り成功を触覚で通知
          emit('scanned', text)
          stop()
        }
      }
    )
    // 立ち上がる前に閉じた・読めたときは、ここで止める
    if (_stopped) controls.stop()
    else _controls = controls
  } catch (e) {
    status.value = 'error'
    if (isRecord(e) && e.name === 'NotAllowedError') {
      errorMsg.value = 'カメラへのアクセスが拒否されました。\nブラウザ設定でカメラを許可してください。'
    } else {
      errorMsg.value = 'カメラを起動できませんでした。\n' + errorText(e, '')
    }
  }
}

function stop() {
  _stopped = true
  if (_controls) { _controls.stop(); _controls = null }
}

onMounted(start)
onUnmounted(stop)
</script>

<template>
  <div class="barcode-overlay pt-sheet" @click.self="$emit('close')">
    <div class="barcode-sheet">
      <div class="barcode-header">
        <span class="barcode-title">バーコードをスキャン</span>
        <button class="barcode-close" aria-label="閉じる" @click="$emit('close')"><LineIcon name="close" /></button>
      </div>

      <!-- カメラビューファインダー -->
      <div class="barcode-viewer">
        <video
          ref="videoRef"
          class="barcode-video"
          autoplay
          muted
          playsinline
        ></video>

        <!-- スキャンライン（アニメーション） -->
        <div v-if="status === 'scanning'" class="scan-overlay">
          <div class="scan-frame">
            <div class="scan-line"></div>
          </div>
        </div>

        <!-- ローディング -->
        <div v-if="status === 'loading'" class="scan-msg">
          <div class="scan-spinner"></div>
          <p>カメラを起動中...</p>
        </div>

        <!-- エラー -->
        <div v-if="status === 'error'" class="scan-error">
          <div class="scan-error-icon"><LineIcon name="camera" /></div>
          <p class="scan-error-msg">{{ errorMsg }}</p>
          <button class="btn btn-primary scan-retry-btn" @click="stop(); start()">再試行</button>
        </div>
      </div>

      <p class="barcode-hint">JAN / EAN バーコードをカメラに向けてください</p>

      <button class="btn btn-secondary barcode-cancel" @click="$emit('close')">キャンセル</button>
    </div>
  </div>
</template>

<style scoped>
.barcode-overlay {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.75);
  z-index: 9000;
  display: flex;
  align-items: flex-end;
}

.barcode-sheet {
  width: 100%;
  background: var(--surface, white);
  border-radius: 20px 20px 0 0;
  padding: 16px 16px 32px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.barcode-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 4px;
}

.barcode-title {
  font-size: 16px;
  font-weight: 800;
  color: var(--text);
}

.barcode-close {
  width: 32px;
  height: 32px;
  border: none;
  background: #edf5f7;
  border-radius: 50%;
  font-size: 14px;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--text-muted);
  -webkit-tap-highlight-color: transparent;
}

.barcode-viewer {
  position: relative;
  width: 100%;
  aspect-ratio: 4/3;
  background: #000;
  border-radius: 14px;
  overflow: hidden;
}

.barcode-video {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.scan-overlay {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
}

.scan-frame {
  width: 70%;
  height: 40%;
  border: 2.5px solid rgba(255, 255, 255, 0.8);
  border-radius: 12px;
  position: relative;
  overflow: hidden;
}

.scan-frame::before,
.scan-frame::after {
  content: '';
  position: absolute;
  width: 20px;
  height: 20px;
  border-color: var(--primary-bright);
  border-style: solid;
  border-width: 0;
}

.scan-frame::before {
  top: -2px; left: -2px;
  border-top-width: 4px; border-left-width: 4px;
  border-radius: 4px 0 0 0;
}

.scan-frame::after {
  bottom: -2px; right: -2px;
  border-bottom-width: 4px; border-right-width: 4px;
  border-radius: 0 0 4px 0;
}

@keyframes scan {
  0%   { top: 0; }
  50%  { top: calc(100% - 3px); }
  100% { top: 0; }
}

.scan-line {
  position: absolute;
  left: 0;
  right: 0;
  height: 3px;
  background: linear-gradient(90deg, transparent, var(--primary-bright), transparent);
  animation: scan 2s linear infinite;
}

.scan-msg {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  color: white;
  font-size: 14px;
}

@keyframes spin { to { transform: rotate(360deg); } }
.scan-spinner {
  width: 32px;
  height: 32px;
  border: 3px solid rgba(255, 255, 255, 0.3);
  border-top-color: white;
  border-radius: 50%;
  animation: spin 0.8s linear infinite;
}

.scan-error {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 20px;
  background: rgba(0,0,0,0.7);
  color: white;
  text-align: center;
}

.scan-error-icon { font-size: 36px; }
.scan-error-msg  { font-size: 13px; line-height: 1.5; white-space: pre-line; }
.scan-retry-btn  { margin-top: 6px; }

.barcode-hint {
  font-size: 13px;
  color: var(--text-muted);
  text-align: center;
  margin: 0;
}

.barcode-cancel {
  width: 100%;
}
</style>
