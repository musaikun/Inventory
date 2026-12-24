// 登録の「複数人（全員完了）」: 繰り返しは対応する Worker のときだけ
import {it,expect,vi,afterEach} from 'vitest'
import {createApp,h,nextTick} from 'vue'
vi.mock('../utils/api.js',()=>({HTTP_BASE:'',WS_BASE:'',ApiError:Error,apiFetch:vi.fn(async()=>({ok:true})),setAuthInvalidatedHandler:vi.fn()}))
vi.mock('../composables/useAuth.js',async orig=>{
  const {ref}=await import('vue')
  return {...(await orig()),staffNames:ref([{id:'owner',name:'店長',owner:true},{id:'b',name:'佐藤'}])}
})
let app
async function mount(groupRepeat,setup,result=true){
  ;(await import('../composables/taskFeatures.js')).ownFiles.value=groupRepeat
  ;(await import('../composables/storeShopCode.js')).shopCode.value='SHOPAA'
  const {default:QuickTask}=await import('./QuickTask.vue')
  const {createTaskForm}=await import('../composables/taskFormState.js')
  const {ref}=await import('vue')
  const {f}=createTaskForm({quick:true,date:'2099-01-05',startKind:'',presetTime:'',presetWho:'',template:null,checklist:null,draft:null,editOf:null,editEvent:null,editTaskOf:null},ref([]),ref(true),()=>false,'2099-01-05')
  f.name.value='検温'
  setup?.(f)
  const group=vi.fn(async()=>result),personal=vi.fn(async()=>result),close=vi.fn(),el=document.createElement('div')
  let vm
  app=createApp({render:()=>h(QuickTask,{ref:x=>{vm=x},form:f,rows:[{id:'repeat',label:'繰り返し',value:'毎日',set:f.repeat.value!=='none'}],today:'2099-01-05',targets:{group,personal,groupRepeat},
    canSubmit:true,busy:false,showNote:true,single:true,notifyOk:false,saved:false,kind:'',onClose:close})})
  document.body.append(el)   // つながっていない checkbox は change を出さない
  app.mount(el)
  await nextTick()
  return {el,f,group,personal,close,submit:()=>vm.submit()}
}
const option=el=>el.querySelector('option[value=group]')
afterEach(()=>{app?.unmount();document.body.innerHTML=''})
it('対応する Worker では、繰り返しつきで登録できる',async()=>{
  const {el,group,close,submit}=await mount(true,f=>{f.repeat.value='daily'})
  expect(option(el).disabled).toBe(false)
  const s=el.querySelector('select')
  s.value='group';s.dispatchEvent(new Event('change'))
  await nextTick()
  el.querySelector('.members input').click()
  await nextTick()
  expect(el.textContent).toContain('毎回、全員が完了するとその回が完了します')
  expect([el.querySelector('[role=alert]')?.textContent,el.querySelector('.ta-go').disabled]).toEqual([undefined,false])
  await submit()
  expect(group).toHaveBeenCalledWith({text:'検温',day:'2099-01-05',ids:['owner','b'],repeat:'daily'})
  expect(close).toHaveBeenCalled()
})
it('古い Worker では、繰り返しと一緒に選べない',async()=>{
  const {el}=await mount(false,f=>{f.repeat.value='daily'})
  expect(option(el).disabled).toBe(true)
})
const pick=async(el,v)=>{const s=el.querySelector('select');s.value=v;s.dispatchEvent(new Event('change'));await nextTick()}
it('自分のみ・全員完了に、登録と同時に添付を送る。送れない分だけ残して送り直す',async()=>{
  const {apiFetch}=await import('../utils/api.js')
  const sent=[]
  let fail=true
  apiFetch.mockImplementation(async(path,o)=>{
    const n=o.body.get('file').name
    sent.push([path,n])
    if(fail&&n==='b.pdf') throw new Error('offline')
    return {ok:true}
  })
  const {el,f,personal,close,submit}=await mount(true,x=>{x.files.value=[new File(['x'],'a.pdf'),new File(['x'],'b.pdf')]},'p1')
  expect(el.querySelector('option[value=private]').disabled).toBe(false)
  await pick(el,'private')
  await submit()
  expect(close).not.toHaveBeenCalled()
  expect(el.querySelector('[role=alert]').textContent).toContain('業務は登録しました。添付1件')
  fail=false
  await submit()
  expect(personal).toHaveBeenCalledOnce()
  expect(sent.map(x=>x[1])).toEqual(['a.pdf','b.pdf','b.pdf'])
  expect(sent[0][0]).toBe('/store/SHOPAA/tasks/p1/files?of=personal')
  expect([f.files.value.length,close.mock.calls.length]).toEqual([0,1])
})
it('登録した業務の id が分からなければ、二重に登録させず、開いて足すよう伝える',async()=>{
  const {el,personal,close,submit}=await mount(true,x=>{x.files.value=[new File(['x'],'a.pdf')]},true)
  await pick(el,'private')
  await submit()
  expect(el.querySelector('[role=alert]').textContent).toContain('登録した業務を開いて')
  await submit()
  expect(personal).toHaveBeenCalledOnce()
  expect(close).toHaveBeenCalledOnce()
})
