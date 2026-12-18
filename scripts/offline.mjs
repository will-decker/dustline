// Make the optional file:// review copy from the exact same source and public
// assets as the website. It needs no local server, CDN, service worker or cache.
import {strict as assert} from 'node:assert'
import {readFile,readdir,writeFile} from 'node:fs/promises'
import {extname} from 'node:path'
import {build} from 'vite'
import {gzipSync,gunzipSync} from 'node:zlib'

const {output}=await build({
  configFile:false, mode:'offline', publicDir:false, logLevel:'error',
  build:{
    write:false, assetsInlineLimit:65536, modulePreload:false, cssCodeSplit:false,
    rolldownOptions:{output:{codeSplitting:false}},
  },
})
const entry=output.filter(file=>file.type==='chunk')
const styles=output.filter(file=>file.fileName.endsWith('.css'))
assert.equal(entry.length,1)
assert.equal(styles.length,1)
assert.equal(output.length,3,'Only HTML, JavaScript and inline-font CSS are expected')
const safe=code=>code.replace(/<\/script/gi,'<\\/script')
let html=String(output.find(file=>file.fileName==='index.html').source)
html=html.replace(/<!-- prefetch -->[\s\S]*?<!-- \/prefetch -->\s*/,'')
html=html.replace(/<script type="module"[^>]*><\/script>/,'')
html=html.replace(/<link rel="stylesheet"[^>]*>/,()=>'<style>'+styles[0].source+'</style>')
for(const name of ['badge','wordmark']){
  const src='/'+name+'.svg'
  const icon=await readFile('public'+src)
  html=html.replaceAll(src,'data:image/svg+xml;base64,'+icon.toString('base64'))
}
assert.ok(!/\b(?:src|href)="\//.test(html),'Unresolved external HTML asset')
assert.ok(!/url\(["']?\//.test(html),'Unresolved external stylesheet asset')
const credits={}
for(const name of await readdir('public/credits')){
  if(!name.startsWith('.'))credits[name]=await readFile('public/credits/'+name,'utf8')
}
const mime={'.bin':'application/octet-stream','.webp':'image/webp','.jpg':'image/jpeg','.glb':'model/gltf-binary'}
const blobs=[]
for(const dir of ['geo','maps']){
  for(const name of (await readdir('public/'+dir)).sort()){
    const type=mime[extname(name)]
    if(!type)continue
    const path='/'+dir+'/'+name
    const raw=await readFile('public'+path)
    // Adjacent elevation samples are close in height. Delta encode them
    // before gzip and verify a byte-identical round trip at build time.
    const grid=path.endsWith('.bin'),gzip=grid||path.endsWith('.glb')
    const data=Buffer.from(raw)
    if(grid){
      const words=new Int16Array(data.buffer,data.byteOffset,data.length/2)
      for(let i=words.length-1;i>0;i--)words[i]-=words[i-1]
    }
    const encoded=gzip?gzipSync(data,{level:9}):data
    if(gzip){
      const decoded=gunzipSync(encoded)
      if(grid){
        const words=new Int16Array(decoded.buffer,decoded.byteOffset,decoded.length/2)
        for(let i=1;i<words.length;i++)words[i]+=words[i-1]
      }
      assert.ok(decoded.equals(raw),path+' failed round-trip verification')
    }
    blobs.push([path,type,encoded.toString('base64'),gzip,grid])
  }
}
// Use short-lived object URLs so even the larger binary models can travel
// through the normal Three.js loader without huge embedded URL strings.
const script=[
  'const DUSTLINE_FILES = Object.create(null);',
  'try{',
  ' await Promise.all('+JSON.stringify(blobs)+'.map(async ([path,type,data,gzip,grid])=>{',
  '   const bytes=Uint8Array.fromBase64 ? Uint8Array.fromBase64(data) : Uint8Array.from(atob(data),c=>c.charCodeAt(0));',
  '   let blob=new Blob([bytes],{type});',
  '   if(gzip){',
  '     const stream=blob.stream().pipeThrough(new DecompressionStream("gzip"));',
  '     const decoded=await new Response(stream).arrayBuffer();',
  '     if(grid){const words=new Int16Array(decoded);for(let i=1;i<words.length;i++)words[i]+=words[i-1]}',
  '     blob=new Blob([decoded],{type});',
  '   }',
  '   DUSTLINE_FILES[path]=URL.createObjectURL(blob);',
  ' }));',
  '}catch(error){',
  ' document.getElementById("boot-label").textContent="Could not unpack the drive. Try a recent desktop browser.";throw error;',
  '}',
  entry[0].code
].join('\n')
const block='<script id="credits" type="application/json">'+safe(JSON.stringify(credits))+'</script>\n'+
  '<script type="module">'+safe(script)+'</script>'
html=html.replace('</body>',()=>block+'\n</body>')
await writeFile('DUSTLINE.html',html)
console.log('Packed',blobs.length,'local assets, code, fonts and credits in DUSTLINE.html,',
  (Buffer.byteLength(html)/1048576).toFixed(2),'MiB')
