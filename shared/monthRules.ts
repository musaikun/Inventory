import {utcDateKey} from './dateKey.js'
import {isHoliday} from './jpHolidays.js'

// W: 第1〜5・最終(L)曜日、E: 月末の何日前、B: 最終営業日から何営業日前
export function specialMonth(x:string):boolean {
  return /^(?:W[1-5L][0-6]|E(?:[1-9]|1\d|2[0-7])|B(?:[0-9]|1[0-5]))$/.test(x)
}
export function monthRule(x:string):boolean {
  return specialMonth(x)||/^(?:[1-9]|[12]\d|3[01]|L)$/.test(x)
}
export function monthLabel(x:string):string {
  if (x==='L') return '月末'
  if (x.startsWith('W')) return (x[1]==='L'?'最終':'第'+x[1])+'日月火水木金土'[Number(x[2])]+'曜日'
  if (x.startsWith('E')) return '月末の'+x.slice(1)+'日前'
  if (x.startsWith('B')) return x==='B0'?'最終営業日':'最終営業日の'+x.slice(1)+'営業日前'
  return x+'日'
}
function businessDay(year:number,month:number,last:number,offset:number){
  for(let n=last;n>0;n--){
    const d=new Date(Date.UTC(year,month,n))
    if(d.getUTCDay()%6===0 || isHoliday(d.toISOString())) continue
    if(offset--===0) return n
  }
  return 0
}
export function monthlyOn(date:string,x:string):boolean {
  if(!monthRule(x)) return false
  const d=new Date(date+'T00:00:00Z')
  const year=d.getUTCFullYear(),month=d.getUTCMonth(),day=d.getUTCDate()
  const last=new Date(Date.UTC(year,month+1,0)).getUTCDate()
  if(x[0]==='W') return d.getUTCDay()===Number(x[2]) &&
    (x[1]==='L'?day+7>last:Math.ceil(day/7)===Number(x[1]))
  if(x[0]==='B') return day===businessDay(year,month,last,Number(x.slice(1)))
  if(x[0]==='E') return day===last-Number(x.slice(1))
  return day===(x==='L'?last:Math.min(Number(x),last))
}
export function upcoming(start:string,rules:string[]):string[]{
  const days:string[]=[]
  if(!rules.length||!rules.every(monthRule)||!Number.isFinite(Date.parse(start))) return days
  const d=new Date(start)
  for(let i=0;i<550&&days.length<3;i++){
    const date=utcDateKey(d)
    if(rules.some(x=>monthlyOn(date,x))) days.push(date)
    d.setUTCDate(d.getUTCDate()+1)
  }
  return days
}

export type Frequency='once'|'daily'|'weekly'|`weekly:${string}`|`monthly:${string}`
export function frequency(x:unknown):x is Frequency {
  if(x==='once'||x==='daily'||x==='weekly') return true
  if(typeof x!=='string'||x.length>100) return false
  if(/^weekly:[0-6](,[0-6]){0,6}$/.test(x)) return true
  if(!x.startsWith('monthly:')) return false
  const values=x.slice(8).split(',')
  return values.every(monthRule)&&(values.length===1||!values.some(specialMonth))
}
export function personalOn(start:string,repeat:Frequency,date:string):boolean {
  if(date<start) return false
  if(repeat==='once') return date===start
  if(repeat==='daily') return true
  const weekday=new Date(date).getUTCDay()
  if(repeat==='weekly') return weekday===new Date(start).getUTCDay()
  if(repeat.startsWith('weekly:')) return repeat.slice(7).split(',').includes(String(weekday))
  return repeat.slice(8).split(',').some(x=>monthlyOn(date,x))
}
