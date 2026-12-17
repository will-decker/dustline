import {createServer,Server} from 'node:http'
import {readFileSync,statSync} from 'node:fs'
import {networkInterfaces} from 'node:os'
import {fileURLToPath} from 'node:url'
import {brotliCompressSync,constants} from 'node:zlib'
import {attachRooms} from './rooms'

const flags=process.argv.slice(2),lan=flags.includes('--lan')
const development=process.env.DUSTLINE_PACKAGE!=='1'&&flags.includes('--dev')
const port=Number(flags.includes('--port')?flags[flags.indexOf('--port')+1]:process.env.PORT||(development?5188:5189))
const host=lan?'0.0.0.0':process.env.DUSTLINE_HOST||'127.0.0.1'
const types:Record<string,string>={
  html:'text/html; charset=utf-8',js:'text/javascript; charset=utf-8',css:'text/css; charset=utf-8',
  svg:'image/svg+xml',jpg:'image/jpeg',webp:'image/webp',woff2:'font/woff2',md:'text/plain; charset=utf-8',
  txt:'text/plain; charset=utf-8',glb:'model/gltf-binary',bin:'application/octet-stream'
}
async function launch(){
  if(process.env.DUSTLINE_PACKAGE!=='1'&&development){
    const {createServer:dev}=await import('vite')
    const vite=await dev({server:{host,port,strictPort:true}})
    if(!(vite.httpServer instanceof Server))throw Error("DUSTLINE requires an HTTP server with WebSocket upgrades.")
    await attachRooms(vite.httpServer)
    await vite.listen();vite.printUrls()
    return
  }
  const dir=fileURLToPath(new URL('../dist',import.meta.url))
  if(!statSync(dir+'/index.html',{throwIfNoEntry:false}))throw Error('Run npm run build first.')
  const cached=new Map<string,Buffer>()
  const server=createServer((req,res)=>{
    const raw=(req.url??'').split('?')[0]
    const path=raw==='/'?'/index.html':raw
    const ext=path.split('.').at(-1)??''
    if((req.method!=='GET'&&req.method!=='HEAD')||!/^(?:\/[a-zA-Z0-9_@.-]+)+$/.test(path)||path.includes('..')||!Object.hasOwn(types,ext)){
      res.writeHead(404);res.end();return
    }
    const disk=dir+path
    const info=statSync(disk,{throwIfNoEntry:false})
    if(!info?.isFile()){res.writeHead(404);res.end();return}
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('Referrer-Policy','no-referrer')
    res.setHeader('Content-Type',types[ext])
    res.setHeader('Cross-Origin-Resource-Policy','same-origin')
    res.setHeader('Vary','Accept-Encoding')
    res.setHeader('Cache-Control',path.startsWith('/assets/')?'public, max-age=31536000, immutable':'no-cache')
    const etag='"'+info.size+'-'+Math.round(info.mtimeMs)+'"'
    res.setHeader('ETag',etag)
    if(req.headers['if-none-match']===etag){res.writeHead(304);res.end();return}
    const compress=['html','js','css','svg','bin','glb'].includes(ext)&&/\bbr\b/.test(req.headers['accept-encoding']??'')
    if(compress)res.setHeader('Content-Encoding','br')
    const key=path+etag+compress
    let data=cached.get(key)
    if(!data){
      const src=readFileSync(disk)
      data=compress?brotliCompressSync(src,{params:{[constants.BROTLI_PARAM_QUALITY]:4}}):src
      cached.set(key,data)
    }
    res.setHeader('Content-Length',data.length)
    res.end(req.method==='HEAD'?undefined:data)
  })
  await attachRooms(server,'dist')
  server.listen(port,host,()=>{
    console.log('DUSTLINE  /  http://127.0.0.1:'+port+'/')
    if(lan)for(const net of Object.values(networkInterfaces()).flat()){
      if(net?.family==='IPv4'&&!net.internal)console.log('Open on a device on this network  /  http://'+net.address+':'+port+'/')
    }
  })
}
await launch()
