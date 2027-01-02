// 主要な画面を順に開いて撮る（HARN-001 の C）。画面の細部は確かめない。確かめるのは次の2つだけ:
//   - 撮れた画像（AI は Read で、人はファイルで見る）
//   - 画面を開いたときのブラウザの例外・console.error（summary.md に出し、例外があれば落とす）
//   - axe（アクセシビリティの機械検査）の違反を画面ごとに .shots/axe.json へ（UX-01。落とさない。品質の測定が数える）
// 画面は nav.js の「層の名前」で開き直す（再読み込みで開いていた画面に戻る仕組み → D-068）。
// 画面を足したら下の SCREENS に1行足す。
import { test, expect } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { newStaff, api, STAFF_PIN } from '../tests/core/client.js'
import { acceptDialogs, registerStore, startFirstStocktake, addItemWithQty, completeStocktake, showHomePage } from '../tests/helpers.js'

const OUT = join(process.cwd(), '.shots')   // npm run shots は e2e/ で回る

// [ファイル名, 層の名前の並び（空 = ホーム）, 開いた後に押すもの]
// ＋ から登録の画面を開く。kind は作るもの（繰り返し・自分のみ・複数人は、日付と担当の欄で決める）。name は業務名
async function openRegistration(p,name='',kind='task'){
  await p.getByRole('button',{name:'業務を追加',exact:true}).click()
  await p.locator(`.wk-g [data-k=${kind==='event'?'event':'task'}]`).click()
  if(name) await p.locator('.wf .wf-t').fill(name)
  if(kind==='repeat'){ await slot(p,'rule'); await p.locator('.wf [data-panel]').getByRole('button',{name:'毎日',exact:true}).click() }
  if(kind==='own'||kind==='group') await tile(p,'who')
  if(kind==='own'){ await p.locator('.wf [aria-label=担当]').getByRole('button',{name:'自分',exact:true}).click(); await p.getByLabel('ほかの人に見せない').check() }
  if(kind==='group') await p.locator('.wf [aria-label=担当]').getByRole('button',{name:'人を選ぶ',exact:true}).click()
}
// 下の帯の設定を開く・「日付」の中で決めるものを選ぶ・登録する
const tile=(p,k)=>p.locator(`.wf .wd-g [data-k=${k}]`).click()
const slot=(p,k)=>p.locator(`.wf [data-slot=${k}]`).click()
async function save(p){ await p.locator('.wf .wf-ok').click(); await expect(p.locator('.wf')).toHaveCount(0) }
const PDF={ name:'発注書.pdf', mimeType:'application/pdf', buffer:Buffer.from('pdf') }
// 担当の業務を持つスタッフを1人つくる（画面を通さない）
async function withStaff(p){
  const [code,token]=await p.evaluate(()=>[localStorage.getItem('_shop_code'),localStorage.getItem('_auth_token')])
  const now=new Date(), date=[now.getFullYear(),String(now.getMonth()+1).padStart(2,'0'),String(now.getDate()).padStart(2,'0')].join('-')
  const list=(await api('GET',`/store/${code}/staff`,{token})).body.staff
  const staffId=list.find(s=>s.name==='田中')?.id??(await newStaff(code,token,'田中')).staffId
  for(const [id,text] of [['shot_a','レジ締めの確認'],['shot_b','備品の発注']])
    await api('POST',`/store/${code}/tasks`,{token,body:{id,text,date,assign:'person',assigneeId:staffId,assigneeName:'田中',updatedAt:new Date().toISOString()}})
  return staffId
}
// 全員完了の繰り返しを1つ（オーナーと田中）
async function withGroupRule(p){
  const staffId=await withStaff(p)
  const [code,token]=await p.evaluate(()=>[localStorage.getItem('_shop_code'),localStorage.getItem('_auth_token')])
  const url=`/store/${code}/tasks`, day=new Date(Date.now()+9*3600_000).toISOString().slice(0,10)
  if(!(await api('GET',url+'?groups=1',{token})).body.rules.length)
    await api('POST',url,{token,body:{groupTask:{actor:'owner',op:'add',text:'手洗いの確認',day,repeat:'daily',ids:['owner',staffId]}}})
  await p.reload()
}
// ホームの種類を選ぶ（大きいボタンでも細い帯でも）
async function pickKind(p,k){ await p.locator(`.dk [data-k=${k}]`).click() }
// 「自分以外」を開く（開閉は端末に覚えているので、閉じているときだけ押す）
async function openOthers(p){
  const d=p.locator('.w-others details')
  if(!await d.evaluate(e=>e.open)) await p.locator('.w-others summary').click()
}
// 「終わる日」のカレンダーで、今日から n 日後を選ぶ
async function pickLater(p,n){
  const day=new Date(Date.now()+9*3600_000+n*86400_000).toISOString().slice(0,10)
  await slot(p,'end')
  const cell=p.locator(`.wf .jm-c[data-date="${day}"]:not(.out)`)
  if(!await cell.count()) await p.getByRole('button',{name:'次の月'}).last().click()
  await cell.click()
}
// 詳細の帯のボタンを押す
async function inDock(p,k){
  await p.locator(`.wp .wd-ex [data-k=${k}]`).last().click()
}
const SCREENS = [
  ['01-home-today', [], async (p) => showHomePage(p, 'ホーム')],
  // 参加申請はその場で承認・お断り。○で済みにできない行は →
  ['01-home-join', [], async p => {
    const [code,token]=await p.evaluate(()=>[localStorage.getItem('_shop_code'),localStorage.getItem('_auth_token')])
    const inv=await api('POST',`/store/${code}/staff/invites`,{token,body:{name:'佐藤',role:'arbeit'}})
    await api('POST','/staff/join',{body:{token:inv.body.invite.token,name:'佐藤',pin:STAFF_PIN}})
    const day=new Date(Date.now()+9*3600_000).toISOString().slice(0,10)
    await api('POST',`/store/${code}/checklists`,{token,body:{id:'shot_cl',name:'テストチェック表',repeat:'none',startDate:day,items:[{id:'i1',text:'床の掃除'},{id:'i2',text:'ゴミ出し'},{id:'i3',text:'施錠の確認'}]}})
    await p.reload()
    await showHomePage(p, 'ホーム')
    await expect(p.locator('.ht-card.ask').getByRole('button',{name:'承認',exact:true})).toBeVisible()
  }],
  ['01-home-join-done', [], async p => {
    await p.locator('.ht-card.ask').getByRole('button',{name:'承認',exact:true}).click()
    await expect(p.locator('.ht-card.ask')).toHaveCount(0)
  }],
  ['02-run-items', [], async p => {
    await p.locator('.ht-card',{hasText:'テストチェック表'}).locator('.ht-to').click()
    await p.locator('.wp .wi-n').first().click()
    await expect(p.locator('.wp .wi-n.done')).toHaveCount(1)
  }],
  // 種類のボタンと、右上のベル（お知らせ）
  ['01-home-filled', [], async p => {
    const [code,token]=await p.evaluate(()=>[localStorage.getItem('_shop_code'),localStorage.getItem('_auth_token')])
    const day=n=>new Date(Date.now()+9*3600_000+n*86400_000).toISOString().slice(0,10), at=new Date().toISOString()
    const add=x=>api('POST',`/store/${code}/tasks`,{token,body:{date:day(0),assign:'anyone',updatedAt:at,...x}})
    await add({id:'shot_ev',text:'空調業者の訪問',category:'event',dueTime:'14:00'})
    await add({id:'shot_td',text:'納品の立ち会い',dueTime:'23:00'})
    await add({id:'shot_ps',text:'請求書の確認',date:day(-2)})
    await add({id:'shot_pg',text:'冷蔵庫の修理',progress:'doing',deadline:day(4)})
    await api('POST',`/store/${code}/tasks`,{token,body:{notice:{op:'add',id:'shot_n',title:'年末の営業時間について',body:'12月30日は17時に閉店します。',actor:'owner'}}})
    await p.reload()
    await expect(p.locator('.ht-box.past')).toContainText('請求書の確認')
  }],
  ['01-home-remind', [], async p => {
    await p.locator('.ht-card',{hasText:'納品の立ち会い'}).click({button:'right'})
    await p.getByRole('button',{name:'リマインド',exact:true}).click()
    await expect(p.getByRole('group',{name:'リマインド'})).toContainText('その時刻')
  }],
  ['01-home-hold', [], async p => {
    await p.locator('.ht-card',{hasText:'納品の立ち会い'}).click({button:'right'})
    await p.getByRole('button',{name:'繰り返しにする',exact:true}).click()
    await expect(p.getByRole('dialog',{name:'納品の立ち会いの操作'})).toContainText('毎日')
  }],
  // ほかの種類を選んだところ（下は開いたまま）
  ['01-home-sections', [], async p => {
    await expect(p.locator('.hw')).toContainText('冷蔵庫の修理')
  }],
  ['01-home-register', [], async p => {
    await openRegistration(p)
    await expect(p.locator('.wf')).toBeVisible()
  }],
  // 業務名の日付・時刻の言葉から出る候補のボタン
  ['01-home-date-word', [], async p => {
    await openRegistration(p,'5日後 3時にビールの発注')
    await expect(p.locator('.wf .hints button')).toHaveCount(3)
  }],
  ['01-home-pick-day', [], async p => {
    await openRegistration(p)
    await p.locator('.wf').getByRole('button',{name:'次の月'}).click()
    await expect(p.locator('.registration-month .jm')).toBeVisible()
  }],
  ['01-home-personal', [], async p => {
    await withStaff(p)
    await p.reload()
    await openRegistration(p,'明日の準備を確認','own')
    await tile(p,'day')
    await slot(p,'rule')
    await p.locator('.wf [data-panel]').getByRole('button',{name:'毎日',exact:true}).click()
  }],
  ['01-home-monthly', [], async p => {
    await openRegistration(p,'排水口の掃除','repeat')
    await p.getByRole('button',{name:'毎月',exact:true}).click()
    await p.getByLabel('毎月の指定方法').selectOption('W')
    await p.getByLabel('週',{exact:true}).selectOption('L')
    await expect(p.locator('.month-picker')).toContainText('次回から')
  }],
  ['01-home-private-list', [], async p => {
    await withStaff(p)
    await p.reload()
    await openRegistration(p,'明日の準備を確認','own')
    await tile(p,'day')
    await slot(p,'rule')
    await p.locator('.wf [data-panel]').getByRole('button',{name:'毎日',exact:true}).click()
    await save(p)
    await expect(p.locator('.ht-box.rt .mine b')).toHaveText('明日の準備を確認')
    await p.reload()
    await pickKind(p,'routine')
    await expect(p.locator('.ht-box.rt .mine b')).toHaveText('明日の準備を確認')
  }],
  ['01-home-notice-add', [], async p => {
    await p.locator('.ht-fab.add').click()
    await p.locator('.wk-g [data-k=notice]').click()
    await p.getByLabel('件名').fill('年末の営業時間について')
    await p.getByLabel('内容').fill('12月30日は17時に閉店します。\n年始の営業は1月4日からです。')
  }],
  ['01-home-notice-open', [], async p => {
    await p.locator('.ht-fab.add').click()
    await p.locator('.wk-g [data-k=notice]').click()
    await p.getByLabel('件名').fill('年末の営業時間について')
    await p.getByLabel('内容').fill('12月30日は17時に閉店します。\n年始の営業は1月4日からです。')
    await p.locator('.wf .wf-ok').click()
    await p.locator('.ht-bell').click()
    await expect(p.locator('.nw article').first()).toContainText('1月4日')
  }],
  ['01-home-routine-repeat', [], async p => {
    await openRegistration(p,'冷蔵庫の温度','repeat')
    await tile(p,'more')
    await p.getByLabel('できなかった分を持ち越す').check()
  }],
  ['01-home-routine-once', [], async p => {
    await openRegistration(p,'冷蔵庫の温度','repeat')
    await tile(p,'more')
    await p.getByLabel('できなかった分を持ち越す').check()
    await save(p)
    await pickKind(p,'routine')
    await p.locator('.ht-box.rt').getByRole('button',{name:'冷蔵庫の温度を開く',exact:true}).first().click()
    await p.locator('.wp [data-k=edit]').click()
    await slot(p,'scope')
    await p.getByRole('radio',{name:'1日だけ',exact:true}).click()
    await expect(p.getByLabel('変える日')).toBeVisible()
  }],
  ['01-home-task-time', [], async p => {
    await openRegistration(p,'備品を発注する')
    await tile(p,'time')
    await p.locator('.wf [data-row=time] input').fill('15:00')
    await p.getByLabel('時刻の意味').selectOption('from')
    await expect(p.getByLabel('終わりの時刻（任意）')).toBeVisible()
  }],
  ['01-home-task-options', [], async p => {
    await openRegistration(p,'備品を発注する')
    await tile(p,'time')
    await p.locator('.wf [data-row=time] input').fill('23:55')
    await tile(p,'more')
    await p.locator('.wf input[type=file]').setInputFiles(PDF)
    await expect(p.locator('.wf .wd-g [data-k=more]')).toContainText('添付1件')
  }],
  ['01-home-task-saved', [], async p => {
    await openRegistration(p,'備品を発注する')
    await tile(p,'time')
    await p.locator('.wf [data-row=time] input').fill('23:55')
    await tile(p,'more')
    await p.locator('.wf input[type=file]').setInputFiles(PDF)
    await save(p)
    await p.screenshot({ path: join(OUT, '01-home-task-row.png') })
    await p.getByText('備品を発注する').first().click()
    await expect(p.locator('.task-files')).toContainText('発注書.pdf')
    await expect(p.locator('.wp dl')).toContainText('23:55までに')
  }],
  ['01-home-add', [], async (p) => p.getByRole('button', { name: '業務を追加', exact: true }).click()],
  // サブタスクを付けた繰り返し・チェック表だけの追加・進行中・人のいる店の担当
  ['01-home-add-list', [], async p => {
    await openRegistration(p,'開店準備','repeat')
    await tile(p,'list')
    for(const t of ['照明をつける','レジを開ける']){ await p.getByLabel('サブタスクを書く').fill(t); await p.getByRole('button',{name:'追加',exact:true}).click() }
  }],
  ['01-home-add-weekly', [], async p => {
    await openRegistration(p,'開店準備','repeat')
    await p.getByRole('button',{name:'毎週',exact:true}).click()
  }],
  ['01-home-add-sheet', [], async p => {
    await p.getByRole('button',{name:'メニュー',exact:true}).click()
    await p.getByRole('button',{name:'チェック表',exact:true}).click()
    await p.locator('.wp').getByRole('button',{name:'追加',exact:true}).click()
    await p.getByLabel('チェック表の名前').fill('閉店チェック')
    for(const t of ['ガスの元栓を閉める','戸締まりを確認する']){ await p.getByLabel('項目を書く').fill(t); await p.getByRole('button',{name:'追加',exact:true}).click() }
  }],
  ['01-home-add-progress', [], async p => {
    await withStaff(p)
    await p.reload()
    await openRegistration(p,'製氷機の修理')
    await tile(p,'who')
    await p.getByRole('button',{name:'人を選ぶ',exact:true}).click()
  }],
  ['01-home-add-close', [], async p => {
    await openRegistration(p,'備品を発注する')
    await p.getByRole('button',{name:'キャンセル',exact:true}).click()
    await expect(p.getByRole('button',{name:'一時保存して閉じる'})).toBeVisible()
  }],
  // 期間（日付と終わる日）: 登録・詳細・カレンダーの帯・自分のみ
  ['01-home-period-add', [], async p => {
    await openRegistration(p,'床の張り替え')
    await pickLater(p,3)
  }],
  ['02-work-period', [], async p => {
    await openRegistration(p,'壁の塗り直し')
    await pickLater(p,3)
    await save(p)
    await p.screenshot({ path: join(OUT, '01-home-period-row.png') })
    await p.locator('.ht-nm',{hasText:'壁の塗り直し'}).first().click()
    await expect(p.locator('.wp dl')).toContainText('期間')
  }],
  ['02-work-dock-closed', [], async p => {
    await openRegistration(p,'窓の掃除')
    await save(p)
    await p.locator('.ht-nm',{hasText:'窓の掃除'}).first().click()
    await p.locator('.wp .wd-grip').click()
    await expect(p.locator('.wp [data-k=done]')).not.toBeInViewport({ ratio: .5 })
  }],
  ['05-calendar-period', ['sub:calendar'], async p => {
    const [code,token]=await p.evaluate(()=>[localStorage.getItem('_shop_code'),localStorage.getItem('_auth_token')])
    const day=n=>new Date(Date.now()+9*3600_000+n*86400_000).toISOString().slice(0,10)
    await api('POST',`/store/${code}/tasks`,{token,body:{id:'shot_per',text:'看板の付け替え',date:day(0),deadline:day(4),assign:'anyone',updatedAt:new Date().toISOString()}})
    await p.reload()
    await expect(p.locator('.jm-span.task').first()).toBeVisible()
  }],
  ['01-home-own-period', [], async p => {
    await withStaff(p)
    await p.reload()
    await openRegistration(p,'資格の勉強','own')
    await tile(p,'day')
    await pickLater(p,5)
    await save(p)
    await p.getByText('資格の勉強').first().click()
    await expect(p.locator('.wp dl')).toContainText('〜')
  }],
  ['01-home-plan-add', [], async p => {
    await openRegistration(p,'保健所の立ち入り','event')
    await tile(p,'time')
    await p.locator('.wf [data-row=time] input').first().fill('14:00')
    await expect(p.getByRole('dialog',{name:'予定を追加',exact:true})).toBeVisible()
  }],
  // 同じ名前だと「もうあります」と訊かれるので、上の画面とは別の名前にする
  ['01-home-task-edit', [], async p => {
    await openRegistration(p,'備品を補充する')
    await save(p)
    await p.getByText('備品を補充する').first().click()
    await p.locator('.wp [data-k=edit]').click()
    await expect(p.getByRole('dialog',{name:'タスクを編集',exact:true})).toBeVisible()
  }],
  ['02-home-menu', [], async (p) => showHomePage(p, 'メニュー')],
  ['02-work-list', ['work:repeat']],
  ['02-work-routine', ['work:repeat'], async p => { await p.getByRole('dialog', { name: '業務管理' }).getByRole('button', { name: /冷蔵庫の温度/ }).first().click() }],
  ['02-work-history', ['work:done']],
  ['02-work-table', ['work:done'], async p => { await p.locator('[aria-label=履歴の種類] [data-k=table]').click() }],
  // 消した繰り返しも30日は元に戻せる
  // お気に入りに入れた業務の詳細と、お気に入りの一覧・中身
  ['02-work-links', [], async p => {
    await withStaff(p)
    const [code,token]=await p.evaluate(()=>[localStorage.getItem('_shop_code'),localStorage.getItem('_auth_token')])
    await api('POST',`/store/${code}/tasks`,{token,body:{id:'shot_link',text:'牛乳の発注',date:new Date(Date.now()+9*3600_000).toISOString().slice(0,10),dueTime:'14:00',assign:'anyone',note:'2箱',updatedAt:new Date().toISOString()}})
    await p.reload()
    await p.locator('.ht-nm',{hasText:'牛乳の発注'}).first().click()
    await inDock(p,'fav')
    await p.getByRole('button',{name:/お気に入りに入れる/}).click()
    await expect(p.locator('.wp [data-k=fav]')).toContainText('登録済み')
  }],
  ['02-work-day', [], async p => {
    await p.locator('.ht-nm',{hasText:'牛乳の発注'}).first().click()
    await p.locator('.wp [data-k=later]').click()
  }],
  ['02-work-memo', [], async p => {
    await p.locator('.ht-nm',{hasText:'牛乳の発注'}).first().click()
    await p.locator('.wp [data-k=memo]').click()
  }],
  ['01-home-menu', [], async p => { await p.locator('.ht-card',{hasText:'牛乳の発注'}).first().click({button:'right'}) }],
  ['02-work-template', ['work:fav'], async p => { await p.getByRole('dialog', { name: '業務管理' }).getByRole('button', { name: /牛乳の発注/ }).click() }],
  ['02-work-sheets', ['work:sheets']],
  ['02-work-progress', [], async p => {
    const [code,token]=await p.evaluate(()=>[localStorage.getItem('_shop_code'),localStorage.getItem('_auth_token')])
    await api('POST',`/store/${code}/tasks`,{token,body:{id:'shot_prog',text:'製氷機の修理',date:new Date(Date.now()+9*3600_000).toISOString().slice(0,10),progress:'doing',assign:'anyone',steps:[{id:'s1',text:'業者に電話',done:true},{id:'s2',text:'見積もり',done:false}],updatedAt:new Date().toISOString()}})
    await p.reload()
    await p.locator('.ht-nm',{hasText:'製氷機の修理'}).last().click()
  }],
  ['02-work-deleted', ['work:deleted'], async p => {
    const [code,token]=await p.evaluate(()=>[localStorage.getItem('_shop_code'),localStorage.getItem('_auth_token')])
    const url=`/store/${code}/checklists`, day=new Date(Date.now()+9*3600_000).toISOString().slice(0,10)
    const cl=(await api('POST',url,{token,body:{id:'shot_gone',name:'古い繰り返し',repeat:'daily',startDate:day,items:[]}})).body.checklist
    await api('POST',url,{token,body:{...cl,deletedAt:new Date().toISOString(),baseUpdatedAt:cl.updatedAt}})
    await p.reload()
    await expect(p.locator('.wi',{hasText:'古い繰り返し'}).getByRole('button',{name:'元に戻す'})).toBeVisible()
  }],
  ['02-work-routine-end', ['work:repeat'], async p => {
    await p.getByRole('dialog', { name: '業務管理' }).getByRole('button', { name: /冷蔵庫の温度/ }).first().click()
    await inDock(p,'end')
    await p.locator('.ws summary').click()
  }],
  ['02-work-changes', ['work:done'], async p => { await p.locator('[aria-label=履歴の種類] [data-k=checklist]').click(); await expect(p.getByLabel('チェックした記録も出す')).toBeVisible() }],
  ['02-work-closed', ['work:repeat'], async p => { await p.locator('.sc summary').click() }],
  ['02-work-routine-from', ['work:repeat'], async p => {
    await p.getByRole('dialog', { name: '業務管理' }).getByRole('button', { name: /冷蔵庫の温度/ }).first().click()
    await p.locator('.wp [data-k=edit]').click()
    await slot(p,'scope')
    await p.getByRole('radio', { name: 'この日から' }).click()
  }],
  ['01-home-draft', [], async p => {
    await openRegistration(p,'備品を発注する')
    await p.reload()
    await p.getByRole('button', { name: '業務を追加', exact: true }).click()
    await expect(p.getByRole('button', { name: /入力途中の続きから/ })).toBeVisible()
  }],
  ['02-run-files', ['work:repeat'], async p => {
    await p.getByRole('dialog', { name: '業務管理' }).getByRole('button', { name: /冷蔵庫の温度/ }).first().click()
    await p.locator('.wp input[type=file]').setInputFiles({ name:'測り方.pdf', mimeType:'application/pdf', buffer:Buffer.from('pdf') })
    await expect(p.locator('.wp .task-files')).toContainText('測り方.pdf')
    await p.evaluate(() => history.replaceState({ pt: 2, keys: [] }, ''))
    await p.reload()
    await pickKind(p,'routine')
    await p.locator('.ht-box.rt').getByRole('button',{name:'冷蔵庫の温度を開く',exact:true}).first().click()
    await expect(p.locator('.wp .task-files')).toContainText('測り方.pdf')
  }],
  ['02-work-skip', [], async p => {
    await pickKind(p,'routine')
    await p.locator('.ht-box.rt').getByRole('button',{name:'冷蔵庫の温度を開く',exact:true}).first().click()
    await p.locator('.wp [data-k=later]').click()
    await expect(p.getByRole('button',{name:'実施不要',exact:true})).toBeVisible()
  }],
  ['02-work-skipped', [], async p => {
    await pickKind(p,'routine')
    await p.locator('.ht-box.rt').getByRole('button',{name:'冷蔵庫の温度を開く',exact:true}).first().click()
    await p.locator('.wp [data-k=later]').click()
    await p.getByRole('button',{name:'実施不要',exact:true}).click()
    await expect(p.locator('.wp [data-k=later]')).toHaveAttribute('aria-pressed','true')
    await p.evaluate(() => history.replaceState({ pt: 2, keys: ['work:done'] }, ''))
    await p.reload()
    await p.locator('[aria-label=履歴の種類] [data-k=skip]').click()
    await expect(p.locator('.wi button')).toHaveCount(1)
  }],
  ['01-home-group-repeat', [], async p => {
    await withStaff(p)
    await p.reload()
    await expect(async()=>{
      await openRegistration(p,'手洗いの確認','group')
    }).toPass()
    await tile(p,'who')
    await p.locator('.wf [aria-label=担当する人] button').first().click()
    await p.locator('.wf [aria-label=担当する人] button').nth(1).click()
    await tile(p,'day')
    await slot(p,'rule')
    await p.locator('.wf [data-panel]').getByRole('button',{name:'毎日',exact:true}).click()
    await expect(p.locator('.wf .wf-ok')).toBeEnabled()
  }],
  // 人のいる店: 自分の分を先に、引き受けられる・担当者未定・自分以外を分ける
  ['01-home-mine', [], async p => {
    await withStaff(p)
    await p.reload()
    await openOthers(p)
    await expect(p.locator('.ht-card',{hasText:'レジ締めの確認'})).toBeVisible()
  }],
  ['01-home-private-files', [], async p => {
    await withStaff(p)
    await p.reload()
    await openRegistration(p,'研修資料を読む','own')
    await tile(p,'more')
    await p.locator('.wf input[type=file]').setInputFiles({ ...PDF, name:'研修資料.pdf' })
    await save(p)
    await p.getByRole('button',{name:'研修資料を読むを開く',exact:true}).click()
    await expect(p.locator('.wp .task-files')).toContainText('研修資料.pdf')
  }],
  ['01-home-group-sheet', [], async p => {
    await withGroupRule(p)
    await pickKind(p,'routine')
    await p.getByRole('button',{name:'手洗いの確認を開く',exact:true}).click()
    await expect(p.locator('.wp .task-files')).toBeVisible()
  }],
  ['02-work-group-rule', ['work:repeat'], async p => {
    await withGroupRule(p)
    await p.getByRole('dialog', { name: '業務管理' }).getByRole('button', { name: /手洗いの確認/ }).click()
    await expect(p.getByRole('dialog', { name: '繰り返し（全員完了）：手洗いの確認' }).locator('.task-files')).toBeVisible()
  }],
  // 今日を休みにするので、今日の回を使う画面の後に置く
  ['02-work-routine-break', ['work:repeat'], async p => {
    await p.getByRole('dialog', { name: '業務管理' }).getByRole('button', { name: /冷蔵庫の温度/ }).first().click()
    await inDock(p,'set')
    await p.locator('.wf summary', { hasText: '期間を決めて休む' }).click()
    await p.getByRole('button', { name: 'この日を休む' }).click()
    await expect(p.getByRole('button', { name: '休みを取り消す' })).toBeVisible()
    await p.screenshot({ path: join(OUT, '02-work-routine-set.png') })
    await p.locator('.wf footer button').click()
    await p.locator('.wp [data-k=log]').last().click()
    await expect(p.locator('.cl-row').first()).toBeVisible()
  }],
  ['03-task-flow', [], async p => {
    await withStaff(p)
    await p.reload()
    await openOthers(p)
    await p.getByRole('button',{name:'レジ締めの確認を開く'}).or(p.locator('.ht-nm',{hasText:'レジ締めの確認'})).first().click()
    await inDock(p,'end')
    await expect(p.getByRole('button',{name:'対応不要で終了',exact:true})).toBeVisible()
  }],
  ['06-staff-handoff', ['staff'], async p => {
    await withStaff(p)
    await p.reload()
    await p.locator('.sp2-body').getByText('田中',{exact:true}).first().click()
    await p.getByRole('button',{name:'ログインを止める',exact:true}).click()
    await p.getByRole('button',{name:'1件ずつ選ぶ',exact:true}).click()
    await p.locator('.sh').scrollIntoViewIfNeeded()
  }],
  ['03-items-stock', ['sub:sessions']],
  ['04-item-detail', ['sub:sessions', 'item:トマト']],
  ['05-calendar', ['sub:calendar']],
  // その場で済みにできる行は丸、できない行（項目のあるチェック表など）は →
  ['05-calendar-day', ['sub:calendar'], async p => {
    const [code,token]=await p.evaluate(()=>[localStorage.getItem('_shop_code'),localStorage.getItem('_auth_token')])
    const day=new Date(Date.now()+9*3600_000).toISOString().slice(0,10), at=new Date().toISOString()
    await api('POST',`/store/${code}/checklists`,{token,body:{id:'shot_cl2',name:'閉店のチェック表',repeat:'daily',startDate:day,dueTimes:['22:00'],items:[{id:'i1',text:'床の掃除'},{id:'i2',text:'施錠の確認'}]}})
    await api('POST',`/store/${code}/tasks`,{token,body:{id:'shot_cal',text:'納品の立ち会い',date:day,dueTime:'10:00',assign:'anyone',updatedAt:at}})
    await api('POST',`/store/${code}/tasks`,{token,body:{id:'shot_calp',text:'冷蔵庫の修理',date:day,progress:'doing',assign:'anyone',updatedAt:at}})
    await p.reload()
    await p.locator(`.jm-c[data-date="${day}"]`).first().click({ position: { x: 20, y: 12 } })
    await expect(p.locator('.dt-row',{hasText:'閉店のチェック表'}).locator('.dt-to')).toBeVisible()
  }],
  // 今日の一番上の「要確認」（差し戻し3件。1件だけ見せて畳む）と、全員完了の繰り返し
  ['01-home-alerts', [], async p => {
    await withGroupRule(p)
    const [code,token]=await p.evaluate(()=>[localStorage.getItem('_shop_code'),localStorage.getItem('_auth_token')])
    const s=await newStaff(code,token,'佐藤'), url=`/store/${code}/tasks`, date=new Date(Date.now()+9*3600_000).toISOString().slice(0,10)
    for(const [i,text] of ['納品書の整理','看板の掃除','制服の注文'].entries()){
      const id=`shot_ret${i}`
      await api('POST',url,{token,body:{id,text,date,assign:'person',assigneeId:s.staffId,assigneeName:'佐藤',updatedAt:new Date().toISOString()}})
      const expectedAt=(await api('GET',url,{token})).body.find(t=>t.id===id).updatedAt
      expect((await api('POST',url,{token:s.token,body:{claimTaskId:id,expectedAt,assignmentAction:'return',reason:'明日は休みです'}})).status).toBe(200)
    }
    // ほかの人が足してまだ開いていない業務は太字
    expect((await api('POST',url,{token:s.token,body:{id:'shot_new',text:'おしぼりの補充',date,assign:'anyone',updatedAt:new Date().toISOString()}})).status).toBe(200)
    await p.reload()
    await expect(p.locator('.ht-box.td')).toContainText('要確認 3')
    await expect(p.locator('.ht-card.fresh')).toContainText('おしぼりの補充')
  }],
  ['06-staff', ['staff']],
  ['07-report', ['report']],
  ['08-settings', ['settings']],
  ['09-history', ['history:']],
  ['10-hidden-items', ['hidden']],
]

test('主要な画面を撮る', async ({ page }) => {
  test.setTimeout(300_000)
  mkdirSync(OUT, { recursive: true })
  const only = (process.env.SHOTS || '').split(',').map((s) => s.trim()).filter(Boolean)
  const errors = []
  let at = 'login'
  page.on('pageerror', (e) => errors.push({ at, kind: '例外', text: e.message }))
  page.on('console', (m) => { if (m.type() === 'error') errors.push({ at, kind: 'console.error', text: m.text() }) })
  acceptDialogs(page)

  // axe の違反: 規則 × 画面で1件（UX-01）。見る範囲は WCAG 2.1 A・AA。どこで何件かだけ残す（文言は残さない）
  const axe = []
  const check = async (name) => {
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
    axe.push({ screen: name, violations: r.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length, targets: v.nodes.slice(0, 8).map((n) => n.target.join(" ")) })) })
  }
  // 見本の店: 品目1つで棚卸を1回締めた店（ホーム・品目・履歴に中身が出る）
  await page.goto('/')
  await expect(page.getByText('ログイン・店舗の登録')).toBeVisible()
  await page.waitForTimeout(3000)   // 起動の演出が消えるのを待つ
  await page.screenshot({ path: join(OUT, '00-login.png') })
  await check('00-login')
  await registerStore(page, '撮影の店')
  await startFirstStocktake(page)
  await addItemWithQty(page, 'トマト', 3)
  await completeStocktake(page)

  const shot = []
  for (const [name, keys, after] of SCREENS) {
    if (only.length && !only.some((o) => name.includes(o))) continue
    at = name
    await page.evaluate((k) => history.replaceState({ pt: 2, keys: k }, ''), keys)
    await page.reload()
    await page.waitForLoadState('networkidle').catch(() => {})
    await page.waitForTimeout(800)
    // 途中で止まっても、そこまでの画面を撮って次へ進む（最後にまとめて落とす）
    try { if (after) { await after(page); await page.waitForTimeout(600) } }
    catch (e) { errors.push({ at, kind: '操作できない', text: e.message }) }
    await page.screenshot({ path: join(OUT, `${name}.png`) })
    await check(name)
    shot.push(name)
  }

  const severe = axe.flatMap((s) => s.violations.filter((v) => ['critical', 'serious'].includes(v.impact)).map((v) => `${s.screen}:${v.id}`))
  writeFileSync(join(OUT, 'axe.json'), JSON.stringify({ at: new Date().toISOString(), tags: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'], screens: axe }, null, 2) + '\n')
  const lines = [
    `# 画面の撮影（${new Date().toISOString()}）`, '',
    `撮った画面 ${shot.length + 1}枚: 00-login, ${shot.join(', ')}（e2e/.shots/*.png）`, '',
    errors.length ? `## ブラウザのエラー ${errors.length}件` : '## ブラウザのエラー 0件',
    ...errors.map((e) => `- [${e.at}] ${e.kind}: ${e.text.slice(0, 300)}`),
    '', `## axe の critical・serious ${severe.length}件（規則 × 画面。.shots/axe.json）`,
    ...severe.map((x) => `- ${x}`),
  ]
  writeFileSync(join(OUT, 'summary.md'), lines.join('\n') + '\n')
  console.log(lines.join('\n'))
  expect(errors.filter((e) => e.kind !== 'console.error'), '画面を開いたときに例外が出たか、操作できなかった（summary.md）').toEqual([])
})
