<script setup>
import AppWordmark from './AppWordmark.vue'
import AppMark from './AppMark.vue'
import RingsBackground from './RingsBackground.vue'
import { ref } from 'vue'
import { shopCode } from '../composables/useStore.js'
import { isTwaApp } from '../utils/appMode.js'

const emit = defineEmits(['started'])

const isTwa   = isTwaApp()
// version はリリースの区切りでしか変わらない。どのビルドかは commit SHA が示す（D-025）
const version  = __APP_VERSION__
const buildSha = __BUILD_SHA__

// ── 店舗コードを持つユーザーのログイン（認証ページのログインタブへ）─────────
function onLogin() {
  emit('started', { hostMode: true })
}

const loading = ref(false)

// ── ホストとして開始（認証フローへ）─────────────────────────────────────────
async function onStart() {
  // hostMode フラグを渡すことで App.vue が認証チェックを行う
  emit('started', { hostMode: true })
}
</script>

<template>
  <div class="lp">
    <!-- 背景にアプリの輪（ホームと同じ・User 2026-11-29） -->
    <RingsBackground />

    <!-- ── メイン ── -->
    <div class="lp-body">
      <!-- ロゴ -->
      <div class="lp-logo">
        <!-- 文字ロゴ（2つめの「o」が輪・User決定 2026-11-29） -->
        <AppWordmark :size="46" class="lp-logo-name" />
        <span class="lp-version">v{{ version }}<template v-if="buildSha"> ({{ buildSha }})</template></span>
      </div>

      <p class="lp-tagline">店舗の在庫と業務を、みんなで</p>

      <!-- アプリ版（TWA）: 無料版の案内＋既存店舗のログイン入口 -->
      <div v-if="isTwa" class="lp-twa-banner">
        <p class="lp-twa-free"><span class="lp-twa-check">✓</span>無料版をご利用いただけます</p>
        <button class="lp-twa-login" @click="onLogin">
          店舗コードをお持ちの方はこちら<span class="lp-twa-login-strong">ログイン ›</span>
        </button>
      </div>

      <!-- ── ホストカード ── -->
      <button
        class="lp-card lp-card-host"
        :disabled="loading"
        @click="onStart"
      >
        <span class="lp-card-icon"><AppMark :size="30" color="#fff" /></span>
        <span class="lp-card-body">
          <span class="lp-card-title">ログイン・店舗の登録</span>
          <span class="lp-card-sub">
            {{ loading ? '準備中...' : shopCode ? `店舗コード: ${shopCode}` : 'オーナーもスタッフもここから' }}
          </span>
        </span>
        <span class="lp-card-arrow">›</span>
      </button>

      <!-- 法的情報・サポート（公開静的ページ。未ログインでも到達できる）-->
      <div class="lp-legal">
        <a href="./privacy.html">プライバシーポリシー</a>
        <span class="lp-legal-sep" aria-hidden="true">·</span>
        <a href="./terms.html">利用規約</a>
        <span class="lp-legal-sep" aria-hidden="true">·</span>
        <a href="./support.html">サポート</a>
      </div>
    </div>

  </div>
</template>

<style scoped>
.lp {
  position: relative;
  overflow: hidden;
  min-height: 100vh;
  background: #f6fafb;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px 20px;
}

.lp-body {
  position: relative;
  z-index: 1;
  width: 100%;
  max-width: 400px;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 12px;
}

/* ── ロゴ ── */
.lp-logo {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  margin-bottom: 4px;
}
/* ── 法的情報リンク ── */
.lp-legal {
  margin-top: 18px;
  text-align: center;
  font-size: 12px;
  color: #7d969c;
  line-height: 2;
}
.lp-legal a {
  color: #4c6a72;
  text-decoration: underline;
  -webkit-tap-highlight-color: transparent;
}
.lp-legal-sep { margin: 0 8px; }

.lp-logo-icon { font-size: 28px; }
.lp-logo-name { flex: none; }
.lp-version {
  font-size: 11px;
  font-weight: 700;
  color: #7d969c;
  background: #edf5f7;
  border-radius: 6px;
  padding: 2px 6px;
  align-self: flex-start;
  margin-top: 2px;
}

.lp-tagline {
  text-align: center;
  font-size: 13px;
  color: #4c6a72;
  margin: 0 0 8px;
}

/* ── アプリ版（TWA）バナー ── */
.lp-twa-banner {
  background: #fff;
  border: 1.5px solid #d6e6ea;
  border-radius: 14px;
  padding: 14px 16px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  box-shadow: 0 2px 8px rgba(0,0,0,0.05);
}

.lp-twa-free {
  margin: 0;
  font-size: 14px;
  font-weight: 700;
  color: #0b2229;
  display: flex;
  align-items: center;
  gap: 8px;
}
.lp-twa-check {
  color: #16a34a;
  font-weight: 900;
}

.lp-twa-login {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  width: 100%;
  padding: 11px 14px;
  background: #f6fafb;
  border: 1px solid #d6e6ea;
  border-radius: 10px;
  font-size: 13px;
  color: #3d5a62;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
  transition: background 0.15s;
}
.lp-twa-login:active { background: #edf5f7; }
.lp-twa-login-strong {
  font-weight: 800;
  color: var(--primary);
  white-space: nowrap;
}

/* ── エラー ── */
/* ── カード共通 ── */
.lp-card {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 18px 20px;
  border-radius: 16px;
  border: 2px solid transparent;
  cursor: pointer;
  width: 100%;
  text-align: left;
  transition: transform 0.15s, box-shadow 0.15s;
  -webkit-tap-highlight-color: transparent;
}
.lp-card:active { transform: scale(0.98); }
.lp-card:disabled { opacity: 0.55; cursor: not-allowed; transform: none; }

.lp-card-host {
  background: var(--primary);
  color: #fff;
  box-shadow: 0 4px 20px rgba(14, 116, 144,0.28);
}
.lp-card-host:hover:not(:disabled) {
  transform: translateY(-2px);
  box-shadow: 0 8px 28px rgba(14, 116, 144,0.36);
}

.lp-card-icon { font-size: 26px; flex-shrink: 0; }

.lp-card-body {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}

.lp-card-title {
  font-size: 16px;
  font-weight: 800;
  line-height: 1.2;
}

.lp-card-sub {
  font-size: 12px;
  opacity: 0.72;
  line-height: 1.4;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.lp-card-arrow {
  font-size: 22px;
  opacity: 0.6;
  flex-shrink: 0;
}

.lp-close-btn {
  background: none;
  border: none;
  font-size: 18px;
  color: #7d969c;
  cursor: pointer;
  padding: 2px 4px;
  flex-shrink: 0;
  -webkit-tap-highlight-color: transparent;
}

/* ── デスクトップ（>= 1024px）──
   スマホでは画面いっぱいの縦積みで成立するが、PCだと幅400pxの要素が
   広い余白に浮くだけになる。白いカードに載せて「置かれている」状態にする。 */
@media (min-width: 1024px) {
  .lp {
    background:
      radial-gradient(1100px 520px at 50% -10%, var(--primary-weak) 0%, transparent 62%),
      #f6fafb;
    padding: 40px;
  }

  .lp-body {
    max-width: 448px;
    background: #fff;
    border: 1px solid var(--border);
    border-radius: 20px;
    padding: 36px 34px 30px;
    box-shadow: 0 18px 48px rgba(15, 23, 42, 0.09);
  }

  .lp-logo { margin-bottom: 2px; }
  .lp-logo-icon { font-size: 32px; }
  .lp-logo-name { font-size: 25px; }
  .lp-tagline { margin-bottom: 6px; }

  .lp-card { padding: 20px 22px; }
  .lp-legal { margin-top: 22px; }
  .lp-legal a { text-decoration-color: #bfd6dc; }
  .lp-legal a:hover { color: var(--primary); text-decoration-color: currentColor; }

  .lp-card:focus-visible,
  .lp-close-btn:focus-visible,
  .lp-twa-login:focus-visible {
    outline: 2px solid var(--primary);
    outline-offset: 2px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .lp-card, .lp-card-host { transition: none; }
  .lp-card:active { transform: none; }
  .lp-card-host:hover:not(:disabled) { transform: none; }
}

</style>
