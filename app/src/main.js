import { createApp } from 'vue'
import App from './App.vue'
import './style.css'
import { initAnalytics } from './utils/analytics.js'
import { installMapGetOrInsert } from './utils/mapGetOrInsert.js'
import { installErrorReporting } from './utils/errorReport.js'
import { installExitMotion } from './utils/exitMotion.js'

// pdfjs が出荷ブラウザにまだ無いメソッドを素で呼ぶ。PDFを読む前に穴を埋める。
installMapGetOrInsert()

void initAnalytics()
const app = createApp(App)
installErrorReporting(app)   // エラーを自前の Worker へ（OBS-001）
app.mount('#app')
installExitMotion()   // 閉じるときの動き（D-066）
