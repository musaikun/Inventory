// 全員完了の繰り返しの一覧: これまでの回・対象者の変更・終了、見るだけの人
import {it,expect,vi,afterEach} from 'vitest'
import {createApp,h,nextTick} from 'vue'
import {apiFetch} from '../utils/api.js'
import {askConfirm} from '../composables/askConfirm.js'
import {pastDays} from '../services/groupRepeat.js'
import GroupRules from './GroupRules.vue'
vi.mock('../utils/api.js',()=>({apiFetch:vi.fn(),ApiError:Error}))
vi.mock('../composables/useAuth.js',async()=>{
  const {ref}=await import('vue')
  return {isAuthenticated:ref(true),isAdmin:ref(false),currentStaff:ref({id:'a'}),can:()=>true,
    staffNames:ref([{id:'a',name:'山田'},{id:'b',name:'佐藤'},{id:'c',name:'鈴木'}])}
})
vi.mock('../composables/storeShopCode.js',()=>({shopCode:{value:'SHOPAA'}}))
vi.mock('../composables/askConfirm.js',()=>({askConfirm:vi.fn(async()=>true)}))
const rule={id:'r',text:'検温',start:'2026-12-01',repeat:'weekly:1,3',end:null,version:2,editable:true,ids:['a','b','gone']}
let app
async function mount(rules,state=0){
  apiFetch.mockImplementation(async(_,o)=>o?.method?{ok:true}:{actor:'a',groups:[],repeats:true,rules,closed:null})
  const el=document.createElement('div')
  app=createApp({render:()=>h(GroupRules,{state,q:''})})
  app.mount(el)
  for(let i=0;i<4;i++) await nextTick()
  return el
}
const btn=t=>[...document.querySelectorAll('.gr-sheet button')].find(b=>b.textContent===t)
const sent=()=>apiFetch.mock.calls.filter(c=>c[1]?.method==='POST'&&String(c[1].body).includes('groupTask')).map(c=>JSON.parse(c[1].body).groupTask)
afterEach(()=>{app?.unmount();vi.clearAllMocks()})
it('対象者を変えて保存し、終えられる。いない人は選んだ状態から外す',async()=>{
  const el=await mount([rule,{...rule,id:'x',end:'2026-12-02'}])
  expect(el.querySelectorAll('.gr-card')).toHaveLength(1)
  expect(el.textContent).toContain('毎週 月・水 ・ 全員完了 3人')
  el.querySelector('button').click()
  await nextTick()
  expect([...document.querySelectorAll('.gr-sheet input[type=checkbox]')].map(x=>x.checked)).toEqual([true,true,false])
  btn('対象者を保存').click()
  await vi.waitFor(()=>expect(sent()).toEqual([{op:'members',id:'r',version:2,ids:['a','b'],actor:'a'}]))
  await vi.waitFor(()=>expect(document.querySelector('.gr-sheet')).toBeNull())
  el.querySelector('button').click()
  await nextTick()
  btn('この繰り返しを終える').click()
  await vi.waitFor(()=>expect(sent().at(-1)).toEqual({op:'end',id:'r',version:2,actor:'a'}))
  expect(askConfirm).toHaveBeenCalledOnce()
})
it('対象者だけの人には、変更と終了を出さない',async()=>{
  const el=await mount([{...rule,editable:false,ids:undefined}])
  el.querySelector('button').click()
  await nextTick()
  expect(btn('この繰り返しを終える')).toBeUndefined()
  expect(document.querySelector('.gr-sheet').textContent).toContain('作った人と管理者')
})
it('誰も付けなかった回は0%。始まる前・休業日・今日のまだの回は数えない',()=>{
  const r={...rule,start:'2026-12-20',repeat:'daily'}
  const closed={week:[],dates:[['2026-12-21','2026-12-21']]}
  expect(pastDays(r,closed,[{rule:'r',day:'2026-12-22',percent:100},{rule:'z',day:'2026-12-23',percent:50},{rule:'r',day:'2026-12-24',percent:50}],'2026-12-24'))
    .toEqual([{day:'2026-12-23',percent:0},{day:'2026-12-22',percent:100},{day:'2026-12-20',percent:0}])
})
