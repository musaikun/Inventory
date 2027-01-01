import {it,expect,vi,afterEach} from 'vitest'
import {createApp,nextTick} from 'vue'
import {apiFetch} from '../utils/api.js'
import {currentStaff,staffNames} from '../composables/useAuth.js'
import {askConfirm} from '../composables/askConfirm.js'
import {scheduled} from '../composables/usePersonalTasks.js'
import {localDateKey} from '../utils/localDate.js'
import PersonalTasks from './PersonalTasks.vue'
vi.mock('../utils/api.js',()=>({apiFetch:vi.fn(),ApiError:Error}))
vi.mock('../composables/useAuth.js',async()=>{
  const {ref}=await import('vue')
  return {isAuthenticated:ref(true),currentStaff:ref({id:'a'}),staffNames:ref([{id:'a'}]),can:()=>true}
})
vi.mock('../composables/storeShopCode.js',()=>({shopCode:{value:'SHOPAA'}}))
vi.mock('../composables/askConfirm.js',()=>({askConfirm:vi.fn()}))
const item={id:'p1',text:'私用の準備',day:localDateKey(),repeat:'daily',completed:[],version:'1'}
let app
function mount(onCopy=vi.fn()){
  currentStaff.value={id:'a'}
  const el=document.createElement('div')
  app=createApp(PersonalTasks,{onCopy})
  const vm=app.mount(el)
  return {el,vm}
}
const button=label=>[...document.querySelectorAll('.private-sheet button, .wp button')].find(b=>b.textContent.includes(label))
afterEach(()=>{app?.unmount();vi.resetAllMocks()})
it('毎週・毎日・未来・期限超過を区別',()=>{
  const t={...item,day:'2026-12-23',repeat:'weekly'}
  expect(scheduled(t,'2026-12-16')).toBe(false)
  expect(scheduled(t,'2026-12-24')).toBe(false)
  expect(scheduled(t,'2026-12-30')).toBe(true)
  expect(scheduled({...t,repeat:'daily'},'2026-12-24')).toBe(true)
  expect(scheduled({...t,repeat:'once'},'2026-12-24')).toBe(true)
})
it('旧Workerの一覧を個人用として扱わない',async()=>{
  apiFetch.mockResolvedValue([item])
  const {vm}=mount()
  await nextTick()
  expect(vm.ready).toBe(false)
  expect(vm.items).toEqual([])
})
it('共有は本人が選んだ名前と日付のみを登録前の下書きにする',async()=>{
  apiFetch.mockResolvedValue({actor:'a',personal:[item]})
  const copy=vi.fn()
  const {vm}=mount(copy)
  await vi.waitFor(()=>expect(vm.items.map(t=>t.text)).toContain(item.text))
  vm.open(vm.items[0])
  await nextTick()
  askConfirm.mockResolvedValueOnce(false).mockResolvedValueOnce(true)
  button('コピー').click()
  await nextTick()
  expect(copy).not.toHaveBeenCalled()
  button('コピー').click()
  await vi.waitFor(()=>expect(copy).toHaveBeenCalledWith({name:item.text,day:item.day}))
  expect(apiFetch.mock.calls.filter(c=>c[1]?.method==='POST')).toEqual([])
  expect(vm.items.map(t=>t.text)).toContain(item.text)
  expect(JSON.stringify(localStorage)).not.toContain(item.text)
})
it('アカウント変更でフォームと旧ユーザーの表示を消し、遅延応答も破棄',async()=>{
  apiFetch.mockResolvedValueOnce({actor:'a',personal:[item]})
  const {vm}=mount()
  await vi.waitFor(()=>expect(vm.items.map(t=>t.text)).toContain(item.text))
  vm.open(vm.items[0])
  await nextTick()
  button('編集').click()
  await nextTick()
  expect(document.querySelector('.private-sheet input').value).toBe(item.text)
  let resolve
  apiFetch.mockImplementationOnce(()=>new Promise(r=>{resolve=r}))
  currentStaff.value={id:'b'}
  await nextTick()
  expect(document.querySelector('.private-sheet, .wp')).toBeNull()
  expect(vm.items).toEqual([])
  apiFetch.mockResolvedValueOnce({actor:'c',personal:[]})
  currentStaff.value={id:'c'}
  resolve({actor:'b',personal:[item]})
  await nextTick()
  await nextTick()
  expect(vm.items).toEqual([])
})
it('個人用だけに登録し1人利用では共有操作を隠す',async()=>{
  staffNames.value=[{owner:true,id:'owner'}]
  apiFetch.mockResolvedValueOnce({actor:'a',personal:[]}).mockResolvedValueOnce({ok:true}).mockResolvedValue({actor:'a',personal:[item]})
  const {vm}=mount()
  await vi.waitFor(()=>expect(vm.ready).toBe(true))
  vm.open()
  await nextTick()
  const input=document.querySelector('.private-sheet input')
  input.value=item.text
  input.dispatchEvent(new Event('input'))
  await nextTick()
  button('登録').click()
  await vi.waitFor(()=>expect(vm.items.map(t=>t.text)).toContain(item.text))
  expect(JSON.parse(apiFetch.mock.calls[1][1].body)).toEqual({personalTask:{actor:'a',op:'add',text:item.text,day:item.day,repeat:'once'}})
  vm.open(vm.items[0])
  await nextTick()
  expect(button('コピー').disabled).toBe(true)
})
it('登録すると、新しい1件の id を返す。決められなければ true',async()=>{
  const list=ids=>({actor:'a',personal:ids.map(id=>({...item,id}))})
  apiFetch.mockResolvedValueOnce(list(['p1']))
  const {vm}=mount()
  await vi.waitFor(()=>expect(vm.ready).toBe(true))
  const add={op:'add',text:item.text,day:item.day,repeat:'daily'}
  apiFetch.mockResolvedValueOnce({ok:true}).mockResolvedValueOnce(list(['p1','p2']))
  expect(await vm.save(add)).toBe('p2')
  apiFetch.mockResolvedValueOnce({ok:true}).mockResolvedValueOnce(list(['p1','p2','p3','p4']))
  expect(await vm.save(add)).toBe(true)
})
