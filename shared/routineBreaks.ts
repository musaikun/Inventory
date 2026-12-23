import {utcDateKey} from './dateKey.js'

function validDay(v:unknown):v is string {
  return typeof v==='string' && /^\d{4}-\d\d-\d\d$/.test(v) && Number.isFinite(Date.parse(v)) && utcDateKey(v)===v
}
export function validBreaks(v:unknown):v is [string,string][] {
  return Array.isArray(v)&&v.length<=100&&v.every((pair:unknown)=>Array.isArray(pair)&&pair.length===2&&
    validDay(pair[0])&&validDay(pair[1])&&pair[0]<=pair[1])
}
export function onBreak(v:unknown,date:string){
  return Array.isArray(v)&&v.some((pair:unknown)=>Array.isArray(pair)&&typeof pair[0]==='string'&&
    typeof pair[1]==='string'&&pair[0]<=date&&date<=pair[1])
}
