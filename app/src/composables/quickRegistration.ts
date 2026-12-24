import type {Frequency} from '../../../shared/monthRules.js'
// 返すのは登録できたか。新しい業務の id が分かればその id（添付を送るのに使う）
export type RegistrationTargets={
  personal?:(item:{text:string,day:string,repeat:Frequency})=>Promise<string|boolean>
  group?:(item:{text:string,day:string,ids:string[],repeat:Frequency})=>Promise<string|boolean>
  groupRepeat?:boolean   // 全員完了を繰り返せる Worker（0069）
  notice?:(item:{id:string,title:string,body:string})=>Promise<boolean>
}
