import {it,expect,vi,afterEach} from 'vitest'
import {createApp,nextTick} from 'vue'
import {apiFetch} from '../utils/api.js'
import {currentStaff,staffNames} from '../composables/useAuth.js'
import {askConfirm} from '../composables/askConfirm.js'
import {nextDay,scheduled} from '../composables/usePersonalTasks.js'
import {reminderOk} from '../composables/taskFeatures.js'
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
const button=label=>[...document.querySelectorAll('.wf button, .wp button')].find(b=>b.textContent.includes(label))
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
  expect(document.querySelector('.wf-t').value).toBe(item.text)
  let resolve
  apiFetch.mockImplementationOnce(()=>new Promise(r=>{resolve=r}))
  currentStaff.value={id:'b'}
  await nextTick()
  expect(document.querySelector('.wf, .wp')).toBeNull()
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
  const input=document.querySelector('.wf-t')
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

it('時刻・メモ・サブタスク: 詳細に出て、続けて押した✓は終わりの形まで送る。残りがあれば確かめてから済みにする',async()=>{
  let cur={...item,time:'09:00',note:'第3章から',steps:[{id:'x1',text:'テキスト'},{id:'x2',text:'問題集'}],ticks:{}}
  const sent=[]
  apiFetch.mockImplementation(async(_,o)=>{
    if(o?.method!=='POST') return {actor:'a',details:true,personal:[cur]}
    const p=JSON.parse(o.body).personalTask; sent.push([p.op,p.ids??p.done,p.version])
    cur={...cur,version:String(Number(cur.version)+1),...(p.op==='steps'?{ticks:{[p.on]:p.ids}}:{completed:[p.on]})}
    return {ok:true}
  })
  const {vm}=mount()
  await vi.waitFor(()=>expect(vm.items).toHaveLength(1))
  vm.open(vm.items[0]); await nextTick()
  const rows=()=>[...document.querySelectorAll('.wp .wi-n')], on=()=>rows().map(x=>x.getAttribute('aria-pressed'))
  expect(document.querySelector('.wp').textContent).toContain('9:00'); expect(document.querySelector('.wp .wp-note').textContent).toBe('第3章から')
  rows()[0].click(); await nextTick(); rows()[1].click(); await nextTick(); expect(on()).toEqual(['true','true'])
  rows()[0].click(); await nextTick(); expect(on()).toEqual(['false','true'])
  await vi.waitFor(()=>expect(cur.ticks).toEqual({[item.day]:['x2']}))
  expect(sent.map(x=>x[2])).toEqual(sent.map((_,i)=>String(i+1)))
  askConfirm.mockResolvedValueOnce(false).mockResolvedValueOnce(true)
  expect(await vm.toggle(vm.items[0])).toBe(false); expect(cur.completed).toEqual([])
  expect(await vm.toggle(vm.items[0])).toBe(true); expect(cur.completed).toEqual([item.day])
  vm.open(vm.items[0]); await nextTick(); button('メモ').click(); await nextTick(); await nextTick()
  expect(document.querySelector('.wf [data-panel=memo] textarea').value).toBe('第3章から')
})

it('リマインド: 対応する Worker だけ。次の回の時刻を候補に出し、繰り返しは1度だけと断る',async()=>{
  reminderOk.value=true
  const t={...item,time:'09:00'}
  expect(nextDay({...t,day:'2026-12-28',completed:['2026-12-28']},'2026-12-28')).toBe('2026-12-29')
  expect(nextDay({...t,day:'2026-12-23',repeat:'weekly'},'2026-12-24')).toBe('2026-12-30')
  expect(nextDay({...t,day:'2026-12-23',repeat:'once'},'2026-12-28')).toBe('2026-12-23')
  const sheetOf=async more=>{
    apiFetch.mockImplementation(async(_,o)=>o?.method==='POST'?{ok:true}:{actor:'a',details:true,more,personal:[{...t,completed:[localDateKey()]}],reminders:[]})
    const {vm}=mount(); await vi.waitFor(()=>expect(vm.items).toHaveLength(1)); vm.open(vm.items[0]); await nextTick()
  }
  await sheetOf(false); expect(button('リマインド').disabled).toBe(true); app.unmount()
  await sheetOf(true); button('リマインド').click(); await nextTick()
  const choice=[...document.querySelectorAll('.tr button')].find(b=>b.textContent.includes('その時刻'))
  expect(choice.textContent).toContain('明日 9:00')
  choice.click(); await vi.waitFor(()=>expect(apiFetch.mock.calls.some(c=>c[1]?.method==='POST')).toBe(true))
  const [path,o]=apiFetch.mock.calls.find(c=>c[1]?.method==='POST')
  expect([path,JSON.parse(o.body).taskId]).toEqual(['/store/SHOPAA/reminders','p1'])
  reminderOk.value=false
})
