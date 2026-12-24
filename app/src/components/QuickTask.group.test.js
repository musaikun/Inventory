// 登録の「複数人（全員完了）」: 繰り返しは対応する Worker のときだけ
import {it,expect,vi,afterEach} from 'vitest'
import {createApp,h,nextTick} from 'vue'
vi.mock('../utils/api.js',()=>({HTTP_BASE:'',WS_BASE:'',ApiError:Error,apiFetch:vi.fn(async()=>({})),setAuthInvalidatedHandler:vi.fn()}))
vi.mock('../composables/useAuth.js',async orig=>{
  const {ref}=await import('vue')
  return {...(await orig()),staffNames:ref([{id:'owner',name:'店長',owner:true},{id:'b',name:'佐藤'}])}
})
let app
async function mount(groupRepeat,setup){
  const {default:QuickTask}=await import('./QuickTask.vue')
  const {createTaskForm}=await import('../composables/taskFormState.js')
  const {ref}=await import('vue')
  const {f}=createTaskForm({quick:true,date:'2099-01-05',startKind:'',presetTime:'',presetWho:'',template:null,checklist:null,draft:null,editOf:null,editEvent:null,editTaskOf:null},ref([]),ref(true),()=>false,'2099-01-05')
  f.name.value='検温'
  setup?.(f)
  const group=vi.fn(async()=>true),close=vi.fn(),el=document.createElement('div')
  let vm
  app=createApp({render:()=>h(QuickTask,{ref:x=>{vm=x},form:f,rows:[{id:'repeat',label:'繰り返し',value:'毎日',set:f.repeat.value!=='none'}],today:'2099-01-05',targets:{group,groupRepeat},
    canSubmit:true,busy:false,showNote:true,single:true,notifyOk:false,saved:false,kind:'',onClose:close})})
  document.body.append(el)   // つながっていない checkbox は change を出さない
  app.mount(el)
  await nextTick()
  return {el,group,close,submit:()=>vm.submit()}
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
