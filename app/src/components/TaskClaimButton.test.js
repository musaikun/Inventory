import { it,expect,vi } from 'vitest'
import { createApp,reactive,nextTick } from 'vue'
import TaskClaimButton from './TaskClaimButton.vue'
import { apiFetch } from '../utils/api.js'
import { staffNames } from '../composables/useAuth.js'
import { pullTasks } from '../composables/useTasks.js'
vi.mock('../composables/useDeviceId.js',()=>({isMeId:id=>id==='owner'}))
vi.mock('../utils/api.js',()=>({apiFetch:vi.fn(async()=>({ok:true})),ApiError:Error}))
vi.mock('../composables/storeShopCode.js',()=>({shopCode:{value:'SHOPAA'}}))
vi.mock('../composables/useAuth.js',()=>({loadStaffNames:vi.fn(),isAuthenticated:{value:true},currentStaff:{value:null},staffNames:{value:[]}}))
vi.mock('../composables/useTasks.js',()=>({
  isAssignedToMe:t=>t.assigneeId==='owner',isAutoTask:()=>false,isEvent:t=>t.category==='event',
  isTaskSyncing:()=>false,pullTasks:vi.fn(async()=>true),
}))
it('単独利用・旧サーバーは非表示。連打は一度だけ。本人の詳細でだけ取り消せる',async()=>{
  const task=reactive({id:'t',assign:'anyone',updatedAt:'v1'})
  const el=document.createElement('div')
  const app=createApp(TaskClaimButton,{task})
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
  expect(el.textContent).toBe('引き受け済み')
  app.unmount()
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
