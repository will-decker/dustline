// A portable single-process release. Node is the only runtime requirement.
import {build} from 'esbuild'
import {mkdir,readFile,copyFile,cp,mkdtemp,rename,rm,stat,writeFile} from 'node:fs/promises'
import {resolve} from 'node:path'
import {execFileSync} from 'node:child_process'
import {strict as assert} from 'node:assert'

await mkdir('.cache',{recursive:true})
const dst=await mkdtemp('.cache/server-')
const dir=dst+'/DUSTLINE'
try{
  await mkdir(dir+'/server',{recursive:true})
  await cp('dist',dir+'/dist',{recursive:true,filter:f=>!f.includes('.DS_Store')})
  for(const file of ['index.html','maps/run.bin','maps/extension.bin','credits/ws.txt']){
    assert.ok((await stat(dir+'/dist/'+file)).size>0,file)
  }
  const out=await build({
    entryPoints:['server/start.ts'],outfile:dir+'/server/game.mjs',target:'node22',format:'esm',platform:'node',
    mainFields:['module','main'],minify:true,bundle:true,metafile:true,legalComments:'inline',
    define:{'process.env.DUSTLINE_PACKAGE':'"1"'},
    banner:{js:"import { createRequire as gameRequire } from 'node:module';const require=gameRequire(import.meta.url);"},
    external:['vite','bufferutil','utf-8-validate'],
  })
  const code=await readFile(dir+'/server/game.mjs','utf8')
  assert.ok(!code.includes('import("vite")'),'the development server is not part of a release')
  assert.ok(Object.keys(out.metafile.inputs).some(k=>k.includes('node_modules/ws/')))
  assert.ok(Object.keys(out.metafile.inputs).some(k=>k.includes('node_modules/@dimforge/')))
  await copyFile('server/PLAY.md',dir+'/PLAY.md')
  await writeFile(dir+'/package.json',JSON.stringify({name:'dustline',type:'module',private:true,
    scripts:{start:'node server/game.mjs',lan:'node server/game.mjs --lan --port 5190'},engines:{node:'>=22'}},null,2)+'\n')
  await writeFile(dir+'/Dockerfile',[
    'FROM node:22-alpine','WORKDIR /game','COPY --chown=node:node dist ./dist',
    'COPY --chown=node:node server ./server','ENV DUSTLINE_HOST=0.0.0.0','USER node',
    'EXPOSE 5189','CMD ["node","server/game.mjs"]',''
  ].join('\n'))
  execFileSync('zip',['-qXr','release.zip','DUSTLINE'],{cwd:dst})
  const file=resolve('DUSTLINE-server.zip')
  await rename(dst+'/release.zip',file)
  console.log('Server and game packed in DUSTLINE-server.zip,',((await stat(file)).size/1048576).toFixed(2),'MiB')
}finally{
  // Only the unique scratch folder created by this invocation.
  await rm(dst,{recursive:true,force:true})
}
