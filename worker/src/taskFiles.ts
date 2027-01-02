import {fileOwner} from './fileOwner.js'
import {authContext} from './staffHandler.js'
import {corsHeaders,jsonResponse} from './httpResponse.js'
import type {StoreCtx} from './routeTable.js'
import {isPhotoName,stripPhotoMeta,PHOTO_UNREADABLE} from '../../shared/photoMeta.js'
import {isTaskFile,TASK_FILE_BYTES as limit,TASK_FILES_MAX} from '../../shared/taskFiles.js'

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
  if(!file||typeof file==='string'||!file.size||file.size>limit||!isTaskFile(file.name)||
    file.name.length>120||/[\\/\u202a-\u202e\u2066-\u2069]/.test(file.name)||Array.from(file.name).some(ch=>ch.charCodeAt(0)<32)){
    return reply(c,400,{error:'ファイル名・形式・サイズを確認してください'})
  }
  const name=encodeURIComponent(file.name)
  if(name.length>700) return reply(c,400,{error:'ファイル名を短くしてください'})
  const existing=await bucket.list({prefix,limit:TASK_FILES_MAX})
  if(existing.objects.length>=TASK_FILES_MAX) return reply(c,409,{error:`添付は${TASK_FILES_MAX}件までです`})
  // 写真の位置情報などは保存しない（端末でも送る前に取り除く。古い画面から来た分もここで）
  const raw=new Uint8Array(await file.arrayBuffer())
  const bytes=isPhotoName(file.name)?stripPhotoMeta(raw):raw
  if(!bytes) return reply(c,400,{error:PHOTO_UNREADABLE})
  await bucket.put(prefix+crypto.randomUUID()+'/'+name,bytes,{httpMetadata:{contentType:'application/octet-stream'}})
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
  const at=await fileOwner(env.DB,code,who,url.searchParams.get('of')??'',id)
  if(!at) return missing(c)
  const bucket=env.IMAGES
  if(!bucket) return reply(c,503,{error:'添付を利用できません'})
  const prefix=at.prefix
  const file=url.searchParams.get('file')
  if(request.method==='POST'){
    if(!at.editable) return reply(c,403,{error:'添付を変更できません'})
    if(!file) return upload(c,prefix,bucket)
    if(url.searchParams.get('remove')!=='1') return missing(c)
  }
  const page=await bucket.list({prefix})
  const files=page.objects.map(o=>{
    const [key,name]=o.key.slice(prefix.length).split('/')
    return {id:key,name:decodeURIComponent(name??''),size:o.size}
  })
  if(!file) return reply(c,200,{files,editable:at.editable})
  const obj=page.objects.find(o=>o.key.slice(prefix.length).split('/')[0]===file)
  if(!obj) return missing(c)
  if(request.method==='GET') return read(c,bucket,obj.key)
  await bucket.delete(obj.key)
  return reply(c,200,{ok:true})
}
