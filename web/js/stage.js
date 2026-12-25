import {hasLastWords} from './protocol.js'

// 舞台坐标以较短的适配轴为准，宽屏向两侧延展，窄屏向上下延展。
export function viewport(width,height,dpr=1) {
  const unit=Math.min(width/1920,height/1080)
  return {unit,w:width/unit,h:height/unit,y:height/unit*552/1080,
    pixels:[Math.min(Math.round(width*dpr),3840),Math.min(Math.round(height*dpr),2160)]}
}

export function layout(n,width=1920) {
  if (n===7) return [146,369,664,944,1201,1482,1764].map(x=>x*width/1920)
  const inset=n>9?128:145
  return Array.from({length:n},(_,i)=>(inset+i*(1920-inset*2)/(n-1))*width/1920)
}

export const baseHeight=(n,i)=>Math.min(168,2160/n-28)-[0,8,2,3,7,0,3,6,1,4,6,3][i]
export const raisedHeight=n=>Math.min(220,2120/n)
const coats=[1,2,3,5,4,6,7,8,2,1,4,5]
const nightPoses={plot:'wolf',knife:'wolf',inspect:'seer',save:'witch',clash:'witch',poison:'witch',guard:'guard'}

export const idlePose=id=>({asset:'coat-'+coats[id-1],mirror:0,active:false})

// 已公告离场的席位先等候应有的遗言，避免空衣在下一幕重新站起。
function awaitingLast(f,id) {
  if (hasLastWords(f.phase,f.day)) return f.gone?.includes(id)
  if (f.phase!=='last' && f.phase!=='turn') return false
  const batch=f.history.findLastIndex(h=>h.gone)
  if (!f.history[batch]?.gone.includes(id)) return false
  const death=f.history[batch]
  const phase=f.ballots.some(b=>b.kind==='vote')?'exile':'dawn'
  return death.day===f.day && !death.shot && hasLastWords(phase,death.day) &&
    !f.history.slice(batch+1).some(h=>h.speaker===id)
}

// 只消费 project 的快照。平票取已揭晓的并列席，绝不从暗票或身份表猜测。
export function poseFor(f,id,cue=0) {
  const rest=(f.alive.includes(id) || awaitingLast(f,id))?idlePose(id):{asset:'empty',mirror:0,active:false}
  const pose=(name,to)=>({asset:'pose-'+name,active:true,
    mirror:Number(to && to!==id?to<id:id>(f.config.n+1)/2)})
  if (f.phase==='night') {
    if (!f.observer?.role || f.human || f.seat || !f.reflectionSeat) return rest
    const name=nightPoses[f.fx]
    if (name && (id===f.reflectionSeat || (name==='wolf' && f.pack?.includes(id)))) return pose(name,f.target)
    return rest
  }
  if (f.phase==='shot' && f.shot?.[0]===id) return pose('hunter',f.shot[1])
  const target=f.links?.find(l=>l.from===id && (l.cue===undefined || l.cue===cue))?.to
  if (f.phase==='last' && f.speaker===id) return pose('last',target)
  if (f.phase==='focus' || f.phase==='pk') {
    const group=f.pair || f.ballots.at(-1)?.leaders
    if (group?.includes(id)) {
      const opponent=id===f.speaker?group.find(other=>other!==id):f.speaker
      return pose('duel',opponent)
    }
  }
  if (['speak','campaign','pk'].includes(f.phase) && id===f.speaker)
    return pose(id===3 || id===f.badge?'speak-scarlet':'speak-noir',target)
  return rest
}

export function cameraGoal(f,xs,width) {
  const focus=xs.filter((_,i)=>poseFor(f,i+1).active)
  if (!focus.length) return {zoom:1,pan:0}
  const center=focus.reduce((a,x)=>a+x,0)/focus.length
  const amount=xs.length>=10 ? .032 : focus.length>1 ? .041 : f.shot ? .056 : .048
  return {zoom:1+amount,pan:(width/2-center)*amount*.44}
}

export function spriteBounds({width,height,anchorX},x,h,mirror) {
  const w=h*width/height
  return {x:x-w*(mirror?1-anchorX:anchorX),w,h}
}
