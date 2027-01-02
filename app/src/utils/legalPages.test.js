// @vitest-environment node
// ↑ ブラウザの機能を使わないテスト。jsdom の用意を省いて速く回す（関門の時間）
import { describe, it, expect } from 'vitest'
import { readFileSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'

// 公開legalページ（PLAY-004 後半）の回帰テスト。
// 目的は3つ:
//  1. Google Play が要求する公開ページが実際に配信物（app/public）へ存在し、必要な記載を持つこと
//  2. 実装と食い違う古い記載（決済委託先・行動分析・1年/90日保持）が復活しないこと
//  3. 正本（docs/legal）と公開HTML（app/public）が同じ事実を述べ続けること
// 文面を更新するときは、このテストが要求する事実を満たしたまま2か所を揃える（landing/ のコピーは 2026-12-05 にやめた）。

// vitest は app/ を cwd として実行する（jsdom 環境では import.meta.url が file: とは限らない）
const root = resolve(process.cwd(), '..')
const read = (rel) => readFileSync(resolve(root, rel), 'utf8')
const exists = (rel) => existsSync(resolve(root, rel))

// DS-08 で統一する連絡先。変更時はここと全ページを同時に更新する。
const CONTACT = 'ss_inventory@outlook.com'
// 統一前のもう一方（VAPID default）。公開文書に混在してはいけない。
const OTHER_CONTACT = 'support@tanaoro.com'

const PUBLIC_PAGES = ['app/public/privacy.html', 'app/public/terms.html', 'app/public/support.html']
const ALL_HTML = PUBLIC_PAGES
const LEGAL_DOCS = ['docs/legal/privacy-policy.md', 'docs/legal/terms.md']

describe('公開legalページ: 配信物としての存在と体裁', () => {
  it('Pages CSPはproductionと分離Pro ReviewのWorkerだけを明示許可する', () => {
    const headers = read('app/public/_headers')
    expect(headers).toContain('connect-src')
    expect(headers).toContain('https://inventory-sync.yuya-takaki.workers.dev')
    expect(headers).toContain('wss://inventory-sync.yuya-takaki.workers.dev')
    expect(headers).toContain('https://inventory-sync-pro-review.yuya-takaki.workers.dev')
    expect(headers).toContain('wss://inventory-sync-pro-review.yuya-takaki.workers.dev')
    expect(headers).toContain('https://eu.i.posthog.com')
    expect(headers).not.toContain('https://us.i.posthog.com')
    expect(headers).not.toContain('posthog-assets')
  })

  // 品目の写真は Worker の /img/... から <img> で読む。img-src に無いと画像が壊れて表示される
  // （2026-10-03 本番で発生。ローカルの vite には CSP が無いため気付けなかった）
  it('Pages CSPの img-src に写真を返す Worker（本番・Pro Review）が入っている', () => {
    const imgSrc = read('app/public/_headers').match(/img-src([^;]*)/)?.[1] ?? ''
    expect(imgSrc).toContain('https://inventory-sync.yuya-takaki.workers.dev')
    expect(imgSrc).toContain('https://inventory-sync-pro-review.yuya-takaki.workers.dev')
  })

  it('添付した音声は blob で鳴らす。CSP の media-src で許す', () => { expect(read('app/public/_headers')).toContain("media-src 'self' blob:;") })

  it.each(PUBLIC_PAGES)('%s が app/public にあり、Pages にそのまま配信される', (p) => {
    expect(exists(p)).toBe(true)
    expect(read(p).length).toBeGreaterThan(1000)
  })

  it.each(ALL_HTML)('%s はモバイル表示に必要な viewport と言語指定を持つ', (p) => {
    const html = read(p)
    expect(html).toContain('<html lang="ja">')
    expect(html).toContain('name="viewport"')
    expect(html).toContain('width=device-width')
    // 横スクロールを起こさないため、表は独自のスクロール領域に入れる
    if (html.includes('<table')) expect(html).toContain('class="scroll"')
  })

  it.each(ALL_HTML)('%s は外部リソースを読み込まない（CSP self のまま表示できる）', (p) => {
    const html = read(p)
    expect(html).not.toMatch(/<script/i)
    expect(html).not.toMatch(/src="https?:\/\//i)
    expect(html).not.toMatch(/<link[^>]+href="https?:\/\//i)
  })

  it.each([...ALL_HTML, ...LEGAL_DOCS])('%s はアプリ名と統一した問い合わせ先を示す', (p) => {
    const text = read(p)
    // Play の要件: 公開リソースに store listing のアプリ名（または開発者名）を示す
    expect(text).toContain('pantops')
    expect(text).toContain(CONTACT)
    expect(text).not.toContain(OTHER_CONTACT)
  })
})

describe('公開legalページ: 実装と一致しない記載が復活しない', () => {
  it.each([...ALL_HTML, ...LEGAL_DOCS])('%s に旧い保持期間・決済委託先・分析SDKの記載がない', (p) => {
    const text = read(p)
    // 旧policy: 操作ログ1年 / アクセスログ90日（実装は DO 24時間・失敗記録 最長約24時間15分）
    // 「90日」はアプリを開いていた時間（スタッフ機能・migration 0025）の保持期間としてだけ使う
    expect(text.replaceAll('90日間。それより古い記録は削除します', '')).not.toContain('90日')
    expect(text).not.toContain('1年間')
    // Stripe は未実装。委託先として列挙しない（「利用していません」の言及だけ許容する）
    expect(text).not.toContain('Stripe, Inc.')
    // PostHogは既定buildで無効。有効化前は委託先・分析基盤として列挙しない
    expect(text).not.toMatch(/PostHog[^等）]*(?:へ送信|に送信|を利用しています)/)
  })
})

describe('公開legalページ: 実装事実の記載', () => {
  const privacyCopies = ['app/public/privacy.html', 'docs/legal/privacy-policy.md']

  it.each(privacyCopies)('%s が実装どおりの保持期間を述べている', (p) => {
    const text = read(p)
    expect(text).toContain('約24時間15分')   // login/IP 失敗記録（15分判定窓＋日次cleanup）
    expect(text).toContain('7日間')           // 削除receipt / 匿名tombstone
    expect(text).toContain('復元可能な期間は7日間') // D1 Time Travel（Free plan）
    expect(text).toContain('Freeプランでは3日間')  // Workers Logs
    expect(text).toContain('200件')           // DO の chat / 操作履歴
    expect(text).toContain('30日')            // 認証トークン
  })

  // RET-001・D-061: 業務データは使っている限り残す。消すのは2年使われず有料の契約もない店だけ（個別の知らせはできないと明記）
  it.each(privacyCopies)('%s が使われていない店舗の削除（2年・有料は消さない・数え直し）を述べている', (p) => {
    const text = read(p)
    expect(text).toContain('使っている限り、期間を区切って削除することはありません')
    expect(text).toContain('使われていない店舗の削除（2027年2月1日から）')
    expect(text).toContain('有料の契約もない店舗')
    expect(text).toContain('そこから数え直します')
    expect(text).toContain('削除の前に個別のお知らせはできません')
    expect(text).not.toContain('記録の日から3年')
  })

  it.each(privacyCopies)('%s が任意権限の発生条件と端末内データを説明している', (p) => {
    const text = read(p)
    expect(text).toContain('現在地で天気を表示')  // 位置情報は自動取得しない
    expect(text).toContain('Web Speech API')      // 音声はブラウザ/OS側で処理され得る
    expect(text).toContain('端末内で解析')        // camera / file は送信しない
    expect(text).toContain('端末ID')              // 端末に保存される情報として列挙する
  })

  it.each(privacyCopies)('%s が共有URLで金額を含む完了結果を公開することを説明している', (p) => {
    const text = read(p)
    expect(text).toContain('共有URLを知っている人')
    expect(text).toContain('単価')
    expect(text).toContain('合計金額')
    expect(text).toContain('ログインなしで3日間')
  })

  it.each(privacyCopies)('%s がスタッフ機能の名前・暗証番号と、管理者だけが見るアプリを開いていた時間を説明している', (p) => {
    const text = read(p)
    expect(text).toContain('スタッフの暗証番号（ハッシュ化）')
    expect(text).toContain('アプリを開いていた時間（スタッフ機能）')
    expect(text).toContain('見られるのは店舗の管理者とオーナーだけ')
    expect(text).toContain('90日間。それより古い記録は削除します')
    expect(text).toContain('（削除済み）')
  })

  it.each(privacyCopies)('%s が AI との接続で渡る情報と、業務の添付・自分のみ・全員完了・お知らせを説明している', (p) => {
    const text = read(p)
    for (const s of ['AIとの接続（任意）', '接続しない限り、この送信は発生しません', '渡さない情報', 'すでに渡った情報は本サービスから削除できません',
      '管理者またはオーナーがAIサービスを接続し、情報の読み取りを許可した場合', '業務に添付したファイル', '「自分のみ」の業務', '「全員完了」の業務', '誰が読んだかの記録',
      '位置情報などの付加情報は、送る前に取り除きます', '元に戻せる30日']) expect(text).toContain(s)
  })

  it.each(privacyCopies)('%s が品目写真のR2保存と認証なし画像URLを説明している', (p) => {
    const text = read(p)
    expect(text).toContain('Cloudflare R2')
    expect(text).toContain('品目の写真')
    expect(text).toContain('推測困難な画像ID')
    expect(text).toContain('ログインを要求しない')
    expect(text).toContain('共有画面には、現在、品目の写真を表示しません')
  })


  const termsCopies = ['app/public/terms.html', 'docs/legal/terms.md']

  it.each(termsCopies)('%s が現在の料金実装（決済なし）を述べている', (p) => {
    const text = read(p)
    expect(text).toContain('無料プランのみ')
    expect(text).toContain('店舗コードを1つ発行')
    expect(text).toContain('固定上限を設けていません')
    expect(text).not.toContain('接続端末2台')
    expect(text).not.toContain('登録品目150件')
    expect(text).not.toContain('直近3回を上限')
    expect(text).toContain('決済機能を提供しておらず')
    expect(text).toContain('自動的に有料へ切り替わることもありません')
    expect(text).not.toContain('前払い')
  })

  // 正本(docs/legal)と公開HTMLで条文の事実がずれないこと。
  // markup が違うため行単位では比較できないので、齟齬が出た条文の要点を固定する。
  it.each(termsCopies)('%s の終了通知・免責・規約変更が正本と公開HTMLで一致している', (p) => {
    const text = read(p)
    // 第6条3 / 第11条3: 連絡先を保持しない実装のため「個別通知」ではなく「掲示」
    expect(text).toContain('終了の30日前までに本サービス上へ掲示します')
    expect(text).toContain('掲示の30日前までに本サービス上でお知らせします')
    expect(text).not.toContain('利用者へ通知します')
    // 第7条2/5: 全部免責は消費者契約法8条で無効となり得るため「一切の」を置かない
    expect(text).not.toContain('一切の責任を負いません')
    // 第2条: 用語を「操作履歴」に統一
    expect(text).toContain('操作履歴等')
    expect(text).not.toContain('操作ログ等')
  })

  const supportCopies = ['app/public/support.html']

  it.each(supportCopies)('%s が端末内データの消去手順を持つ（DS-02 の説明導線）', (p) => {
    const text = read(p)
    expect(text).toContain('この端末に残るデータの消去')
    expect(text).toContain('サイトデータ')
    expect(text).toContain('Safari')
    expect(text).toContain('Chrome')
  })

  // D-019: account削除の完了時に端末ID・端末名・天気の位置情報とキャッシュも自動削除する。
  // 実装は accountData.clearDeviceLocalData()（useDeviceId / useWeather の resetLocalData）。
  // 実装だけ変えて文面が「削除しても端末に残る」のままだと Data Safety の説明と矛盾するため固定する。
  it.each([...privacyCopies, ...supportCopies])('%s が端末固有データの自動削除を述べている', (p) => {
    const text = read(p)
    expect(text).toContain('端末ID・端末名・天気の位置情報とキャッシュ')
    expect(text).toContain('端末IDは削除後、次回の起動時に新しい値が発行されます')
    // 旧記載（削除しても端末に残る）の再発防止
    expect(text).not.toContain('端末ID・端末名・天気の位置情報は端末の設定として残ります')
    expect(text).not.toMatch(/<td>端末ID<\/td>\s*<td>ブラウザが生成した識別子/)
  })
})

describe('アプリからの導線', () => {
  it('公開削除ページが privacy / terms / support へリンクする', () => {
    const src = read('app/src/components/DeleteAccountPage.vue')
    expect(src).toContain("PRIVACY_URL = './privacy.html'")
    expect(src).toContain("TERMS_URL = './terms.html'")
    expect(src).toContain("SUPPORT_URL = './support.html'")
  })

  it('未ログインで最初に見えるランディング画面から3ページへ到達できる', () => {
    const src = read('app/src/components/LandingPage.vue')
    expect(src).toContain('href="./privacy.html"')
    expect(src).toContain('href="./terms.html"')
    expect(src).toContain('href="./support.html"')
  })

  it('設定画面から3ページと端末内データの説明へ到達できる', () => {
    const src = read('app/src/components/SettingsGeneral.vue')
    expect(src).toContain('href="./privacy.html"')
    expect(src).toContain('href="./terms.html"')
    expect(src).toContain('href="./support.html"')
    expect(src).toContain('この端末に残るデータ')
  })
})

describe('配信設定: 公開ページが SPA に飲まれない', () => {
  // 以前は /terms → /terms.html の書き換えを置いていたが、Pages が /terms.html を /terms へ 308 で
  // 返すため無限リダイレクトになり、Service Worker が入らなくなった（2026-10-05）。
  // 拡張子なしの公開ページは Pages の静的配信に任せ、書き換えを置かない。
  it('_redirects に公開ページの書き換えを置かない（Pages の拡張子なし配信と回り合うため）', () => {
    const lines = read('app/public/_redirects')
      .split('\n')
      .map(l => l.trim())
      .filter(l => l && !l.startsWith('#'))
    expect(lines.some(l => l.startsWith('/*'))).toBe(true)
    for (const path of ['/privacy', '/terms', '/support']) {
      expect(lines.some(l => l.startsWith(path + ' ')), `${path} の書き換えは置かない`).toBe(false)
    }
  })

  it('公開ページはオフライン用のキャッシュに入れない（転送をはさむため。1件でも失敗すると SW が入らない）', () => {
    const cfg = read('app/vite.config.mjs')
    const m = cfg.match(/globIgnores:\s*\[(.*?)\]/s)
    expect(m).toBeTruthy()
    for (const f of ['privacy.html', 'terms.html', 'support.html']) expect(m[1]).toContain(f)
  })

  it('PWA の navigateFallback が公開ページを index.html へ倒さない', () => {
    const cfg = read('app/vite.config.mjs')
    const m = cfg.match(/navigateFallbackDenylist:\s*\[(.*?)\]/s)
    expect(m).toBeTruthy()
    expect(m[1]).toContain('privacy')
    expect(m[1]).toContain('terms')
    expect(m[1]).toContain('support')
  })
})
