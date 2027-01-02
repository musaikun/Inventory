import type {DetailFields} from '../services/ownDetails.js'
import type {Frequency} from '../../../shared/monthRules.js'
// 返すのは登録できたか。新しい業務の id が分かればその id（添付を送るのに使う）
export type OwnItem={text:string,day:string,repeat:Frequency,end?:string|null}   // end は終わる日（対応した Worker のときだけ送る）
/** 時刻・メモ・サブタスク（対応した Worker のときだけ送る・0072・0073） */
export type OwnDetails=DetailFields
export type RegistrationTargets={
  personal?:(item:OwnItem&OwnDetails)=>Promise<string|boolean>
  group?:(item:OwnItem&OwnDetails&{ids:string[]})=>Promise<string|boolean>
  groupRepeat?:boolean   // 全員完了を繰り返せる Worker（0069）
  notice?:(item:{id:string,title:string,body:string})=>Promise<boolean>
}
