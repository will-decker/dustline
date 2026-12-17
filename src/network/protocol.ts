import type {Sample} from '../simulation/frame'
import type {Side} from '../simulation/arena'
export const CHANNEL='/duel'
export const ID=/^[a-zA-Z0-9_-]{24}$/
export type ServerMessage=
  |{type:'joined',id:string}
  |{type:'start',round:number,side:Side,sample:Sample,delay:number}
  |{type:'sample',sample:Sample}
  |{type:'vote',mine:boolean,other:boolean}
  |{type:'leave'}
  |{type:'pong',at:number}
  |{type:'error',text:string}
export type ClientMessage=
  |{type:'join',id?:string}
  |{type:'drive',accel:number,turn:number,brake:boolean,pulse?:number[],shown?:number,recover?:boolean}
  |{type:'again'}
  |{type:'ping',at:number}
