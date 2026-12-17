// Summarise real requestAnimationFrame intervals, independently of exports.
import {readdirSync,readFileSync,existsSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
const [directory='proof/expansion/checks']=process.argv.slice(2)
const records=[]
const read=file=>JSON.parse(readFileSync(file,'utf8'))
for(const name of readdirSync(directory).sort()){
  const file=join(directory,name,'report.json')
  if(!existsSync(file))continue
  const {version,gpu,logs,startup,errors}=read(file)
  if(!Array.isArray(logs))continue
  for(const log of logs){
    const {name:pass,pixels,wall,state,lens,hits,airHits,elapsed}=log
    const detail=read(join(directory,name,pass+'.json'))
    const total=detail.wall.reduce((x,y)=>x+y,0)
    const gap=detail.wall.indexOf(Math.max(...detail.wall))
    const at=detail.wall.slice(0,gap).reduce((x,y)=>x+y,0)/1000
    const stalls=detail.wall.flatMap((dt,i)=>dt>=50?[{frame:i+1,gap:+dt.toFixed(2)}]:[])
    const record={name,pass,lens,version,gpu,errors,state,hits,airHits,elapsed,bootMs:+startup.toFixed(1),wall,
      resolution:pixels.map(p=>p.width+'×'+p.height).join(' → '),clearanceM:+log.clearance.toFixed(2),
      worstFrameAtSeconds:+at.toFixed(3),seconds:+(total/1e3).toFixed(2),stalls}
    records.push(record)
    console.log([name,pass,state,wall.fps,wall.median,wall.p95,wall.p99,wall.max,'at',at.toFixed(1),wall.over50,record.resolution].join(' '))
  }
}
writeFileSync(join(directory,'frame-times.json'),JSON.stringify(records,null,2)+'\n')
