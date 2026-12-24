import {canEdit} from '../../shared/taskRights.js'
import {loadTaskForWrite} from './taskSave.js'
import {authContext,ctxCan} from './staffHandler.js'
import {corsHeaders,jsonResponse} from './httpResponse.js'
import type {StoreCtx} from './routeTable.js'

const limit=5*1024*1024
const accepted=/\.(?:jpg|jpeg|png|webp|heic|pdf|txt|csv|docx|xlsx|pptx)$/i
function reply(c:StoreCtx,status:number,result:unknown){
  const r=jsonResponse(result,status,c.origin,c.allowedOrigin)
  r.headers.set('Cache-Control','private, no-store')
  return r
}
function missing(c:StoreCtx){return reply(c,404,{error:'見つかりません'})}

async function upload(c:StoreCtx,prefix:string,bucket:R2Bucket){
  const size=Number(c.request.headers.get('Content-Length'))
  if(!Number.isSafeInteger(size)||size<=0||size>limit+16384) return reply(c,413,{error:'5MB以内のファイルを選んでください'})
  const form=await c.request.formData().catch(()=>null)
  const file=form?.get('file')
  if(!file||typeof file==='string'||!file.size||file.size>limit||!accepted.test(file.name)||
    file.name.length>120||/[\\/\u202a-\u202e\u2066-\u2069]/.test(file.name)||Array.from(file.name).some(ch=>ch.charCodeAt(0)<32)){
    return reply(c,400,{error:'ファイル名・形式・サイズを確認してください'})
  }
  const name=encodeURIComponent(file.name)
  if(name.length>700) return reply(c,400,{error:'ファイル名を短くしてください'})
  const existing=await bucket.list({prefix,limit:10})
  if(existing.objects.length>=10) return reply(c,409,{error:'添付は10件までです'})
  await bucket.put(prefix+crypto.randomUUID()+'/'+name,await file.arrayBuffer(),{httpMetadata:{contentType:'application/octet-stream'}})
  return reply(c,200,{ok:true})
}
async function read(c:StoreCtx,bucket:R2Bucket,key:string){
  const object=await bucket.get(key)
  if(!object) return missing(c)
  return new Response(object.body,{headers:{...corsHeaders(c.origin,c.allowedOrigin),
    'Content-Type':'application/octet-stream','Content-Disposition':"attachment; filename*=UTF-8''"+key.split('/').at(-1),
    'X-Content-Type-Options':'nosniff','Cache-Control':'private, no-store'}})
}
export async function taskFiles(c:StoreCtx,id:string){
  const {env,code,request,url}=c
  const who=await authContext(env.DB,request)
  if(!who||who.shopCode!==code) return reply(c,403,{error:'ログインが必要です'})
  const t=await loadTaskForWrite(env.DB,code,id)
  if(!t||t.deleted_at||t.kind||(t.visibility&&!who.isAdmin)) return missing(c)
  const bucket=env.IMAGES
  if(!bucket) return reply(c,503,{error:'添付を利用できません'})
  const prefix=code+'/task-files/'+id+'/'
  const file=url.searchParams.get('file')
  if(request.method==='POST'){
    const allowed=canEdit({id,doneAt:t.done_at,createdById:t.created_by_id,createdBy:t.created_by},
      {id:who.staffId||'owner',admin:who.isAdmin,owner:!who.staffId,canCreate:ctxCan(who,'task.create'),editOthers:ctxCan(who,'task.editOthers')})
    if(!allowed) return reply(c,403,{error:'添付を変更できません'})
    if(!file) return upload(c,prefix,bucket)
    if(url.searchParams.get('remove')!=='1') return missing(c)
  }
  const page=await bucket.list({prefix})
  const files=page.objects.map(o=>{
    const [key,name]=o.key.slice(prefix.length).split('/')
    return {id:key,name:decodeURIComponent(name??''),size:o.size}
  })
  if(!file) return reply(c,200,{files})
  const obj=page.objects.find(o=>o.key.slice(prefix.length).split('/')[0]===file)
  if(!obj) return missing(c)
  if(request.method==='GET') return read(c,bucket,obj.key)
  await bucket.delete(obj.key)
  return reply(c,200,{ok:true})
}
