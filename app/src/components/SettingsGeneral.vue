<script setup lang="ts">
// 設定シートの「各種設定」の項目（端末名・通知・天気・操作の説明・表示のリセット・
// アプリ情報・利用状況の共有・規約・アカウント）。どれを出すかは section で決まる
import LineIcon from './LineIcon.vue'
import { ref, computed } from 'vue'
import { askConfirm } from '../composables/askConfirm.js'
import { useWeather, markWeatherAsked, disableWeather } from '../composables/useWeather.js'
import { hiddenHintCount, restoreHints } from '../composables/useHints.js'
import { deviceId, storedDeviceName, staffIdentity, ownerIdentity, setDeviceName } from '../composables/useDeviceId.js'
import NotifySettings from './NotifySettings.vue'
import LoadingSpinner from './LoadingSpinner.vue'
import { isAuthenticated, currentRole } from '../composables/useAuth.js'
import { showDeleteAccount } from '../composables/appMenuState.js'
import {
  ANALYTICS_ENABLED,
  ANALYTICS_RETENTION_DAYS,
  analyticsConsent,
  setAnalyticsConsent,
} from '../utils/analytics.js'
import { showsSection } from '../utils/settingsSections'
import { isRecord } from '../composables/configShape'
import pkg from '../../package.json'

const props = defineProps<{ section: string; isGuest: boolean }>()
const emit = defineEmits<{ close: [] }>()

const _show = (s: string) => showsSection(props.section, s)
// ログイン中の人・天気の場所の名前（JS の側は型を持たないので、ここで読める形か確かめる）
const nameOf = (v: unknown): string => (isRecord(v) && typeof v.name === 'string' ? v.name : '')

// カレンダーの天気（位置情報）。表示する・更新する・やめる
const { state: weatherState, requestGeolocation } = useWeather()
const weatherBusy = ref(false)
const weatherError = ref('')
async function onWeatherOn() {
  weatherBusy.value = true; weatherError.value = ''
  try { await requestGeolocation() } catch { weatherError.value = '位置情報を取得できませんでした（端末の設定で位置情報を許可してください）' }
  finally { weatherBusy.value = false; markWeatherAsked() }
}
function onWeatherOff() { disableWeather(); markWeatherAsked(); weatherError.value = '' }

// ── 端末名 ───────────────────────────────────────────────────────────────────
const deviceNameInput = ref(storedDeviceName.value)

function saveDeviceName() {
  setDeviceName(deviceNameInput.value)
}

function saveAndClose() {
  setDeviceName(deviceNameInput.value)
  emit('close')
}

// ── アカウント削除（設定を閉じて削除モーダルを開く）───────────────────────────
function openDeleteAccount() {
  showDeleteAccount.value = true
  emit('close')
}

// ── 安全なキャッシュ削除（アプリ本体の古いファイルのみ・業務データは無傷）──────
const appVersion = pkg.version
// どのビルドかは commit SHA が示す。version はリリースの区切りでしか変わらない（D-025）
const buildSha = __BUILD_SHA__
const clearingCache = ref(false)
const analyticsBusy = ref(false)
const analyticsActive = computed(() => ANALYTICS_ENABLED && analyticsConsent.value === 'granted')

async function toggleAnalyticsConsent() {
  if (!ANALYTICS_ENABLED || analyticsBusy.value) return
  analyticsBusy.value = true
  try {
    await setAnalyticsConsent(!analyticsActive.value)
  } finally {
    analyticsBusy.value = false
  }
}

async function clearAppCache() {
  if (!await askConfirm({ title: '表示をリセットして読み込み直しますか？', body: 'アプリの表示キャッシュを削除します。\n設定・品目・発注点・履歴などのデータは消えません。', ok: 'リセットする' })) return
  clearingCache.value = true
  try {
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations()
      await Promise.all(regs.map(r => r.unregister()))
    }
    if (window.caches) {
      const keys = await caches.keys()
      await Promise.all(keys.map(k => caches.delete(k)))
    }
  } catch { /* 失敗しても再読込は行う */ }
  location.reload()
}
</script>

<template>
  <!-- 端末名設定 -->
  <div v-if="_show('device')" class="device-section">
    <div class="device-label">端末名（マルチデバイス同期の準備）</div>
    <p v-if="staffIdentity" class="device-staff">
      スタッフとしてログイン中のため、記録には <b>{{ nameOf(staffIdentity) }}</b> と出ます（端末名は使いません）
    </p>
    <!-- オーナーは1人・名前は店に1つ（User決定 2026-10-14）。ここでは変えない（管理 › スタッフでオーナー本人だけ） -->
    <p v-else-if="ownerIdentity" class="device-staff">
      オーナーとしてログイン中のため、どの端末でも記録には <b>{{ nameOf(ownerIdentity) || 'オーナー' }}</b> と出ます。名前は「管理 › スタッフ」で変えられます
    </p>
    <div v-else class="device-row">
      <input
        v-model="deviceNameInput"
        type="text"
        class="device-input"
        placeholder="例: Aさん・厨房・ホール"
        maxlength="20"
        @blur="saveDeviceName"
        @keyup.enter="saveAndClose"
      />
      <button class="device-save-btn" @click="saveAndClose">保存</button>
    </div>
    <div class="device-id-row">
      <span class="device-id-label">端末ID：</span>
      <span class="device-id-value">{{ deviceId.slice(0, 8) }}…</span>
    </div>
  </div>

  <!-- 通知（端末ごと。月末・やること・発注の締切など・User決定 2026-10-05） -->
  <div v-if="_show('push')" class="notif-section">
    <div class="device-label">通知</div>
    <NotifySettings />
  </div>

  <!-- カレンダーの天気（初めてカレンダーを開いたときに一度だけ訊く。変更はここから・User決定 2026-10-04） -->
  <div v-if="_show('weather')" class="device-section">
    <div class="device-label">カレンダーの天気</div>
    <p class="cache-note">
      <template v-if="weatherState.loc">表示中：{{ nameOf(weatherState.loc) || '現在地' }}</template>
      <template v-else>表示していません</template>
      <template v-if="weatherError"> ・ {{ weatherError }}</template>
    </p>
    <div class="wx-set">
      <button class="cache-btn" :disabled="weatherBusy" @click="onWeatherOn">{{ weatherBusy ? '取得しています…' : weatherState.loc ? '現在地で更新' : '現在地で表示する' }}</button>
      <button v-if="weatherState.loc" class="cache-btn" :disabled="weatherBusy" @click="onWeatherOff">表示しない</button>
    </div>
  </div>

  <!-- ✕ で消した操作の説明・おすすめを戻す（端末ごとの記憶） -->
  <div v-if="_show('hints')" class="device-section">
    <div class="device-label">操作の説明</div>
    <p class="cache-note"><LineIcon name="close" /> で消した説明や「あとで」にしたおすすめを、この端末でもう一度表示します。</p>
    <button class="cache-btn" :disabled="!hiddenHintCount" @click="restoreHints">
      <span>{{ hiddenHintCount ? `消した説明 ${hiddenHintCount}件を元に戻す` : '消した説明はありません' }}</span>
    </button>
  </div>

  <!-- 表示キャッシュの削除（安全版・業務データは消えません） -->
  <div v-if="_show('cache')" class="device-section">
    <div class="device-label">表示の不具合をリセット</div>
    <p class="cache-note">アプリの表示が古い・崩れる・更新が反映されないときに使います。<b>設定・品目・発注点・履歴などのデータは消えません。</b></p>
    <button class="cache-btn" :disabled="clearingCache" @click="clearAppCache">
      <LoadingSpinner v-if="clearingCache" size="sm" inline label="再読み込み中" />
      <span>{{ clearingCache ? '再読み込み中…' : '表示キャッシュを削除して再読込' }}</span>
    </button>
  </div>

  <!-- アプリ情報 -->
  <div v-if="_show('info')" class="device-section app-info">
    <div class="device-label">アプリ情報</div>
    <div class="info-row"><span class="info-key">バージョン</span><span class="info-val">v{{ appVersion }}<template v-if="buildSha"> ({{ buildSha }})</template></span></div>
  </div>

  <div v-if="_show('analytics')" class="device-section analytics-section">
    <div class="device-label">匿名の利用状況の共有</div>
    <p class="analytics-note">
      セッションの開始・完了、追加方法、音声機能の利用、レビュー評価だけをPostHog EUへ送信し、
      最長{{ ANALYTICS_RETENTION_DAYS }}日保存します。店舗コード、PIN、品目・数量・価格、位置情報、
      自由記述、画面録画は送信しません。任意で、いつでもOFFにできます。
    </p>
    <div class="analytics-row">
      <span class="analytics-status">
        {{ !ANALYTICS_ENABLED ? '現在は収集していません' : (analyticsActive ? '同意済み・送信中' : '送信しません') }}
      </span>
      <button
        class="notif-toggle"
        :class="{ on: analyticsActive }"
        :disabled="!ANALYTICS_ENABLED || analyticsBusy"
        :aria-pressed="analyticsActive"
        @click="toggleAnalyticsConsent"
      >{{ analyticsActive ? 'ON' : 'OFF' }}</button>
    </div>
    <p v-if="!ANALYTICS_ENABLED" class="analytics-disabled-note">
      PostHog project設定と公開文書の更新が完了するまでは有効化されません。
    </p>
  </div>

  <!-- 法的情報・サポート（公開静的ページ。同じ配信元なので相対URLで到達できる）-->
  <div v-if="_show('legal')" class="device-section legal-section">
    <div class="device-label">法的情報・サポート</div>
    <a class="legal-link" href="./privacy.html" target="_blank" rel="noopener">プライバシーポリシー</a>
    <a class="legal-link" href="./terms.html" target="_blank" rel="noopener">利用規約</a>
    <a class="legal-link" href="./support.html" target="_blank" rel="noopener">サポート・お問い合わせ</a>
    <p class="legal-note">
      アカウントを削除せずに、この端末に残るデータを消す方法は
      <a href="./support.html" target="_blank" rel="noopener">サポートページ</a>で説明しています。
      （端末ID・端末名・天気の位置情報は、アカウント削除時に自動で消去されます）
    </p>
  </div>

  <!-- アカウント削除（認証済みのみ・ゲスト非表示）-->
  <div v-if="_show('account') && isAuthenticated && !props.isGuest" class="danger-section">
    <div class="danger-label">アカウントの削除</div>
    <p class="danger-note">
      店舗アカウントと、品目・棚卸・発注・入出庫・履歴・設定などのすべてのデータを削除します。
      <b>削除すると元に戻せません。</b>
    </p>
    <!-- 店ごと消せるのはオーナーだけ（User決定 2026-11-02・サーバーも 403 owner_only で断る） -->
    <button v-if="currentRole === 'owner'" class="danger-btn" @click="openDeleteAccount">アカウントを削除する…</button>
    <p v-else class="danger-note">アカウントの削除はオーナーだけができます。</p>
  </div>
</template>

<style scoped>
/* キャッシュ削除・アプリ情報 */
.cache-note { font-size: 11px; color: var(--text-muted); margin: 4px 0 10px; line-height: 1.6; }
.cache-note b { color: var(--text); }
.cache-btn {
  width: 100%; padding: 10px; border: 1.5px solid var(--border);
  background: #fff; color: var(--text); border-radius: 10px;
  font-size: 13px; font-weight: 700; cursor: pointer;
}
.cache-btn:active { background: #edf5f7; }
.cache-btn:disabled { opacity: 0.5; cursor: default; }
.wx-set { display: flex; gap: 8px; }
/* PRIV-001 analytics同意 */
.analytics-note,
.analytics-disabled-note {
  font-size: 11px;
  color: var(--text-muted);
  margin: 4px 0 10px;
  line-height: 1.6;
}
.analytics-disabled-note { margin: 8px 0 0; }
.analytics-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.analytics-status { font-size: 13px; color: var(--text); font-weight: 600; }
/* 法的情報・サポート */
.legal-link {
  display: block;
  padding: 9px 0;
  font-size: 13px;
  font-weight: 600;
  color: var(--primary);
  text-decoration: none;
  border-bottom: 1px solid var(--border);
  -webkit-tap-highlight-color: transparent;
}
.legal-link:last-of-type { border-bottom: none; }
.legal-link::after { content: ''; display: inline-block; vertical-align: -.2em; width: 1.1em; height: 1.1em; background: var(--text-muted); -webkit-mask: var(--ic-right) center/contain no-repeat; mask: var(--ic-right) center/contain no-repeat; }
.legal-note { font-size: 11px; color: var(--text-muted); margin: 8px 0 0; line-height: 1.6; }
.legal-note a { color: var(--primary); }

.app-info .info-row { display: flex; align-items: center; justify-content: space-between; }
.info-key { font-size: 13px; color: var(--text-muted); }
.info-val { font-size: 13px; font-weight: 700; color: var(--text); font-family: monospace; }

/* 端末名設定 */
.device-staff { margin: 4px 0 8px; font-size: 13px; color: var(--text-muted, #4c6a72); line-height: 1.6; }
.device-section {
  margin-bottom: 16px;
  padding: 12px 14px;
  background: #f6fafb;
  border: 1.5px solid var(--border);
  border-radius: 12px;
}

.device-label {
  font-size: 12px;
  font-weight: 700;
  color: var(--text-muted);
  margin-bottom: 8px;
}

.device-row {
  display: flex;
  gap: 8px;
  margin-bottom: 6px;
}

.device-input {
  flex: 1;
  border: 1.5px solid var(--border);
  border-radius: 8px;
  padding: 8px 12px;
  font-size: 14px;
  color: var(--text);
  background: white;
  outline: none;
  font-family: inherit;
}
.device-input:focus { border-color: var(--primary); }

.device-save-btn {
  padding: 8px 14px;
  font-size: 13px;
  font-weight: 700;
  background: var(--accent);
  color: var(--on-accent);
  border: none;
  border-radius: 8px;
  cursor: pointer;
  flex-shrink: 0;
}
.device-save-btn:active { opacity: 0.8; }

.device-id-row {
  display: flex;
  align-items: center;
  gap: 4px;
}
.device-id-label { font-size: 11px; color: var(--text-muted); }
.device-id-value  { font-size: 11px; color: var(--text-muted); font-family: monospace; }

/* 通知設定 */
.notif-section {
  margin-bottom: 16px;
  padding: 12px 14px;
  background: #f6fafb;
  border: 1.5px solid var(--border);
  border-radius: 12px;
}

.notif-toggle {
  flex-shrink: 0;
  min-width: 52px;
  padding: 7px 12px;
  font-size: 13px;
  font-weight: 700;
  border-radius: 20px;
  border: 2px solid var(--border);
  background: #e5e7eb;
  color: #6b7280;
  cursor: pointer;
  transition: background 0.2s, color 0.2s, border-color 0.2s;
  -webkit-tap-highlight-color: transparent;
}
.notif-toggle.on {
  background: var(--accent);
  color: var(--on-accent);
  border-color: var(--accent);
}
.notif-toggle:disabled { opacity: 0.6; cursor: default; }

/* アカウント削除（危険操作）*/
.danger-section {
  margin-bottom: 16px;
  padding: 12px 14px;
  background: #fef2f2;
  border: 1.5px solid #fecaca;
  border-radius: 12px;
}
.danger-label { font-size: 12px; font-weight: 800; color: var(--danger); margin-bottom: 6px; }
.danger-note { font-size: 11px; color: #7f1d1d; margin: 0 0 10px; line-height: 1.6; }
.danger-note b { color: var(--danger); }
.danger-btn {
  width: 100%; padding: 10px;
  border: 1.5px solid var(--danger);
  background: #fff; color: var(--danger);
  border-radius: 10px;
  font-size: 13px; font-weight: 700; cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}
.danger-btn:active { background: #fee2e2; }
</style>
