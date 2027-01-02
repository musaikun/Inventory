import {it,expect} from 'vitest'
import {createD1} from './d1Harness.js'
import {handleTaskUpsert} from '../src/taskStore.js'
import {taskFiles} from '../src/taskFiles.js'
const code='SHOPAA'
async function setup(){
  const h=createD1(),objects=new Map()
  h.seedStore(code)
  const token=h.seedToken(code)
  await handleTaskUpsert(h.db,code,{id:'t1',date:'2026-12-01',text:'確認',updatedAt:new Date().toISOString()})
  const IMAGES={
    async list({prefix}){return {objects:[...objects.keys()].filter(key=>key.startsWith(prefix)).map(key=>({key,size:objects.get(key).byteLength}))}},
    async put(k,b){objects.set(k,b)},async get(k){return {body:objects.get(k)}},async delete(k){objects.delete(k)},
  }
  function call(method='GET',query='',name='',data='内容'){
    const url=new URL('https://test.invalid/files'+query)
    const headers={Authorization:'Bearer '+token}
    const body=name?new FormData():undefined
    if(body){body.append('file',new Blob([data]),name);headers['Content-Length']='320'}
    return taskFiles({request:new Request(url,{method,headers,body}),env:{DB:h.db,IMAGES},code,url,origin:'',allowedOrigin:''},'t1')
  }
  return {h,call,objects,token}
}
it('店舗・業務単位で添付し、ダウンロードと削除ができる',async()=>{
  const {call,objects}=await setup()
  expect((await call('POST','','添付.pdf')).status).toBe(200)
  const {files:[f]}=await (await call()).json()
  expect(f.name).toBe('添付.pdf')
  const r=await call('GET','?file='+f.id)
  expect(r.headers.get('Cache-Control')).toContain('no-store')
  expect(await r.text()).toBe('内容')
  expect((await call('POST','?file='+f.id+'&remove=1')).status).toBe(200)
  expect(objects.size).toBe(0)
})
it('写真は位置情報を除いて保存し、写真として読めないものは断る',async()=>{
  const {call,objects}=await setup()
  // 1画素の PNG に、位置の文字（tEXt）を足したもの
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==','base64')
  const note=Buffer.concat([Buffer.from([0,0,0,6]),Buffer.from('tEXtGPS\x0035'),Buffer.alloc(4)])
  expect((await call('POST','','写真.png',Buffer.concat([png.subarray(0,33),note,png.subarray(33)]))).status).toBe(200)
  expect(Buffer.from([...objects.values()][0])).toEqual(png)
  expect((await call('POST','','写真.jpg')).status).toBe(400)
  expect(objects.size).toBe(1)
})
it('音声を付けられる。動画と、形の名前が無いものは断る',async()=>{
  const {call,objects}=await setup()
  for(const n of ['引き継ぎ.m4a','朝礼.MP3','a.wav','a.aac']) expect((await call('POST','',n)).status,n).toBe(200)
  for(const n of ['a.mp4','a.mov','a.webm','m4a','a.constructor']) expect((await call('POST','',n)).status,n).toBe(400)
  expect(objects.size).toBe(4)
})
it('形式・完了・閲覧制限を検査する',async()=>{
  const {h,call,token}=await setup()
  expect((await call('POST','','data.html')).status).toBe(400)
  h.sqlite.exec("UPDATE tasks SET done_at='2026-11-01'")
  expect((await call('POST','','data.pdf')).status).toBe(403)
  h.sqlite.exec("INSERT INTO staff(id,shop_code,name,role,status,created_at,updated_at) VALUES ('s','SHOPAA','鈴木','staff','active','2026','2026')")
  h.sqlite.prepare("UPDATE auth_tokens SET staff_id='s' WHERE token=?").run(token)
  h.sqlite.exec("UPDATE tasks SET visibility='admins'")
  expect((await call()).status).toBe(404)
})
