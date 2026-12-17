import RAPIER from '@dimforge/rapier3d-compat'
import {readFileSync} from 'node:fs'
import {Course} from '../src/simulation/course'
export function loadCourse(){
  function grid(file:string){
    const bytes=readFileSync(new URL('../public/maps/'+file+'.bin',import.meta.url))
    return new Int16Array(bytes.buffer,bytes.byteOffset,bytes.length/2)
  }
  return new Course(grid('run'),grid('extension'))
}
await RAPIER.init()
