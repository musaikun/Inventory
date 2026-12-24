import {it,expect,vi,afterEach} from 'vitest'
import {createApp,nextTick} from 'vue'
import {apiFetch} from '../utils/api.js'
import {isAdmin} from '../composables/useAuth.js'
import GroupTasks from './GroupTasks.vue'
vi.mock('../utils/api.js',()=>({apiFetch:vi.fn(),ApiError:Error}))
vi.mock('../composables/useAuth.js',async()=>{
  const {ref}=await import('vue')
  return {isAuthenticated:ref(true),isAdmin:ref(false),currentStaff:ref({id:'a'}),
    staffNames:ref([{id:'a',name:'山田'},{id:'b',name:'佐藤'}]),can:()=>true}
})
vi.mock('../composables/storeShopCode.js',()=>({shopCode:{value:'SHOPAA'}}))
const item={id:'x',text:'手順の確認',day:'2026-12-23',percent:50,mine:{done:false,version:0}}
let app
async function mount(groups){
  apiFetch.mockResolvedValue({actor:'a',groups})
  const el=document.createElement('div')
  app=createApp(GroupTasks)
  const vm=app.mount(el)
  await nextTick()
  await nextTick()
  return {el,vm}
}
afterEach(()=>{app?.unmount();isAdmin.value=false;vi.resetAllMocks()})
const sheet=()=>document.querySelector('.group-sheet')
it('一般スタッフは進捗率と自分の完了のみ。全員が終えても自分の完了を戻せる',async()=>{
  const {vm}=await mount([item])
  vm.show(item)
  await nextTick()
  expect(sheet().textContent).toContain('50%')
  expect(sheet().querySelector('.member')).toBeNull()
  apiFetch.mockResolvedValueOnce({ok:true}).mockResolvedValue({actor:'a',groups:[{...item,percent:100,mine:{done:true,version:1}}]})
  sheet().querySelector('.primary').click()
  expect(JSON.parse(apiFetch.mock.calls.find(c=>c[1]?.method==='POST')[1].body).groupTask).toEqual({op:'mark',actor:'a',id:'x',done:true,version:0})
  await vi.waitFor(()=>expect(sheet().textContent).toContain('自分の完了を戻す'))
})
it('管理者には未完了者と完了時刻。権限変更で閉じて破棄',async()=>{
  isAdmin.value=true
  const t={...item,members:[{id:'a',at:null},{id:'b',at:'2026-12-23T08:00:00Z'}]}
  const {vm}=await mount([t])
  vm.show(t)
  await nextTick()
  expect(sheet().textContent).toContain('山田未完了')
  expect(sheet().textContent).toContain('佐藤2026')
  isAdmin.value=false
  await nextTick()
  expect(sheet()?.textContent??'').not.toContain('佐藤')
})
it('2人以上で登録可能。外側タップで閉じる',async()=>{
  const {vm}=await mount([])
  vm.open()
  await nextTick()
  const sheet=document.querySelector('.group-sheet')
  const input=sheet.querySelector('label input')
  input.value='確認'
  input.dispatchEvent(new Event('input'))
  const [a,b]=sheet.querySelectorAll('[type=checkbox]')
  a.click()
  await nextTick()
  expect(sheet.querySelector('.primary').disabled).toBe(true)
  b.click()
  await nextTick()
  expect(sheet.querySelector('.primary').disabled).toBe(false)
  sheet.parentElement.click()
  await nextTick()
  expect(document.querySelector('.group-sheet')).toBeNull()
})
