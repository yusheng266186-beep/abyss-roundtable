// 天象连续流动，动作粒子按事件年龄采样。与镜面共用同一水线与镜头。
import {flipTime} from './sfx.js'

const TAU=Math.PI*2
const red='#ed3527', gold='#ffcf7e', ice='#abefff', jade='#6fffd2', violet='#b566ee', pearl='#fff6de'
const sat=t=>Math.min(1,Math.max(0,t))
const rnd=i=>Math.abs(Math.sin(i*985.36+4.9)*5743.86)%1
const colors=new Map()

export function paintLake(c,f,v,xs,ui) {
  const {time:t,age:a}=v, x=id=>xs[id-1], p=x(f.target), actor=x(f.speaker), fx=f.fx
  const pulse=.68+.27*Math.sin(t*3.6)
  const {w:W,h:H,y:Y,zoom,pan}=v
  const sx=c.canvas.width/W,sy=c.canvas.height/H
  c.resetTransform()
  c.clearRect(0,0,c.canvas.width,c.canvas.height)
  c.setTransform(sx*zoom,0,0,sy*zoom,sx*(W/2*(1-zoom)+pan),sy*Y*(1-zoom))
  function glow(cx,y,w,h,col,alpha) {
    if (alpha<=0) return
    if (!colors.has(col)) {
      const cv=document.createElement('canvas')
      cv.width=cv.height=128
      const g=cv.getContext('2d'), light=g.createRadialGradient(64,64,0,64,64,64)
      light.addColorStop(0,col); light.addColorStop(.4,col+'73'); light.addColorStop(1,col+'00')
      g.fillStyle=light
      g.fillRect(0,0,128,128)
      colors.set(col,cv)
    }
    c.globalAlpha=sat(alpha)
    c.drawImage(colors.get(col),cx-w,y-h,2*w,2*h)
  }
  function stroke(col,w,alpha) {
    c.globalAlpha=sat(alpha)
    c.lineWidth=w
    c.strokeStyle=col
    c.stroke()
  }
  function dot(cx,y,r,col,alpha) {
    c.globalAlpha=sat(alpha)
    c.fillStyle=col
    c.fillRect(cx-r/2,y-r/2,r,r)
  }
  function ring(cx,r,col,alpha,ratio=.18,y=Y,w=1.6) {
    if (alpha<=0 || r<1) return
    c.beginPath()
    c.ellipse(cx,y,r,r*ratio,0,0,TAU)
    stroke(col,w,alpha)
  }
  function ripple(cx,age,col,size=190) {
    for(let i=0;i<3;i++) {
      const k=sat((age-i*.2)*.59)
      ring(cx,size*Math.sqrt(k),col,1-k,.19,Y,2.3-1.4*k)
    }
  }
  function beam(cx,col,strength,w=92) {
    glow(cx,320,w*1.8,530,col,strength*.27)
    const grad=c.createLinearGradient(cx-w,0,cx+w,0)
    for(const [i,k] of [0,.3,.48,.5,.52,.7,1].entries()) grad.addColorStop(k,col+['00','28','66','de','66','28','00'][i])
    c.globalAlpha=sat(strength)
    c.fillStyle=grad
    c.fillRect(cx-w,0,w*2,Y)
    glow(cx,Y,w*2,28,col,strength)
    glow(cx,Y+84,w*.55,156,col,strength*.5)
  }
  function dust(cx,col,count,w,h,age,alpha,burst=false) {
    for(let i=0;i<count;i++) {
      const k=burst?sat((age-rnd(i)*.38)*.63):(age*(.21+rnd(i)*.48)+rnd(i+20))%1
      const dx=(rnd(i+70)-.5)*w,dy=h*(.28+rnd(i+8)*.72)
      const u=cx+dx*(burst?Math.sqrt(k):1)+Math.sin(i+4*k)*k*14
      const y=Y-(burst?(dy*4*k*(1-k)):dy*k)
      const opacity=alpha*Math.sin(Math.PI*k)
      dot(u,y,1+3*rnd(i+32),col,opacity)
      if (i%6===0) glow(u,y,9,9,col,opacity*.55)
    }
  }
  // 弧线的亮头和余辉按相同二次曲线取样。揭票使用统一的起止时刻。
  function arc(from,to,height,col,age,weight=1,offset=0,hold=false,shoulder=0) {
    const u=sat(age), tail=hold?0:sat(age-1.1)
    if (age<0 || tail>=1) return
    const pos=k=>[from+(to-from)*k,Y-4-height*4*k*(1-k)+offset-shoulder*(1-k)]
    c.beginPath()
    c.moveTo(...pos(tail))
    for(let j=1;j<=34;j++) c.lineTo(...pos(tail+(u-tail)*j/34))
    stroke(col,14*weight,.092)
    stroke(col,4.8*weight,.25)
    stroke(col,1.9*weight,.84)
    if (weight>1) stroke(pearl,1.2,.83)
    const head=pos(hold?age%1:u), alpha=hold?.8:sat(2-age)
    glow(...head,32,22,col,alpha)
    glow(...head,7,6,pearl,alpha)
    for(let i=0;i<17;i++) {
      const [px,py]=pos(sat((hold?age%1:u)-i*.01))
      dot(px,py+(rnd(i)-.5)*i,2.3,col,alpha*(1-i/17))
    }
  }

  // 每颗微尘有固定的深度、速度和相位，切幕不会重置风场。
  const sunrise=v.finale===1?v.closing:0, blood=v.finale===-1?v.closing:0
  const stars=v.night*(1-v.closing*Number(!!v.finale))
  const count=Math.ceil(W*H/12700)
  for (let i=0;i<count;i++) {
    const depth=rnd(i+91),seed=rnd(i),x0=rnd(i+34)
    if (stars>.005) {
      const x=x0*W,y=seed*Y*.78
      const flicker=stars*(.58+.34*Math.sin(t*(.5+depth)+i))
      dot(x,y,.8+depth*1.65,pearl,flicker)
      if (i%9===0) glow(x,y,5,5,ice,flicker*.55)
    }
    if (stars>.995) continue
    const u=(x0+t*(.002+depth*.006))%1
    const k=(seed+t*(.008+.014*depth))%1
    const attenuation=(1-stars)*Math.sin(k*Math.PI)*Math.sin(u*Math.PI)
    const x=W*u+5*Math.sin(t*.5+i),y=k*(Y+68)
    const size=.75+depth*2.4
    dot(x,y,size,sunrise?gold:pearl,attenuation*(.46+sunrise*.44)*(1-blood))
    if (sunrise && i%4===0) glow(x,y,8,8,'#ffdf9b',attenuation*sunrise*.55)
    if (blood) {
      const age=(seed+t*(.045+depth*.071))%1
      const heat=Math.sin(age*Math.PI)*blood
      const bx=x+16*Math.sin(i+age*7),by=Y-age*(90+depth*375)
      glow(bx,by,5,9,red,.52*heat)
      dot(bx,by,size,i%3?gold:red,heat)
    }
  }
  if (stars>.01) {
    const u=(t+10)%18
    if (u<1.25) {
      const x=W*(.36+.36*rnd(Math.floor((t+10)/18)))-u*260,y=26+u*118
      const tail=c.createLinearGradient(x,y,x+136,y-62)
      tail.addColorStop(0,ice);tail.addColorStop(1,'#abefff00')
      c.beginPath();c.moveTo(x,y);c.lineTo(x+136,y-62)
      const intensity=stars*Math.sin(u*Math.PI/1.25)
      stroke(tail,1.3,intensity)
      glow(x,y,6,6,pearl,intensity)
    }
    for (let i=0;i<6;i++) {
      const pos=(rnd(i)+t*.009)%1
      glow(W*pos,Y-26-14*Math.sin(i+t*.3),360,31,ice,stars*.095*Math.sin(pos*Math.PI))
    }
  }
  if (ui.hover) ripple(x(ui.hover),(t-ui.since)%2,pearl,104)
  if (ui.invalid) {
    const age=t-ui.warningAt
    const cx=x(ui.invalid)
    ripple(cx,age,red,116)
    glow(cx,Y,154,48,red,.52*(1-sat(age)))
    if (age>2.1) ui.invalid=0
  }
  // 行动者脚下的光随倒影一起显隐，目标特效仍只读取本幕公开或导演动作。
  for (const l of v.layers) {
    const cx=x(l.id), col=l.glow
    const light=l.alpha*(.36+.14*pulse)
    glow(cx,Y+6,97,14,col,light)
    glow(cx,Y+70,52,103,col,light*.42)
    if (l.age<2.1) ripple(cx,l.age,col,152)
  }
  for (const id of ui.legal) {
    const cx=x(id),chosen=id===ui.selected
    ring(cx,chosen?73:60+pulse*6,chosen?gold:ice,chosen?1:pulse,.24,Y,chosen?3:2)
    glow(cx,Y,104,26,chosen?gold:ice,chosen?.85:.49*pulse)
  }
  if (f.speaker && f.phase!=='night') {
    const strength=v.energy
    ripple(actor,a,red,225)
    glow(actor,Y,136+100*strength,15,red,.79)
    c.beginPath()
    for(let i=-130;i<=130;i+=3) {
      const gain=(1-Math.abs(i)/130)**2
      c.lineTo(actor+i,Y+2+gain*strength*24*Math.sin(i*.23+t*18)*Math.cos(i*.06-t*4))
    }
    stroke(pearl,1.4,.91)
    for(const link of f.links || []) {
      if (link.cue!==undefined && link.cue!==ui.cue) continue
      if (a<link.start || a>link.until) continue
      const from=x(link.from),to=x(link.to),col=link.tone==='gold'?gold:red
      arc(from,to,44+Math.abs(to-from)*.09,col,(a-(link.start || ui.cueStart))*.75,1,0,true)
      glow(to,Y,85,24,col,pulse)
    }
  }
  if (fx==='duel' || fx==='plot') {
    const chain=fx==='plot'?f.pack:f.pair
    for(const [i,id] of chain.entries()) {
      const cx=x(id)
      glow(cx,Y-88,74,165,red,pulse*.38)
      glow(cx,Y,115,18,red,.8)
      if (i) {
        const from=x(chain[i-1])
        arc(from,cx,fx==='duel'?39+3*Math.sin(26*t):12,red,a*.61,1.4,0,true)
        arc(cx,from,fx==='duel'?34:18,red,a*.56,1,0,true)
      }
    }
  }
  if (fx==='knife' && p) {
    const age=a-.55
    for(let i=-1;i<=1;i++) arc(x(f.source),p,78+i*28,red,a/.55,2.4,i*9)
    if (age>0) {
      ripple(p,age,red,390)
      dust(p,red,120,390,145,age,1,true)
      glow(p,Y,200,110,red,sat(1-age*.65))
      for(let j=0;j<3;j++) {
        const dx=p+j*32
        c.beginPath()
        c.moveTo(dx+30,Y-96)
        c.quadraticCurveTo(dx-90,Y,dx-76,Y+118)
        stroke(red,9,sat(1-age)*.47); stroke('#ff8672',2,sat(1-age))
      }
    }
  }
  if (fx==='inspect') {
    const evil=f.inspectResult==='查杀', col=a<1.12?ice:evil?red:gold
    beam(p,ice,sat(a*3)*(.56+.32*pulse))
    for(let i=1;i<=4;i++) {
      const r=34*i*sat(a*2)
      ring(p,r,col,.76,.27)
      for(let j=0;j<7;j++) {
        const k=t*(i%2?1:-1)+j*TAU/7
        glow(p+r*Math.cos(k),Y+.27*r*Math.sin(k),6,4,col,1)
      }
    }
    dust(p,col,72,148,360,t,.8)
    glow(p,Y+80,120,124,col,sat((a-1)*2)*.61)
    if (a>1.12 && evil) {
      for(const dir of [-1,1]) {
        c.save()
        c.translate(p+dir*40,Y+107)
        c.rotate(-dir*.38)
        glow(0,0,53,19,red,.97)
        glow(0,0,22,6,'#ffb678',1)
        dot(0,0,7,'#200108',.96)
        c.restore()
      }
    }
  }
  if (fx==='save' || fx==='guard' || fx==='clash') {
    const k=fx==='clash'?sat((a-1.05)*3):0
    if (fx!=='guard') {
      for(let i=0;i<5;i++) {
        const u=(a*.58+i/5)%1
        ring(p,88+12*Math.cos(u*TAU),i%2?jade:gold,Math.sin(Math.PI*u)*(1-k),.2,Y-u*185)
      }
      glow(p,Y-75,123,202,jade,(1-k)*.56)
      glow(p,Y,145,34,gold,(1-k)*pulse)
      dust(p,gold,118,197,281,t,1-k)
      ring(p,144*sat(1-a*.95),red,sat(1-a),.28,Y,3)
    }
    if (fx!=='save') {
      const h=sat(a*2.9)*(1+k*.34)
      for (const flip of [1,-.52]) {
        c.save()
        c.translate(p,Y)
        c.scale(h,flip*h)
        glow(0,-115,147,185,ice,.33*(1-k))
        for(const r of [95,104]) {
          c.beginPath()
          for(let i=0;i<7;i++) {
            const b=i*TAU/6
            c.lineTo(Math.sin(b)*r,-114+Math.cos(b)*r*1.18)
          }
          stroke(ice,r===95?1:3,(1-k)*(flip===1?.92:.45))
        }
        ring(0,112,ice,.72*(1-k),1.14,-114)
        for(let i=0;i<12;i++) {
          const b=i*TAU/12+t*.36
          glow(Math.sin(b)*112,-114+Math.cos(b)*127,10,10,ice,1-k)
        }
        c.restore()
      }
    }
    if (k>0) {
      glow(p,Y-65,298,235,red,1-k*.8)
      dust(p,red,235,511,280,a-1,1,true)
      ripple(p,a-1,red,330)
    }
  }
  if (fx==='poison') {
    for(let i=0;i<61;i++) {
      const u=(t*.26+rnd(i))%1
      glow(p+Math.sin(i*12+u*7)*(28+u*50),Y+70-u*232,49+u*37,37,
        i%4?violet:'#41947b',.25*Math.sin(Math.PI*u)*sat(a*2))
    }
    ripple(p,a%2.2,violet,218)
    dust(p,jade,52,162,204,t,.55)
  }
  if (fx==='waiting') for(const id of f.voters) {
    glow(x(id),Y-v.heights[id-1]*.8,25,16,gold,pulse*.42)
    glow(x(id),Y,61,16,gold,pulse)
    glow(x(id),Y,9,9,pearl,1)
    ring(x(id),42+pulse*11,pearl,pulse*.72)
  }
  if (fx==='reveal') {
    const b=f.ballots.at(-1)
    for(const {id,target,weight} of b.votes) {
      const change=b.changes?.some(v=>id===v.id)
      const col=change?red:weight>1?gold:'#a9eaff'
      const from=x(id),to=x(target)
      if (!target) {
        ring(from,14+a*21,'#c4cdd1',sat(1.8-a),1,Y-a*28)
        dust(from,'#ced1cf',18,68,92,a,.83,true)
        continue
      }
      const h=24+Math.abs(to-from)*.070+id*3
      for (const offset of weight>1?[-4,4]:[0]) arc(from,to,h,col,(a-.13)/.65,weight,offset,false,v.heights[id-1]*.8)
      if (a>.78) {
        ripple(to,a-.78,col,103+id*9)
        glow(to,Y,120,40,col,change?.55+.45*Math.sin(t*18):sat(1.7-a))
      }
    }
  }
  if (fx==='shot') {
    const [gun,to]=f.shot.map(x)
    const height=v.heights[f.shot[0]-1]
    const from=gun+Math.sign(to-gun)*height*.41
    const u=sat((a-.3)/.19),end=from+(to-from)*u
    if (a>=.3) {
      c.beginPath()
      const y=Y-height*.88,hit=y+(Y-v.heights[f.shot[1]-1]*.67-y)*u
      c.moveTo(from,y);c.lineTo(end,hit)
      stroke(red,19,sat(1.3-a)*.32); stroke(red,7,sat(1.3-a));stroke(pearl,2,sat(1.3-a))
      glow(end,hit,154,66,'#ffb66e',sat(1.2-a))
      dust(to,gold,200,498,258,a-.49,1,true)
      ripple(to,a-.49,red,590)
    }
  }
  if (fx==='badge' || fx==='transfer' || fx==='tear') {
    const from=x(f.source),k=sat(a*1.35)
    if (p) {
      if (from) arc(from,p,198,gold,a*1.35,1.8)
      else beam(p,gold,sat(1.55-a))
      const cx=from?from+(p-from)*k:p, cy=from?Y-792*k*(1-k):Y*k
      glow(cx,cy,92,81,gold,sat(1.6-a))
      if (k===1) dust(p,gold,109,198,275,a,.74)
    } else if (from) dust(from,gold,202,430,305,a,1,true)
  }
  if (fx==='finale') f.finale.order.forEach((id,i)=>{
    const age=a-flipTime(i)
    if (age<0) return
    const col=f.roles[id]==='狼人'?red:f.roles[id]==='平民'?pearl:gold
    beam(x(id),col,sat(1.3-age)*.96,72)
    dust(x(id),col,55,149,217,age,.86,true)
    glow(x(id),Y,86,24,col,.6)
  })
  for(const id of v.departures) {
    const d=a-(fx==='shot'?.49:.21)
    if (d<0 || d>2.9) continue
    ripple(x(id),d,ice,315)
    for(let i=0;i<314;i++) {
      const k=sat((d-rnd(i)*.63)*.58)
      if (k<=0 || k>=1) continue
      const u=x(id)+(rnd(i+36)-.6)*67-k*(36+201*rnd(i+82))
      const y=Y-(1-k)*(rnd(i+13)*158+k*242)+9*Math.sin(k*8+i)
      dot(u,y,1+4*rnd(i+52),i%6?'#25373b':'#af8567',Math.sin(k*Math.PI))
    }
  }
  c.globalAlpha=1
}
