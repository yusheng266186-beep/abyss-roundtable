export const singleHtml=()=>!!globalThis.__ARENA_SINGLE_HTML__ || globalThis.location?.protocol==='file:'

let links
export function registerAssets(assets) {
  const next=new Map()
  for (const [path,href] of Object.entries(assets)) {
    const url=new URL(href)
    if (url.protocol!=='https:' || url.username || url.password) throw Error('静态素材直链无效')
    next.set(path,url.href)
  }
  if (!next.has('assets/art/lake.webp')) throw Error('静态素材表缺少盐湖原画')
  links=next
}

// 录像缓存和法官播报始终使用逻辑路径。单文件缺少签名时不回退到本机文件。
export function assetUrl(path) {
  return singleHtml() && path.startsWith('assets/') ? links?.get(path) : path
}

export async function fetchAsset(path,signal,headers) {
  const url=assetUrl(path)
  if (!url) throw Error('静态素材表不完整')
  if (url!==path) return fetch(url,{signal,mode:'cors',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer'})
  return fetch(path,{signal,headers,mode:'same-origin',redirect:'error'})
}
