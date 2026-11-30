import {config} from '../config'

export function isAssetPath(value){return typeof value==='string'&&/^\/assets\/[A-Za-z0-9_-]+(?:\.[A-Za-z0-9]+)?\/file$/.test(value.trim())}
function origin(){
  // #ifdef H5
  return typeof location!=='undefined'?location.origin:''
  // #endif
  // #ifndef H5
  return ''
  // #endif
}
export function apiUrl(value){
  const path=String(value||'').trim()
  if(!path||/^https?:\/\//i.test(path))return path
  const base=String(config.baseURL||'').replace(/\/+$/,'')
  if(!base)return path
  const suffix=path.startsWith('/')?path:`/${path}`
  return base.startsWith('/')&&origin()?`${origin()}${base}${suffix}`:`${base}${suffix}`
}
export function assetUrl(value){
  const path=String(value||'').trim()
  if(!isAssetPath(path))return path
  // Auth for asset files goes on the request as Authorization: Bearer.
  // Query-string tokens are ignored by the upcoming API and will 401 after restart.
  return apiUrl(path)
}
