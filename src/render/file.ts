// Only the optional single-file edition sets this registry. Vite removes
// the lookup from the normal production build.
declare const DUSTLINE_FILES: Record<string,string>
export function gameFile(path:string){
  return import.meta.env.MODE==='offline'?DUSTLINE_FILES[path]:path
}
