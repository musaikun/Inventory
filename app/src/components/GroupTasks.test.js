import {it,expect,vi,afterEach} from 'vitest'
import {createApp,nextTick} from 'vue'
import {apiFetch} from '../utils/api.js'
import {isAdmin} from '../composables/useAuth.js'
import {askConfirm} from '../composables/askConfirm.js'
import GroupTasks from './GroupTasks.vue'
vi.mock('../utils/api.js',()=>({apiFetch:vi.fn(),ApiError:Error}))
vi.mock('../composables/useAuth.js',async()=>{
  const {ref}=await import('vue')
  return {isAuthenticated:ref(true),isAdmin:ref(false),currentStaff:ref({id:'a'}),
    staffNames:ref([{id:'a',name:'山田'},{id:'b',name:'佐藤'}]),can:()=>true}
})
vi.mock('../composables/storeShopCode.js',()=>({shopCode:{value:'SHOPAA'}}))
const item={id:'x',text:'手順の確認',day:'2026-12-23',percent:50,mine:{done:false,version:0}}
vi.mock('../composables/askConfirm.js',()=>({askConfirm:vi.fn()}))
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
const sheet=()=>document.querySelector('.wp')
it('一般スタッフは進捗率と自分の完了のみ。全員が終えても自分の完了を戻せる',async()=>{
  const {vm}=await mount([item])
  vm.show(item)
  await nextTick()
  expect(sheet().textContent).toContain('50%')
  expect(sheet().querySelector('.member')).toBeNull()
  apiFetch.mockResolvedValueOnce({ok:true}).mockResolvedValue({actor:'a',groups:[{...item,percent:100,mine:{done:true,version:1}}]})
  sheet().querySelector('[data-k=done]').click()
  await vi.waitFor(()=>expect(apiFetch.mock.calls.some(c=>c[1]?.method==='POST')).toBe(true))
  expect(JSON.parse(apiFetch.mock.calls.find(c=>c[1]?.method==='POST')[1].body).groupTask).toEqual({op:'mark',actor:'a',id:'x',done:true,version:0})
  await vi.waitFor(()=>expect(sheet().textContent).toContain('自分の分を戻す'))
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

it('時刻・メモ・サブタスク: 自分の✓だけを送り、残りがあれば確かめてから済みにする。対象でなければ押せない',async()=>{
  const steps=[{id:'x1',text:'読む'},{id:'x2',text:'試す'}], full={...item,time:'09:00',endTime:'10:00',note:'新しい版で',steps}
  let cur=full
  const sent=[], {vm}=await mount([full])
  apiFetch.mockImplementation(async(_,o)=>{
    if(o?.method!=='POST') return {actor:'a',details:true,groups:[cur]}
    const c=JSON.parse(o.body).groupTask; sent.push([c.op,c.ids??c.done,c.version])
    cur={...cur,mine:{...cur.mine,version:c.version+1,...(c.op==='steps'?{ticks:c.ids}:{done:c.done})}}
    return {ok:true}
  })
  vm.show(full); await nextTick()
  expect(sheet().textContent).toContain('9:00〜10:00'); expect(sheet().querySelector('.wp-note').textContent).toBe('新しい版で')
  const rows=()=>[...sheet().querySelectorAll('.wi-n')]
  rows()[1].click(); await nextTick(); expect(rows()[1].getAttribute('aria-pressed')).toBe('true')
  await vi.waitFor(()=>expect(vm.items[0].mine.ticks).toEqual(['x2'])); await vi.waitFor(()=>expect(vm.busy).toBe(false))
  askConfirm.mockResolvedValueOnce(false).mockResolvedValueOnce(true)
  expect(await vm.toggle(vm.items[0])).toBe(false); expect(await vm.toggle(vm.items[0])).toBe(true)
  expect(sent).toEqual([['steps',['x2'],0],['mark',true,1]])
  cur={...full,mine:null}; await vm.load(); await nextTick()
  expect(rows().map(x=>x.tagName)).toEqual(['DIV','DIV'])
})
