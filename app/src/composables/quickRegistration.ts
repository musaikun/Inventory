import type {Frequency} from '../../../shared/monthRules.js'
export type RegistrationTargets={
  personal?:(item:{text:string,day:string,repeat:Frequency})=>Promise<boolean>
  group?:(item:{text:string,day:string,ids:string[]})=>Promise<boolean>
  notice?:(item:{id:string,title:string,body:string})=>Promise<boolean>
}
