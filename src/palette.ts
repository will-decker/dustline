import { Color } from 'three'

// The paint layer is tagged in the Blender export. Hazard, brake and
// navigation lights retain their functional colours independently.
export const choices=[
  {name:'Signal orange',paint:0xf45d16,ui:'#ff8040'},
  {name:'Glacier blue',paint:0x198ed6,ui:'#69c2ff'},
  {name:'Sulfur yellow',paint:0xeab922,ui:'#ffda4c'},
  {name:'Porcelain',paint:0xe3e1d5,ui:'#eeeae0'}
] as const
export const enamel={value:new Color(choices[0].paint)}
export let accent:string=choices[0].ui
export let paintIndex=0
export function paint(index?:number){
  try{
    if(index===undefined)index=Number(localStorage.getItem('dustline-paint'))
    else localStorage.setItem('dustline-paint',String(index))
  }catch{ /* The standalone game can run without storage permissions. */ }
  paintIndex=index!==undefined&&choices[index]?index:0
  const value=choices[paintIndex]
  accent=value.ui
  document.documentElement.style.setProperty('--orange',accent)
  document.documentElement.style.setProperty('--paint','#'+value.paint.toString(16).padStart(6,'0'))
  enamel.value.setHex(value.paint)
}
