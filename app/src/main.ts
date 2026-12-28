import { createApp } from 'vue'
import App from './App.vue'
import './style.css'
import { initAnalytics } from './utils/analytics.js'
import { installMapGetOrInsert } from './utils/mapGetOrInsert.js'
import { installErrorReporting } from './utils/errorReport.js'
import { installExitMotion } from './utils/exitMotion.js'
import { installFold } from './utils/fold'
import { installAccent } from './composables/useAccent'
import { installAppHeight } from './utils/appHeight.js'
import { installIosInputZoom } from './utils/iosInputZoom'

// pdfjs が出荷ブラウザにまだ無いメソッドを素で呼ぶ。PDFを読む前に穴を埋める。
installMapGetOrInsert()
installAccent()   // ボタンの色（描く前に当てる）
installAppHeight()   // 画面の高さを測る（下のボタンが見切れないように）
installIosInputZoom()   // iOS だけ、入力欄に触れたときの自動の拡大を止める（指の拡大は許す・UX-02）

void initAnalytics()
const app = createApp(App)
installErrorReporting(app)   // エラーを自前の Worker へ（OBS-001）
app.mount('#app')
installExitMotion()   // 閉じるときの動き（D-066）
installFold()   // 折りたたみの開閉の動き
