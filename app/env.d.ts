// 画面の型の宣言（TS-001 段階0b）。Vite が埋め込む値・仮想モジュール・.vue の読み込み
/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/vue" />

interface ImportMetaEnv {
  readonly VITE_SYNC_WORKER_URL?: string
  readonly VITE_POSTHOG_KEY?: string
  readonly VITE_POSTHOG_HOST?: string
  readonly VITE_POSTHOG_ENABLED?: string
  readonly VITE_DEPLOYMENT_CHANNEL?: string
  readonly VITE_REVIEW_PLAN?: string
}
interface ImportMeta {
  readonly env: ImportMetaEnv
}

// vite.config.mjs の define
declare const __APP_VERSION__: string
declare const __BUILD_SHA__: string

declare module '*.vue' {
  import type { DefineComponent } from 'vue'
  const component: DefineComponent<object, object, unknown>
  export default component
}
