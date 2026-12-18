// Only the optional single-file edition sets this registry. Vite removes
// the lookup from the normal production build.
declare const DUSTLINE_FILES: Record<string,string>
type PrefetchBag = Record<string, Promise<ArrayBuffer|null>>
declare global { interface Window { __dustlinePreload?: PrefetchBag } }
export function gameFile(path:string){
  return import.meta.env.MODE==='offline'?DUSTLINE_FILES[path]:path
}
export function prefetchedBuffer(path:string):Promise<ArrayBuffer|null>|undefined{
  if(import.meta.env.MODE==='offline')return undefined
  const bag=typeof window!=='undefined'?window.__dustlinePreload:undefined
  if(!bag||!(path in bag))return undefined
  const hit=bag[path]
  delete bag[path]
  return hit
}
