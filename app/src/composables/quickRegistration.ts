import type {Frequency} from '../../../shared/monthRules.js'
export type RegistrationTargets={
  personal?:(item:{text:string,day:string,repeat:Frequency})=>Promise<boolean>
  group?:(item:{text:string,day:string,ids:string[],repeat:Frequency})=>Promise<boolean>
  groupRepeat?:boolean   // 全員完了を繰り返せる Worker（0069）
  notice?:(item:{id:string,title:string,body:string})=>Promise<boolean>
}
