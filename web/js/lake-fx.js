// 只画岸边的微波与揭票光箭。烟、彗尾、余烬、星尘按幕龄写入同一份图集实例缓冲。
import {beat,ease,clamp,canPlayFx} from './cues.js'
import {flipTime} from './sfx.js'

const {sin,cos,PI,abs,atan2}=Math
const smoke=0,comet=1,ember=2,star=3
const pearl=[1,.97,.89],silver=[.79,.91,1],ice=[.54,.8,1],gold=[1,.73,.33]
const red=[.82,.09,.075],copper=[.86,.38,.23],jade=[.44,.9,.74],purple=[.59,.34,.74]
const cinnabar=[.66,.11,.13],opal=[.97,.85,.62],moonlight=[.91,.96,.98]
const voteInk=rgb=>({start:'rgba('+rgb+',0.10)',end:'rgba('+rgb+',0.78)'})
const dayVotes={ordinary:voteInk('38,86,108'),crown:voteInk('208,152,62'),change:voteInk('206,78,56')}
const nightVotes={ordinary:voteInk('218,240,250'),crown:voteInk('246,212,134'),change:voteInk('244,128,104')}
const halfWing=12*PI/180
export const linkActive=(l,ui,a)=>(l.cue===undefined || l.cue===ui.cue) &&
  (l.start===undefined || a>=l.start) && (l.until===undefined || a<l.until)
const seeds=Float32Array.from({length:512},(_,i)=>abs(sin(i*985.36+4.9)*5743.86)%1)
const rnd=i=>seeds[i]
const fade=(d,duration)=>1-ease(d/duration)
const empty=new Float32Array(0)
export const tearHeight=267

// 枪口距靴底 87.2% 身高，横向偏移取自猎人举枪原画。火焰和火星共用射线。
export function gunLine(f,v,xs) {
  const [from,to]=f.shot,h=v.heights[from-1],tx=xs[to-1],ty=v.y-v.heights[to-1]*.67
  const x=xs[from-1]+Math.sign(tx-xs[from-1])*h*.408,y=v.y-h*.872
  return {x,y,tx,ty,angle:atan2(ty-y,tx-x),distance:Math.hypot(tx-x,ty-y)}
}

export function paintLake(c,f,v,xs,ui) {
  const {age:a,w:W,h:H,y:Y,zoom,pan,shake}=v,{fx}=f
  const x=id=>xs[id-1],height=id=>v.heights[id-1],source=x(f.source),target=x(f.target)
  const sx=c.canvas.width/W,sy=c.canvas.height/H
  // 绝大多数帧只有水线附近有笔触。换幕时也要清掉上一帧的完整票迹。
  if (v.mistBounds) {
    c.resetTransform()
    c.clearRect(0,v.mistBounds.top,c.canvas.width,v.mistBounds.height)
    v.mistBounds=null
  }
  c.setTransform(sx*zoom,0,0,sy*zoom,sx*(W/2*(1-zoom)+pan+shake[0]),sy*(Y*(1-zoom)+shake[1]))
  function stroke() {
    const top=fx==='reveal' || v.finale===-1?0:Math.floor((Y-65)*sy)
    v.mistBounds={top,height:Math.ceil((Y+65)*sy)-top}
    c.stroke()
  }
  const tone=color=>'rgb('+color.map(n=>Math.round(n*255)).join(',')+')'
  function ripple(cx,d,color,r=163,strength=.55,rings=2) {
    if (d<=0 || d>=1.94) return
    c.strokeStyle=tone(color)
    for (let i=0;i<rings;i++) {
      const k=clamp((d-i*.24)/1.7)
      if (!k || k===1) continue
      const radius=r*Math.sqrt(k)
      c.globalAlpha=strength*(1-k)*ease(k*10)
      c.lineWidth=1.65-k
      c.beginPath()
      c.ellipse(cx,Y+2,radius,radius*.119,0,0,2*PI)
      stroke()
    }
    c.globalAlpha=1
  }
  // 私屏只显示自己的合法选项，不采样任何特效纹理。
  if (ui.hover) ripple(x(ui.hover),(v.time-ui.since)%2,pearl,104)
  if (ui.invalid) ripple(x(ui.invalid),v.time-ui.warningAt,red,116,.96)
  for (const id of ui.legal) {
    const chosen=id===ui.selected
    c.strokeStyle=chosen?'#ffcf7e':'#bfeeff'
    c.globalAlpha=chosen?1:.59+.14*sin(a*3.6)
    c.lineWidth=chosen?3:1.6
    c.beginPath()
    c.ellipse(x(id),Y,chosen?73:61,13,0,0,2*PI)
    stroke()
    c.globalAlpha=1
  }
  if (!canPlayFx(f)) return empty

  // 每帧从头覆盖，只有容量跨帧复用。每个实例占位置、旋转与格号、色温与浓度三组向量。
  let data=v.particleData ??= new Float32Array(12*256),n=0
  function emit(tile,px,py,w,color,alpha,angle=0,h=w) {
    if (alpha<.004 || px<-w || px>W+w || py<-w || py>H+w) return
    if (n===data.length) {
      const next=new Float32Array(n*2)
      next.set(data)
      v.particleData=data=next
    }
    data[n++]=px; data[n++]=py; data[n++]=w; data[n++]=h
    data[n++]=cos(angle); data[n++]=sin(angle); data[n++]=tile; data[n++]=1
    data[n++]=color[0]; data[n++]=color[1]; data[n++]=color[2]; data[n++]=clamp(alpha)
  }
  function mist(cx,cy,color,k,r=150,drift=46) {
    if (k<=0) return
    for (let i=0;i<5;i++) {
      const u=(a*.2+rnd(i))%1
      emit(smoke,cx+r*(rnd(i+9)-.5)+17*sin(i+u*4),cy-u*drift,r*(.76+u),color,
        sin(u*PI)*k*.38,i+u*.84)
    }
  }
  function dust(cx,cy,color,k,w,h,count=26,fall=false) {
    if (k<=0) return
    for (let i=0;i<count*.36;i++) {
      const u=(a*(.13+.19*rnd(i))+rnd(i+14))%1
      emit(star,cx+(rnd(i+7)-.5)*w+9*sin(6*u+i),cy-h*(fall?1-u:u),11+25*rnd(i+81),
        color,k*.58*sin(PI*u),u*2+i)
    }
  }
  function burst(cx,cy,d,color,r=340,tile=ember,count=29) {
    if (d<0 || d>2.3) return
    for (let i=0;i<count*.38;i++) {
      const t=d-rnd(i)*.14,k=t/(.67+1.4*rnd(i+51))
      if (k<=0 || k>=1) continue
      const b=i*2.4,travel=r*(.22+.84*rnd(i+19))*(1-Math.exp(-t*3.2))
      const px=cx+cos(b)*travel,py=cy+sin(b)*travel*.62+238*t*(t-.83)
      emit(tile,px,py,(tile===ember?91:43)*(.35+rnd(i+3))*(1-.53*k),color,.68*fade(k,1),b+t*3)
    }
  }
  // 沿切线布置烟丝，彗尾原画本身向右上倾斜。
  function trail(path,phase,color,width,power,{fog=false}={}) {
    const end=clamp(phase),start=clamp(phase-.76),span=end-start
    if (span<=0 || power<=0) return
    const k=power*fade(phase-1,.76)*ease(phase*6)
    let [px,py]=path(start)
    for (let i=1;i<=22;i++) {
      const u=i/22,s=start+span*u,[nx,ny]=path(s),angle=atan2(ny-py,nx-px)
      const heat=k*Math.sqrt(u),w=width*(.68+.45*rnd(i)),offset=sin(PI*s)*w
      const cx=(px+nx)/2,cy=(py+ny)/2+sin(s*11+a*5)*offset*.045
      if (fog) emit(smoke,cx,cy,w,color,.35*heat,i+a*.6)
      emit(comet,cx,cy,w*1.32,color,(fog?.32:.57)*heat,angle+.225,w*.39)
      if (i%6===0) emit(star,cx,cy+(rnd(i+10)-.5)*offset*.28,17+10*u,color,.54*heat,i)
      px=nx;py=ny
    }
    emit(star,px,py,width*.86,color,k)
  }
  for (const l of v.layers) {
    if (!l.alpha) continue
    ripple(x(l.id),l.age,l.light,144,.37*l.alpha)
    emit(smoke,x(l.id),Y,201,l.light,.32*l.alpha,0,44)
  }
  if (fx==='plot') {
    const pack=f.pack
    for (let i=0;i<pack.length;i++) {
      const from=x(pack[i]),to=x(pack[i+1]),k=ease(a/.61)
      mist(from,Y+26,red,k,263,77)
      if (!to) continue
      for (let j=0;j<34;j++) {
        const s=(j/34+a*.136)%1
        const y=Y+23+64*sin(s*PI)+14*sin(19*s+a*3)
        emit(smoke,from+(to-from)*s,y,167+54*sin(j),red,k*.33*sin(PI*s),j+a*.63)
      }
    }
  }
  if (fx==='knife' && target) {
    const d=a-beat.knife
    trail(s=>[source+(target-source)*s,Y+34-171*sin(PI*s)-96*s],a/.52,red,145,1,{fog:true})
    burst(target,Y-112,d,copper,511,ember,44)
    mist(target,Y-81,red,ease(d/.19)*fade(d-.65,1.45),337,181)
  }
  if (fx==='inspect') {
    const d=a-beat.inspect,k=ease(a/.46)*fade(d,.59)
    dust(target,Y,silver,k,249,391,31,true)
    mist(target,Y,silver,k*.4,212,312)
    if (d>0 && f.inspectResult==='查杀') {
      burst(target,Y-5,d,copper,384)
      mist(target,Y+229,red,ease(d/.28)*fade(d-.57,1.57),281,79)
    } else if (d>0 && f.inspectResult==='金水') {
      dust(target,Y,gold,ease(d/.42)*fade(d-1,1.75),355,435,48)
    }
  }
  if (fx==='save' || fx==='poison') {
    const save=fx==='save',d=a-beat[fx],k=ease(d/.43)*fade(d-1.36,1.53)
    trail(s=>[source+(target-source)*s,Y-(1-s)*(save?155:44)-(save?172:18)*sin(s*PI)+17*sin(s*PI*2)],
      a/(save?.64:.73),save?jade:purple,save?139:125,1,{fog:true})
    mist(target,Y+14,jade,k*(save?.62:.33),226,save?222:326)
    if (save) dust(target,Y,gold,k,289,435,39)
    ripple(target,d,save?jade:purple)
  }
  if (fx==='guard' || fx==='clash') {
    const clash=fx==='clash',d=a-beat.clash,k=ease(a/.6)*(clash?fade(d,.19):fade(a-1.72,1.74))
    mist(target,Y+27,ice,k,393,105)
    dust(target,Y,ice,k,438,279,24,true)
    if (clash && d>=0) {
      burst(target,Y-147,d,ice,679,star,49)
      burst(target,Y-128,d,gold,495)
      const wave=1-Math.exp(-d*4)
      for (let i=0;i<18;i++) {
        const b=i*2.4
        emit(smoke,target+cos(b)*wave*489,Y-98+sin(b)*wave*175,219+121*wave,
          [jade,gold,red][i%3],fade(d,1.78)*.56,b+d)
      }
    }
  }
  if (fx==='shot') {
    const {x:gx,y:gy,tx,ty,angle,distance}=gunLine(f,v,xs),d=a-beat.shot
    emit(star,tx,ty,104,copper,ease(a/.25)*fade(a-.3,.18),.15)
    for (let i=0;i<12;i++) {
      const u=(a-.34)/.16-i*.027
      if (u<=0 || u>1) continue
      emit(comet,gx+(tx-gx)*u,gy+(ty-gy)*u,Math.min(158,distance*.54),pearl,1-i/12,angle+.066,14)
    }
    burst(tx,ty,d,pearl,518,ember,48)
    mist(tx,ty,copper,ease(d/.11)*fade(d,1.21),218,153)
    mist(gx,gy,silver,ease((a-.42)/.2)*fade(a-.56,1.64),173,181)
  }
  if (fx==='badge' || fx==='transfer' || fx==='tear') {
    const badge=v.effects.find(l=>l.asset==='fx-emblem')
    if (badge) {
      mist(badge.x,badge.y+51,gold,.59*badge.progress*(1-badge.smokeOut),201,95)
      dust(badge.x,badge.y+118,gold,badge.progress*(1-badge.smokeOut),231,242)
    }
    if (fx==='tear') {
      burst(source,Y-tearHeight,a-.45,gold,527,star,39)
      burst(source,Y-tearHeight,a-.45,pearl,351)
      mist(source,Y-214,gold,ease((a-.45)/.18)*fade(a-.74,1.45),373,175)
    }
  }
  // 整组同频，星点相位与座号、返回顺序无关。
  for (const id of f.thinking?.seats || []) {
    const k=ease(a/.72)*(.71-.21*cos(a*1.13)),angle=a*.39
    const r=58+6*k,cx=x(id)
    c.strokeStyle='#e2f4ff'
    for (const offset of [0,PI]) {
      c.globalAlpha=k
      c.lineWidth=1.55
      c.beginPath()
      c.ellipse(cx,Y+3,r,10,0,angle+offset-2.55,angle+offset)
      stroke()
      emit(star,cx+r*cos(angle+offset),Y+3+10*sin(angle+offset),34,moonlight,k)
    }
    c.globalAlpha=1
    emit(smoke,cx,Y+4,191,silver,.41*k,0,48)
  }
  if (f.phase==='reveal' && fx==='reveal') {
    const b=f.ballots.at(-1),d=a-beat.reveal
    const palette=v.night>.5?nightVotes:dayVotes
    const receivers=new Map(),incoming=new Map()
    for (const {target} of b.votes) if (target) incoming.set(target,(incoming.get(target) || 0)+1)
    const landed=new Map()
    c.save()
    c.lineCap='round'
    c.lineJoin='round'
    for (const [i,{id,target,weight}] of b.votes.entries()) {
      const from=x(id),to=x(target)
      if (!target) {
        c.strokeStyle='#c9e4ef'
        c.lineWidth=1
        c.globalAlpha=.36
        c.beginPath()
        c.ellipse(from,Y+4,54,9,0,0,2*PI)
        stroke()
        c.globalAlpha=1
        continue
      }
      // 席号上缘外再留一段净空。同一目标的箭尖扇形排开，往返票分层。
      const count=incoming.get(target),rank=landed.get(target) || 0
      landed.set(target,rank+1)
      const fan=(rank-(count-1)/2)*Math.min(21,104/Math.max(1,count-1))
      const tx=to+fan,ty=Y-height(target)-73-(count>5?rank%2*13:0)
      const sy=Y-height(id)-68,sx=from+Math.sign(to-from)*19
      const cx=(sx+tx)/2
      const lift=19+Math.min(28,abs(tx-sx)*.022)+(i*7%13)+(tx<sx?10:0)
      const cy=(sy+ty)/2-2*lift
      const change=b.changes?.some(v=>id===v.id),crown=weight===1.5
      const color=change?red:crown?gold:silver
      // 警长改票时保留票重对应的线宽和箭长，用朱砂虚线标示改投。
      const ink=change?palette.change:crown?palette.crown:palette.ordinary
      const gradient=c.createLinearGradient(sx,sy,tx,ty)
      gradient.addColorStop(0,ink.start)
      gradient.addColorStop(1,ink.end)
      c.strokeStyle=gradient
      c.lineWidth=crown?1.9:change?1.5:1.2
      if (change) c.setLineDash([5,4])
      c.beginPath()
      c.moveTo(sx,sy)
      c.quadraticCurveTo(cx,cy,tx,ty)
      stroke()
      if (change) c.setLineDash([])
      // 燕尾沿终点切线对称展开，虚线只留在改票的弧上。
      const angle=atan2(ty-cy,tx-cx),head=crown?10.5:8.5
      c.strokeStyle=ink.end
      c.beginPath()
      c.moveTo(tx-head*cos(angle-halfWing),ty-head*sin(angle-halfWing))
      c.lineTo(tx,ty)
      c.lineTo(tx-head*cos(angle+halfWing),ty-head*sin(angle+halfWing))
      stroke()
      const t=(a/(2.6+abs(tx-sx)/600)+i*.31)%1
      const px=sx+(tx-sx)*t,py=sy*(1-t)**2+2*cy*t*(1-t)+ty*t*t
      emit(star,px,py,crown?15:12,color,.48,a)
      receivers.set(to,crown?gold:receivers.get(to) || color)
    }
    c.restore()
    for (const [to,color] of receivers) {
      ripple(to,d,color,243)
      mist(to,Y+26,color,ease(d/.16)*fade(d-.33,1.43),276,121)
      burst(to,Y,d,color,206,star,16)
    }
    for (const id of b.leaders) dust(x(id),Y,gold,ease(d/.32)*fade(d-.55,2.38),251,335,44)
  }
  if (fx==='run' || fx==='stay') for (const [i,id] of f.candidates.entries()) {
    const d=a-i*.094,out=fx==='stay' && !f.stage.includes(id)
    dust(x(id),Y,out?ice:gold,ease(d/.43)*fade(d-(out?.12:1.72),1.43),157,336,25,out)
    ripple(x(id),d,out?ice:gold)
  }
  if (fx==='duel' || f.phase==='pk') {
    const group=f.pair || f.ballots.at(-1).leaders
    const mid=(Math.min(...group.map(x))+Math.max(...group.map(x)))/2
    for (const id of group) {
      const u=x(id),color=u<=mid?red:ice,k=ease(a/.54)
      mist(u,Y+23,color,k*.79,226,155)
      trail(s=>[u+(mid-u)*s,Y-116*s-63*sin(PI*s)],(a*.77)%1.8,color,91,k*.7,{fog:true})
    }
  }
  if (f.speaker && f.phase!=='night') {
    const last=f.phase==='last',color=last?pearl:red,u=x(f.speaker)
    if (last) dust(u,Y,gold,.85,291,349,47)
    ripple(u,a%2.1,color,171+96*v.energy)
    emit(smoke,u,Y,262+141*v.energy,color,.29+.31*v.energy,0,53)
    for (const link of f.links || []) {
      if (!linkActive(link,ui,a)) continue
      const from=x(link.from),to=x(link.to),h=91+abs(to-from)*.13
      const hue=link.tone==='gold'?opal:cinnabar,d=a-(link.start ?? ui.cueStart)
      const k=ease(d/.4)*(.75+.2*sin(d*2.2))
      trail(s=>[from+(to-from)*s,Y-9-h*4*s*(1-s)],(d*.86)%1.94,hue,79,.69)
      ripple(to,(d*.81)%1.95,hue,113,.92,1)
      emit(smoke,to,Y+6,217,hue,k*.76,0,74)
    }
  }
  if (fx==='dawn' || fx==='exile') {
    const d=a-beat[fx],k=ease(a/.45)*fade(d-1.31,2.03)
    if (!f.gone.length) dust(W*.5,Y,moonlight,k,W,Y,38)
    for (const id of f.gone) mist(x(id),Y+12,fx==='dawn'?ice:gold,k,214,223)
  }
  // 出局灰烬与翻牌余光没有跨幕存活的发射器。
  for (const id of new Set([...v.departures,...(f.gone || [])])) {
    const d=a-(beat[fx] ?? .21)
    if (d<0 || d>3.3) continue
    ripple(x(id),d,silver,349)
    for (let i=0;i<17;i++) {
      const k=clamp((d-rnd(i)*.74)*.41)
      const u=x(id)+(rnd(i+36)-.6)*84-k*(61+483*rnd(i+82))
      const y=Y-(1-k)*(rnd(i+13)*163+k*609)+k*138+17*sin(k*8+i)
      emit(i%3?ember:smoke,u,y,58+41*rnd(i+52),i%3?silver:pearl,sin(k*PI)*.46,k*3+i)
    }
  }
  if (fx==='finale') {
    const blood=v.finale===-1,snow=v.finale===2,color=blood?cinnabar:snow?silver:moonlight
    for (let i=0;i<(blood?12:snow?26:18);i++) {
      const depth=rnd(i+33),z=(rnd(i)+a*(.016+.018*depth))%1
      const u=W*rnd(i+81)+23*sin(i+z*5),k=sin(PI*z)*v.closing
      if (blood) {
        // 炭屑只沿低空升起。深色笔触直接覆在雾上，避免图集滤色产生亮橙火花。
        c.strokeStyle='#160d16'
        c.globalAlpha=k*.62
        c.lineWidth=1+depth
        c.beginPath()
        c.ellipse(u,Y*(1-.77*z),1,1.8*depth,i+z,0,2*PI)
        stroke()
        c.globalAlpha=1
      } else {
        const y=snow?z*H:H*rnd(i+43)+11*sin(a*.31+i)
        emit(star,u,y,13+depth*16,moonlight,k*(snow?.58:.34+.13*sin(i+a*.69)),i+z)
      }
    }
    for (let i=0;i<7;i++) {
      const u=W*((i+.5)/7)+51*sin(a*.18+i)
      emit(smoke,u,Y-12+13*sin(i+a*.21),W*.39,color,v.closing*(blood?.31:.19),0,156)
    }
    f.finale.order.forEach((id,i)=>{
      const d=a-flipTime(i),k=ease((d+.16)/.46)*fade(d-.25,.94)
      emit(smoke,x(id),Y-52-d*45,blood?82:132,color,k*(blood?.71:.45),0,381)
      ripple(x(id),d,color,137,blood?.92:.68,1)
    })
  }
  return data.subarray(0,n)
}
