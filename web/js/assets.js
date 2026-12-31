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

// 只取固定版本的常规字重分片清单。外部样式不进入页面，浏览器按实际用字取字形。
async function addFont(family,path) {
  const url='https://cdn.jsdelivr.net/npm/'+path
  const res=await fetch(url,{mode:'cors',credentials:'omit',referrerPolicy:'no-referrer',redirect:'error'})
  if (!res.ok) return
  for (const [,block] of (await res.text()).matchAll(/@font-face\s*\{([^{}]+)\}/gi)) {
    const file=block.match(/url\(\s*["']?(?:\.\/)?(files\/[\w.-]+\.woff2)["']?\s*\)/i)?.[1]
    const range=block.match(/unicode-range:\s*([^;]+)/i)?.[1].trim()
    if (!file || !range) continue
    const face=new FontFace(family,'url("'+new URL(file,url).href+'")',{display:'swap',unicodeRange:range})
    if (face.status!=='error') document.fonts.add(face)
  }
}

export function enhanceFonts(cloud) {
  if ((singleHtml() && !links) || (cloud && !cloud.gateway && !cloud.demo) || !globalThis.navigator?.onLine ||
      /^Mac/i.test(navigator.platform) || !document.fonts || typeof FontFace!=='function') return
  // 字体探测用 local，避免 fonts.check 在系统回退成功时误报。所有异步操作均在首屏之后执行。
  async function available(names) {
    const source=names.map(name=>'local("'+name+'")').join(',')
    return new FontFace('ArenaLocal',source).load().then(()=>true,()=>false)
  }
  async function enhance() {
    if (!navigator.onLine || await available(['Songti SC','Songti SC Regular','STSong'])) return
    const fonts=[
      ['Noto Serif SC',['Noto Serif SC Regular','Source Han Serif SC','Noto Serif CJK SC'],'@fontsource/noto-serif-sc@5.2.9/400.css'],
      ['LXGW WenKai',['LXGW WenKai Regular','Kaiti SC','STKaiti'],'lxgw-wenkai-webfont@1.7.0/lxgwwenkai-regular.css']
    ]
    await Promise.allSettled(fonts.map(async ([family,local,path])=>{
      if (!await available([family,...local]) && navigator.onLine) await addFont(family,path)
    }))
  }
  const run=()=>enhance().catch(()=>{})
  if (globalThis.requestIdleCallback) requestIdleCallback(run)
  else requestAnimationFrame(()=>setTimeout(run,0))
}
