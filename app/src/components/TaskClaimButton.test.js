import { it,expect,vi } from 'vitest'
import { createApp,reactive,nextTick } from 'vue'
import TaskClaimButton from './TaskClaimButton.vue'
import { apiFetch } from '../utils/api.js'
import { isAdmin, staffNames } from '../composables/useAuth.js'
import { pullTasks } from '../composables/useTasks.js'
vi.mock('../composables/useDeviceId.js',()=>({isMeId:id=>id==='owner'}))
vi.mock('../utils/api.js',()=>({apiFetch:vi.fn(async()=>({ok:true})),ApiError:Error}))
vi.mock('../composables/storeShopCode.js',()=>({shopCode:{value:'SHOPAA'}}))
vi.mock('../composables/useAuth.js',()=>({isAdmin:{value:false},loadStaffNames:vi.fn(),isAuthenticated:{value:true},currentStaff:{value:null},staffNames:{value:[]}}))
vi.mock('../composables/useTasks.js',()=>({
  isAssignedToMe:t=>t.assigneeId==='owner',isAutoTask:()=>false,isEvent:t=>t.category==='event',
  isTaskSyncing:()=>false,pullTasks:vi.fn(async()=>true),
}))
it('単独利用・旧サーバーは非表示。連打は一度だけ。本人の詳細でだけ取り消せる',async()=>{
  const task=reactive({id:'t',assign:'anyone',updatedAt:'v1'})
  const el=document.createElement('div')
  const app=createApp(TaskClaimButton,{task,menu:true})
  app.mount(el)
  expect(el.querySelector('button')).toBeNull()
  task.claimed=false
  await nextTick()
  expect(el.querySelector('button')).toBeNull()
  staffNames.value=[{id:'b'}]
  task.updatedAt='v2'
  await nextTick()
  const btn=el.querySelector('button')
  btn.click()
  btn.click()
  await vi.waitFor(()=>expect(pullTasks).toHaveBeenCalledOnce())
  expect(apiFetch).toHaveBeenCalledOnce()
  expect(JSON.parse(apiFetch.mock.calls[0][1].body)).toEqual({claimTaskId:'t',expectedAt:'v2',assignmentAction:'claim'})
  Object.assign(task,{claimed:true,assign:'person',assigneeId:'owner'})
  await nextTick()
  expect(el.textContent).toContain('引き受けを取り消す')
  app.unmount()
  const row=createApp(TaskClaimButton,{task})
  row.mount(el)
  expect(el.textContent,'一覧の行には出さない').toBe('')
  row.unmount()
  const detail=createApp(TaskClaimButton,{task,detail:true})
  detail.mount(el)
  expect(el.textContent).toContain('引き受けを取り消す')
  task.assigneeId='other'
  await nextTick()
  expect(el.querySelector('button')).toBeNull()
  detail.unmount()
})
it('本人以外を選んで依頼し、受け手には承諾と辞退を分けて表示する',async()=>{
  vi.clearAllMocks()
  staffNames.value=[{id:'owner',name:'店長'},{id:'b',name:'佐藤'}]
  const task=reactive({id:'t',assign:'person',assigneeId:'owner',updatedAt:'v1',claimed:false,handoff:'none'})
  const el=document.createElement('div')
  const app=createApp(TaskClaimButton,{task,detail:true})
  app.mount(el)
  const select=el.querySelector('select')
  expect(select.options).toHaveLength(2)
  expect(el.querySelector('button').disabled).toBe(true)
  select.value='b'
  select.dispatchEvent(new Event('change'))
  await nextTick()
  el.querySelector('button').click()
  await vi.waitFor(()=>expect(pullTasks).toHaveBeenCalledOnce())
  expect(JSON.parse(apiFetch.mock.calls[0][1].body)).toMatchObject({assignmentAction:'offer',targetId:'b'})
  Object.assign(task,{handoff:'received',assigneeId:'b'})
  await nextTick()
  expect([...el.querySelectorAll('button')].map(b=>b.textContent)).toEqual(['引き受ける','辞退する'])
  el.querySelectorAll('button')[1].click()
  await vi.waitFor(()=>expect(pullTasks).toHaveBeenCalledTimes(2))
  expect(JSON.parse(apiFetch.mock.calls[1][1].body).assignmentAction).toBe('decline')
  app.unmount()
})

it('管理者だけに即時変更を出し、当事者の確認は通知の版を送る',async()=>{
  vi.clearAllMocks()
  staffNames.value=[{id:'owner',name:'店長'},{id:'a',name:'佐藤'},{id:'b',name:'田中'}]
  const task=reactive({id:'t',assign:'person',assigneeId:'a',updatedAt:'v1',claimed:false,handoff:'none',reassignment:null})
  const el=document.createElement('div')
  const app=createApp(TaskClaimButton,{task,detail:true})
  app.mount(el)
  try {
    expect(el.querySelector('select')).toBeNull()
    isAdmin.value=true
    task.updatedAt='v2'
    // テストの権限は固定のため管理者の画面を開き直す
    app.unmount()
    const admin=createApp(TaskClaimButton,{task,detail:true})
    admin.mount(el)
    const select=el.querySelector('select')
    expect([...select.options].map(o=>o.value)).toEqual(['','owner','b'])
    expect(el.textContent).not.toContain('担当変更を確認')
    select.value='b'
    select.dispatchEvent(new Event('change'))
    await nextTick()
    el.querySelector('button').click()
    await vi.waitFor(()=>expect(pullTasks).toHaveBeenCalledOnce())
    expect(JSON.parse(apiFetch.mock.calls[0][1].body)).toMatchObject({assignmentAction:'force',targetId:'b',expectedAt:'v2'})
    admin.unmount()
    isAdmin.value=false
    Object.assign(task,{assigneeId:'owner',updatedAt:'v3',reassignment:'notice-1'})
    const recipient=createApp(TaskClaimButton,{task,detail:true})
    recipient.mount(el)
    expect(el.textContent).toContain('あなたが新しい担当です')
    el.querySelector('button').click()
    await vi.waitFor(()=>expect(pullTasks).toHaveBeenCalledTimes(2))
    expect(JSON.parse(apiFetch.mock.calls[1][1].body)).toMatchObject({assignmentAction:'ack',noticeAt:'notice-1'})
    recipient.unmount()
  } finally { isAdmin.value=false }
})

it('詳細では、引き受ける・依頼への答えは上に、取り消しは「その他の操作」に分ける',()=>{
  staffNames.value=[{id:'b'}]
  const text=(more,part)=>{
    const el=document.createElement('div'),app=createApp(TaskClaimButton,{task:{id:'t',updatedAt:'v1',claimed:false,assign:'person',assigneeId:'owner',...more},detail:true,part})
    app.mount(el); const t=el.textContent; app.unmount(); return t
  }
  const free={assign:'anyone',assigneeId:''},mine={claimed:true},asked={handoff:'received'}
  expect(text(free,'top')).toContain('引き受ける')
  expect(text(free,'more')).toBe('')
  expect(text(mine,'top')).toBe('')
  expect(text(mine,'more')).toContain('引き受けを取り消す')
  expect(text(asked,'top')).not.toBe('')
  expect(text(asked,'more')).toBe('')
})
