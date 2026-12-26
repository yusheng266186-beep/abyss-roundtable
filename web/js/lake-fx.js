// 天象连续流动，动作粒子按事件年龄采样。与镜面共用同一水线与镜头。
import {beat,ease,clamp as sat} from './cues.js'
import {flipTime} from './sfx.js'

const TAU=Math.PI*2
const red='#ed3527', gold='#ffcf7e', ice='#abefff', jade='#6fffd2', violet='#b566ee', pearl='#fff6de'
const white='#fffdf1',ember='#ff712d',ink='#280812',cyan='#4ad6ff'
const {sin,cos,PI,abs,sqrt}=Math
const fade=(age,duration)=>1-ease(age/duration)
const rnd=i=>Math.abs(Math.sin(i*985.36+4.9)*5743.86)%1
const colors=new Map()

export function paintLake(c,f,v,xs,ui) {
  const {time:t,age:a}=v, x=id=>xs[id-1], p=x(f.target), actor=x(f.speaker), fx=f.fx
  const pulse=.68+.27*sin(a*3.6),source=x(f.source),sprite=v.layers.find(l=>l.id===f.reflectionSeat)
  const height=id=>v.heights[id-1]
  const dir=Math.sign(p-source) || 1
  const {w:W,h:H,y:Y,zoom,pan}=v
  const sx=c.canvas.width/W,sy=c.canvas.height/H
  c.resetTransform()
  c.clearRect(0,0,c.canvas.width,c.canvas.height)
  c.setTransform(sx*zoom,0,0,sy*zoom,sx*(W/2*(1-zoom)+pan+v.shake[0]),sy*(Y*(1-zoom)+v.shake[1]))
  c.lineJoin='round'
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
    if (strength<=0) return
    glow(cx,Y*.58,w*1.8,Y,col,strength*.27)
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
  function fill(col,alpha) {
    c.globalAlpha=sat(alpha)
    c.fillStyle=col
    c.fill()
  }
  function line(points,close=false) {
    c.beginPath()
    for (const point of points) c.lineTo(...point)
    if (close) c.closePath()
  }
  function trace(path,start=0,end=1,steps=48) {
    c.beginPath()
    for (let i=0;i<=steps;i++) c.lineTo(...path(start+(end-start)*i/steps))
  }
  function light(col,w,k) {
    stroke(col,w*6,k*.078)
    stroke(col,w*2.4,k*.28)
    stroke(col,w,k)
    stroke(white,w*.27,k*.87)
  }
  function flare(u,y,r,col,k) {
    if (k<=0) return
    glow(u,y,r,r*.56,col,.56*k)
    glow(u,y,r*2.4,3+r*.026,col,.9*k)
    glow(u,y,r*.28,r*.28,white,k)
    glow(u,y,r*.035,r*.73,white,.73*k)
  }
  // 从同一圆盘投影出天穹星历、岸边的符环和悬在水面上方的锁印。
  function seal(u,y,r,ratio,col,k,angle,points=12) {
    if (k<=0 || r<1) return
    c.save()
    c.translate(u,y)
    c.scale(1,ratio)
    c.rotate(angle)
    for (const q of [1,.965,.78]) ring(0,r*q,col,k*(q===1?1:.56),1,0,q===1?2:1.2)
    const xy=(j,d)=>[r*d*cos(j*TAU/points),r*d*sin(j*TAU/points)]
    c.beginPath()
    for (let i=0;i<points;i++) {
      c.moveTo(...xy(i-.5,.79))
      c.lineTo(...xy(i,1.07)); c.lineTo(...xy(i+.5,.79))
      c.moveTo(...xy(i,.72)); c.lineTo(...xy(i,1.18))
      for (let j=1;j<6;j++) {
        c.moveTo(...xy(i+j/6,j===3?.84:.91));c.lineTo(...xy(i+j/6,.96))
      }
    }
    stroke(col,1.5,k*.78)
    for (let i=0;i<points;i++) glow(...xy(i,1),10,15,col,k)
    c.restore()
  }
  function shock(u,y,d,col,r=W*.72,ratio=.29) {
    if (d<0 || d>2.2) return
    const k=fade(d,2.2),radius=r*(1-(1-sat(d/2.2))**3)
    for (const [scale,alpha] of [[1,.94],[.96,.46],[.79,.31]]) {
      ring(u,radius*scale,col,k*alpha,ratio,y,1+k*4)
      ring(u,radius*scale,col,k*alpha*.23,ratio,y,8+12*k)
    }
    glow(u,y,radius+90,144,col,k*.23)
    flare(u,y,314,col,fade(d,.74))
  }
  function sparks(u,y,d,col,count,r,gravity=340) {
    if (d<0 || d>2.4) return
    for (let i=0;i<count;i++) {
      const s=d-rnd(i)*.12
      if (s<=0) continue
      const k=s/(.54+1.74*rnd(i+51))
      if (k>=1) continue
      const angle=i*2.39996,travel=r*(.12+rnd(i+19))*(1-Math.exp(-s*2.14))
      const dx=cos(angle)*travel,dy=sin(angle)*travel*.68
      const px=u+dx,py=y+dy+gravity*s*(s-.74)
      const hue=i%5?col:white
      line([[px-dx*.058,py-(dy+gravity*s*s)*.056],[px,py]])
      stroke(hue,1+rnd(i+8)*2,1-k)
      if (!(i%4)) glow(px,py,10,7,hue,1-k)
    }
  }
  function shards(u,y,d,count,r,cols) {
    if (d<0 || d>2.7) return
    for (let i=0;i<count;i++) {
      const k=sat(d/(1.32+rnd(i+20)*1.38)),size=(7+rnd(i)*38)*(1-k*.7)
      const b=i*2.4,dist=r*(.23+.83*rnd(i+4))*sqrt(k)
      c.save()
      c.translate(u+dist*cos(b),y+dist*sin(b)*.68+946*k*k)
      c.rotate(b+k*(7+17*rnd(i+1)))
      const col=cols[i%cols.length]
      glow(0,0,size,size*1.7,col,.4*(1-k))
      c.scale(.25+.75*abs(sin(b+8*k)),1)
      line([[0,-size*1.32],[size*.58,size*.37],[-size*.6,size]],true)
      fill(col,.87*(1-k));stroke(white,1.6,1-k)
      line([[0,-size*1.32],[size*.58,size*.37],[size*.04,size*.49]],true)
      fill(white,.74*(1-k))
      c.restore()
    }
  }
  function feathers(u,y,d,col,w,h,count,k) {
    for (let i=0;i<count;i++) {
      const z=(d*(.2+.31*rnd(i))+rnd(i+43))%1
      const px=u+(rnd(i+7)-.5)*w+52*sin(z*6+i),py=y-h*z
      const r=6+rnd(i+81)*15,alpha=sin(PI*z)*k
      c.save()
      c.translate(px,py);c.rotate(1.8*sin(z*5+i))
      glow(0,0,16,r*2,col,alpha*.65)
      c.beginPath();c.moveTo(0,r)
      c.quadraticCurveTo(-r*.7,0,0,-r)
      c.quadraticCurveTo(r*.34,-r*.4,0,r)
      fill(col,alpha*.85)
      line([[0,r],[0,-r]]);stroke(white,1,alpha)
      c.restore()
    }
  }
  function bolt(u,y,to,ty,col,k,seed=0,bend=46) {
    const angle=Math.atan2(ty-y,to-u)
    const point=i=>{
      const n=sin(i*PI)*(rnd(seed+Math.floor(i*26)+Math.floor(a*17)*37)-.5)*bend*2
      return [u+(to-u)*i+sin(angle)*n,y+(ty-y)*i-cos(angle)*n]
    }
    trace(point,0,1,26)
    light(col,3.6,k)
    for (let i=1;i<=4;i++) {
      const [x0,y0]=point(i/6),[x1,y1]=point((i+1)/6)
      line([[x0,y0],[(x0+x1)/2+bend*sin(i+seed),y1],[x1+bend*cos(i+seed),y1+(ty-y)*.14]])
      stroke(col,1.3,k*.8)
    }
  }
  // 每根丝带与光首共用一条参数曲线。尾迹随头部向前收束，跳幕无粒子缓存。
  function ribbon(path,u,col,second,w,k,loops=4) {
    if (k<=0 || u<=0) return
    const end=sat(u),start=sat(u-1.32)
    if (start>=end) return
    for (let i=0;i<11;i++) {
      const track=s=>{
        const [px,py]=path(s)
        const r=w*(.34+.74*rnd(i))*sin(s*PI)
        return [px+r*.32*sin(i+s*9),py+r*sin(i*.86+a*6+s*loops*PI)]
      }
      trace(track,start,end,64)
      const hue=i%3?col:second
      if (i<3) light(hue,6-i,k*.71)
      else stroke(hue,1.25,k*.88)
      for (let j=0;j<9;j++) {
        const s=start+(end-start)*((a*.94+rnd(i*9+j))%1)
        const [px,py]=track(s)
        dot(px,py+w*(rnd(j)-.5)*.7,1+j%4,hue,k)
      }
    }
    flare(...path(end),122,col,k)
  }
  function comet(path,u,col,w,k,crown=false) {
    if (u<=0 || u>1.9) return
    const end=sat(u),tail=sat(u-.91)
    const [px,py]=path(end),[tx,ty]=path(end-.01)
    const alpha=k*fade(u-1,.75)
    trace(path,tail,end)
    stroke(ink,w*2.2,alpha*.23)
    light(col,w,alpha)
    for (let i=0;i<38;i++) {
      const [x0,y0]=path(end-(end-tail)*rnd(i))
      dot(x0+sin(i)*i*.45,y0+cos(i)*i*.48,1+i%4,col,alpha)
    }
    c.save()
    c.translate(px,py)
    c.rotate(Math.atan2(py-ty,px-tx))
    glow(0,0,104,36,col,alpha)
    const r=6+w*1.6
    line([[r*1.6,0],[-r*1.9,-r],[-r,0],[-r*1.9,r]],true)
    fill(col,alpha);stroke(white,1.6,alpha)
    if (crown) {
      c.translate(-r*2.8,0)
      line([[0,-r],[-r*1.1,-r*1.34],[-r*.43,-r*.52],[-r*1.55,0],[-r*.43,r*.52],[-r*1.1,r*1.34],[0,r]],true)
      fill(gold,alpha);stroke(white,2,alpha)
    }
    c.restore()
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
      const age=(seed+a*(.045+depth*.071))%1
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
    if (!l.alpha) continue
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
  function eyes(u,y,r,k) {
    for (const s of [-1,1]) {
      c.save()
      c.translate(u+s*r*.86,y)
      c.scale(s,1)
      glow(0,0,r*1.9,r,ink,k)
      glow(0,0,r*1.55,r*.59,red,k*.88)
      c.beginPath();c.moveTo(-r*.68,r*.3)
      c.quadraticCurveTo(0,-r*.22,r,-r*.58)
      c.quadraticCurveTo(r*.13,r*.5,-r*.68,r*.3)
      const iris=c.createRadialGradient(.03*r,0,r*.07,.03*r,0,r*.89)
      iris.addColorStop(0,'#ffdb8c');iris.addColorStop(.23,ember)
      iris.addColorStop(.61,'#a81009');iris.addColorStop(1,ink)
      fill(iris,k);stroke(red,2,k)
      c.save()
      c.clip()
      for (let i=0;i<32;i++) {
        const b=i*TAU/32
        line([[r*.12*cos(b),r*.12*sin(b)],[r*.54*cos(b),r*.54*sin(b)]])
        stroke(ink,1.6,k*rnd(i)*.48)
      }
      glow(.04*r,0,r*.55,r*.13,gold,k*.8)
      c.beginPath();c.ellipse(.05*r,-r*.038,.055*r,.18*r,.15,0,TAU)
      fill(ink,k)
      glow(.12*r,-r*.09,r*.068,r*.038,white,k)
      c.restore()
      glow(0,0,2.7*r,.044*r,red,k*.66)
      c.restore()
    }
  }
  if (fx==='plot') {
    const k=ease(a/.54)*(.74+.26*sin(a*4))
    for (const [i,id] of f.pack.entries()) {
      const u=x(id)
      seal(u,Y,128,.29,red,k,a*.9,8)
      glow(u,Y,240,219,red,k*.44)
      dust(u,red,39,187,290,a,k)
      if (v.layers.length) eyes(u,Y+184,36,k*.78)
      for (let j=0;j<i;j++) {
        const to=x(f.pack[j])
        const path=s=>[u+(to-u)*s,Y-28-(67+j*47)*sin(s*PI)+13*sin(s*19+a*6)]
        ribbon(path,1,red,ember,23,k*.63)
        for (const sign of [-1,1]) {
          const z=(a*.81+i*.36)%1
          flare(...path(sign===1?z:1-z),75,red,k)
        }
        bolt(u,Y-4,to,Y-4,red,k*(.36+.51*sin(15*a+i)**4),i+j,26)
      }
    }
  }
  function talon(u,y,angle,k,scale) {
    c.save()
    c.translate(u,y);c.scale(dir*scale,scale);c.rotate(angle)
    glow(-28,0,367,289,red,k*.77)
    const fog=c.createLinearGradient(-335,0,149,0)
    fog.addColorStop(0,'#48031300');fog.addColorStop(.53,'#4b000ad9');fog.addColorStop(1,'#ca170f')
    c.beginPath()
    c.moveTo(-390,85)
    c.bezierCurveTo(-198,24,-205,-56,-41,-124)
    c.bezierCurveTo(44,-148,114,-46,105,65)
    c.bezierCurveTo(41,188,-134,81,-390,85)
    fill(fog,k)
    // 掌骨、指节、钩爪各自成面，拇趾内收。墨尾与掌缘沿同一挥爪方向散开。
    for (let i=0;i<27;i++) {
      const dy=(rnd(i)-.5)*203
      c.beginPath();c.moveTo(5,dy)
      c.bezierCurveTo(-211,dy*1.5,-246,dy+sin(i+a*14)*115,-434-rnd(i)*198,dy*2)
      stroke(fog,2+rnd(i+1)*17,k*.63)
    }
    for (const [i,[dx,dy,rot,len]] of [[-29,-111,-.59,.81],[19,-76,-.32,1.06],[41,-26,-.07,1.15],[31,36,.21,1.03],[-17,86,.74,.77]].entries()) {
      c.save()
      c.translate(dx,dy);c.rotate(rot);c.scale(len,len)
      c.beginPath();c.moveTo(-138,-5)
      c.bezierCurveTo(-32,-25,-12,-53,28,-36)
      c.bezierCurveTo(74,-53,103,-22,110,7)
      c.lineTo(76,21);c.quadraticCurveTo(38,5,11,26);c.lineTo(-84,31)
      fill(fog,k);stroke(red,3,k*.84)
      c.beginPath();c.moveTo(-84,2);c.quadraticCurveTo(27,-23,46,-20);c.lineTo(84,-7)
      light(red,3,k*.86)
      const blade=c.createLinearGradient(83,0,189,28)
      blade.addColorStop(0,'#520009');blade.addColorStop(.42,red);blade.addColorStop(.82,'#ffad72');blade.addColorStop(1,white)
      c.beginPath();c.moveTo(82,13)
      c.bezierCurveTo(102,-51,187,-14,209,83)
      c.bezierCurveTo(155,19,142,28,109,35)
      c.quadraticCurveTo(85,26,82,13)
      fill(blade,k);stroke(ember,3,k)
      c.beginPath();c.moveTo(90,4);c.bezierCurveTo(136,-40,189,25,209,83)
      light('#ff9973',3.2,k)
      flare(206,79,31+i,red,k)
      c.restore()
    }
    c.restore()
  }
  if (fx==='knife') {
    const u=sprite?.cx ?? source,y=Y+(sprite?.cy ?? 10)
    const wind=ease(a/.38)*fade(a-.45,p ? .62 : 1.6)
    if (wind>0) {
      for (let i=0;i<45;i++) {
        const b=i*2.4+a*6,r=(1-(a*1.3+i/45)%1)*337
        glow(u+r*cos(b),y+sin(b)*r*.57,94,43,i%3?red:ink,wind*.31)
      }
      seal(u,y,185+70*sin(a*5),.62,red,wind*.6,-a*3,8)
    }
    if (p) {
      const d=a-beat.knife,k=sat((a-.35)/.33)
      seal(p,Y,173-82*ease(a/.56),.29,red,ease(a/.24)*fade(d,.45),a*2,8)
      glow(p,Y,189,126,red,wind*.61)
      if (k>0 && a<.83) {
        const path=s=>[u+(p-u)*s-dir*158*sin(PI*s),y+(Y-126-y)*s-313*sin(PI*s)]
        const swipe=ease(k*4)*fade(d,.15)
        for (let i=-2;i<=2;i++) {
          trace(s=>{
            const [px,py]=path(s)
            return [px+i*26*s,py+i*52*s]
          },sat(k-.76),k)
          light(red,6,swipe*.83)
        }
        talon(...path(k),-.76+1.27*k,swipe,.59+.68*sin(k*2.5))
      }
      if (d>=0 && d<2.65) {
        const k=fade(d-.31,1.61)
        shock(p,Y,d,red,W*.86)
        sparks(p,Y-105,d,red,211,W*.49)
        for (let j=0;j<4;j++) {
          const ax=p+(j-1.5)*75
          const slit=s=>[ax+dir*((.47-s)*H*.61+134*(sin(PI*s)-1)),s*H]
          const end=sat(.46+d*4)
          trace(slit,-.05,end)
          light(red,23,k*.81)
          const edge=(s,side)=>[slit(s)[0]+side*(5+13*rnd(Math.floor(s*138)+j))*sin(s*PI),s*H]
          c.beginPath()
          for (let i=0;i<=108;i++) c.lineTo(...edge(end*i/108,-1))
          for (let i=108;i>=0;i--) c.lineTo(...edge(end*i/108,1))
          fill(ink,k)
          trace(s=>edge(s,-1),.02,end)
          light('#ff5539',3,k)
          for (let i=0;i<27;i++) {
            const [px,py]=slit(rnd(i+j*17)*end)
            glow(px+sin(i)*d*61,py-d*84,33+47*d,65,red,k*.34)
          }
        }
      }
    }
  }

  if (fx==='inspect') {
    const d=a-beat.inspect,evil=f.inspectResult==='查杀'
    const u=sprite?.cx ?? source,y=Y+(sprite?.cy ?? 0)
    const read=ease(a/.68)*fade(d,evil?.31:1.8),col=d<0?ice:evil?red:gold
    const radius=ease(a/1.02)*Math.min(W*.47,951)
    if (read>0) {
      const center=W*.5+(p-W*.5)*.26
      glow(center,64,W*.68,Y*.98,cyan,.18*read)
      seal(center,58,radius,.42,gold,read*.89,a*.36,24)
      seal(center,58,radius*.78,.42,ice,read*.72,-a*.51,12)
      seal(p,Y-327,193*ease(a/.79),.76,gold,read,-a*1.38,8)
      trace(s=>[u+(p-u)*s,y+(Y-y)*s])
      light(ice,22,read*.69)
      beam(p,ice,read,154)
      for (let i=0;i<72;i++) {
        const z=(rnd(i)+a*.67)%1,b=z*10+4*a+i*.62
        const px=p+sin(b)*(77+z*132),py=Y-z*Y
        flare(px,py,7+i%5,i%3?ice:gold,read*sin(PI*z))
      }
    }
    if (d>=0) {
      const k=fade(d-.71,2.3)
      shock(p,Y,d,col)
      if (evil) {
        shards(p,Y*.4,d,53,W*.47,[red,ice,gold])
        for (let i=-2;i<=2;i++) bolt(W*(.49+i*.23),-4,p,Y,red,fade(d,1.22)*(i?.72:1),23*i,67)
        bolt(p-52,0,p,Y,white,fade(d,.67),41,47)
        sparks(p,Y,d,red,146,711)
        glow(p,Y+231,479,284,ink,k*.93)
        eyes(p,Y+219,161,k*ease(d/.26))
      } else {
        beam(p,gold,k*.92,232)
        seal(p,Y-320,124,.96,gold,k,-a*.29,6)
        flare(p,Y-320,109,gold,k)
        for (let j=0;j<3;j++) {
          const r=(239+j*126)*ease(d/.47)
          trace(s=>{
            const b=s*TAU+j+a*.33,rho=r*(.26+.74*abs(cos(s*PI*10)))
            return [p+rho*cos(b),Y+rho*.32*sin(b)]
          },0,1,184)
          light(gold,3,k*.84)
        }
        for (let i=0;i<171;i++) {
          const z=(rnd(i+22)+d*(.31+rnd(i+82)*.36))%1
          const px=W*rnd(i)+47*sin(i+z),py=z*H
          line([[px,py],[px+9,py-31]])
          stroke(gold,1.4,k*sin(z*PI)*.8)
          flare(px,py,5+i%13,gold,k*sin(z*PI))
        }
      }
    }
  }
  function frost(count,k,snow=false) {
    if (k<=0) return
    for (let i=0;i<count;i++) {
      const z=(rnd(i)+a*(.055+.095*rnd(i+35)))%1
      const px=(rnd(i+53)+a*(snow?.014:.36)+.019*sin(z*12+i))%1*W,py=H*z
      const alpha=k*sin(PI*z)
      if (!snow) {
        line([[px,py],[px-44,py+4]])
        stroke(ice,1+i%2,alpha*.54)
      }
      if (i%6) dot(px,py,1.5+i%4,white,alpha)
      else flare(px,py,9,white,alpha)
    }
  }
  function dome(u,grow,k) {
    if (!k || !grow) return
    const rad=246*grow
    glow(u,Y-152*grow,357,351,cyan,.31*k)
    seal(u,Y,rad*1.6,.27,ice,k,-a*.35,12)
    seal(u,Y,rad*1.12,.27,cyan,k,a*.49,6)
    for (const side of [1,-.46]) {
      c.save()
      c.translate(u,Y)
      c.scale(1,side)
      for (let l=0;l<2;l++) {
        const node=(i,r,y)=>{
          const b=i*PI/3+a*(l?-.51:.43)
          return [sin(b)*rad*r,rad*(cos(b)*r*.27-y)]
        }
        const strength=k*(side===1?1:.37)*(l?.48:.86)
        for (let i=0;i<6;i++) {
          const a0=node(i,1,0),a1=node(i+1,1,0),b0=node(i,.87,.95),b1=node(i+1,.87,.95)
          const top=node(i,0,1.51)
          const g=c.createLinearGradient(...b0,...a1)
          g.addColorStop(0,'#d6fdff');g.addColorStop(.42,'#4bcaff22');g.addColorStop(1,'#91f6ff')
          line([a0,b0,b1,a1],true)
          fill(g,strength*.22);stroke(ice,1.8,strength)
          line([b0,top,b1],true)
          fill(g,strength*.27);stroke(ice,2.2,strength)
          line([a0,b1]);stroke(cyan,1.2,strength*.51)
          flare(...b0,19,ice,strength)
        }
      }
      c.restore()
    }
    for (let i=0;i<18;i++) {
      const b=i*TAU/18+a*.76
      c.save()
      c.translate(u+rad*1.31*sin(b),Y-rad*(.65+.32*cos(b)+.24*sin(i+a*3)))
      c.rotate(b+sin(i+a))
      line([[0,-34],[9,1],[0,24],[-9,-2]],true)
      fill(cyan,k*.52);stroke(ice,1.6,k)
      line([[0,-34],[9,1],[0,24]],true);fill(white,k*.64)
      c.restore()
    }
  }
  if (['guard','save','clash'].includes(fx)) {
    const clash=fx==='clash',d=a-beat[fx]
    const k=clash?fade(d,.085):fade(d-1.34,1.56)
    const shake=clash?8*ease(a)*sin(a*78):0
    if (fx!=='save') {
      const from=x(f.guardian) ?? source
      frost(126,k*ease(a/.42))
      ribbon(s=>[from+(p-from)*s,Y-133*(1-s)-212*sin(PI*s)],a/.61,ice,cyan,32,k)
      dome(p+shake,ease((a-.19)/.52),k)
    }
    if (fx!=='guard') {
      const hand=source+dir*height(f.source)*.17
      const path=s=>[hand+(p-hand)*s+sin(TAU*s)*88,Y-172*(1-s)-278*sin(s*PI)+86*sin(TAU*s)]
      ribbon(path,a/beat.save,jade,gold,63,k)
      const rise=ease((a-.4)/.47),power=rise*k
      if (!clash) ring(p,244*fade(a,.98),red,fade(a,.93),.27,Y,3)
      if (power) {
        beam(p-shake,jade,power*.82,198)
        glow(p,Y,426,112,gold,power*.82)
        for (let i=0;i<5;i++) {
          const z=(a*.74+i/5)%1
          seal(p-shake,Y-337*z,132+47*cos(z*TAU),.23,i%2?gold:jade,power*sin(PI*z),a*1.63+i,8)
        }
        feathers(p,Y+76,a,jade,W,763,109,power)
        dust(p,gold,98,316,Y,a,power)
      }
      if (!clash) shock(p,Y,d,jade,W*.88)
    }
    if (clash) {
      if (a<beat.clash) for (let i=0;i<5;i++) {
        const b=a*8+i*1.26
        bolt(p+232*sin(b),Y-134-138*cos(b),p-120*sin(b),Y-152+106*cos(b),white,ease(a)*.93,i,36)
      }
      if (d>=0) {
        shock(p,Y-88,d,white,W*1.24,.71)
        shock(p,Y,d-.05,red,W*.97)
        shards(p,Y-156,d,86,W*.61,[ice,white,red,jade])
        sparks(p,Y-128,d,ember,135,W*.6)
        seal(p,Y,567*ease(d/.74),.31,red,fade(d,2.91),a*.35,8)
        for (let j=0;j<8;j++) bolt(p,Y,p+sin(j*PI/4)*724,Y+167+128*cos(j*PI/4),red,fade(d,1.71),j*6,22)
      }
    }
  }
  if (fx==='poison') {
    const d=a-beat.poison,k=fade(d-1.1,1.91)
    const path=s=>[source+(p-source)*s,Y-123+221*s+104*sin(s*TAU)]
    ribbon(path,a/beat.poison,violet,jade,48,k)
    if (d>=0) {
      shock(p,Y,d,violet)
      const rise=ease(d/.71)
      for (let i=0;i<81;i++) {
        const z=(rnd(i)+d*.52)%1,b=i+z*7
        const r=(69+274*(1-z))*rise
        glow(p+cos(b)*r,Y+sin(b)*r*.26-z*287*rise,114,87,i%4?violet:'#3ee37b',k*.32*sin(PI*z))
      }
      for (let j=0;j<5;j++) {
        const snake=j>=3
        const vine=s=>{
          const b=j*2.4+12*s+a*(snake?-3.7:2.1),r=87+125*(1-s)+38*sin(s*13)
          return [p+cos(b)*r,Y+99-(446+j*31)*s+sin(b)*r*.27]
        }
        trace(vine,0,rise,91)
        stroke(ink,17,k*.87)
        light(snake?jade:violet,snake?5:7,k*.89)
        if (snake) {
          const [u,y]=vine(rise)
          c.save();c.translate(u,y);c.rotate(.44*sin(a*6+j))
          line([[0,11],[-21,-5],[-14,-19],[5,-35],[21,-6]],true)
          fill('#163632',k);stroke(jade,2,k)
          for (const x0 of [-9,9]) glow(x0,-12,5,7,jade,k)
          c.restore()
        } else for (let i=0;i<24*rise;i++) {
          const s=i/24,[u,y]=vine(s),[u1,y1]=vine(s+.021)
          line([[u,y],[u+27*Math.sign(u-p),y-31],[u1,y1]],true)
          fill('#591665',k);stroke(violet,1.6,k*.87)
        }
      }
      for (let i=0;i<84;i++) {
        const z=(rnd(i)+d*(.33+rnd(i+9)*.63))%1
        const u=p+(rnd(i+23)-.5)*(461+z*634),y=Y+96-z*513,r=(4+i%13)*sqrt(z)
        const hue=i%2?jade:violet
        ring(u,r,hue,k*sin(PI*z),1,y)
        glow(u,y,r*2,r*2,hue,k*.31*sin(PI*z))
        if (z>.93) flare(u,y,r,hue,k*sin((1-z)*PI/.07))
      }
    }
  }
  if (fx==='waiting') for (const id of f.voters) {
    const u=x(id),k=pulse*ease(a/.51)
    seal(u,Y,74+8*pulse,.29,id%2?gold:ice,k,a*.91,6)
    glow(u,Y,139,31,gold,k)
    const path=s=>[u+(W/2-u)*s,Y+sin(PI*s)*92+147*s]
    trace(path);stroke(ice,1.4,k*.35)
    flare(...path((a*.54+id*.166)%1),13,gold,k)
    glow(W/2,Y+148,262,72,gold,k*.084)
  }
  if (fx==='reveal') {
    const b=f.ballots.at(-1),d=a-beat.reveal
    for (const {id,target,weight} of b.votes) {
      const change=b.changes?.some(v=>id===v.id),crown=weight===1.5
      const col=change?ember:crown?gold:'#9addff'
      const from=x(id),to=x(target)
      if (!target) {
        feathers(from,Y-height(id)*.73,a,'#dfecf3',147,-263,22,fade(a,1.87))
        continue
      }
      const h=Y*(.48+.17*rnd(id))
      const path=s=>[from+(to-from)*s+sin(PI*s)*(change?142*sin(TAU*s):44*cos(id)),
        Y-height(id)*.8*(1-s)-h*4*s*(1-s)]
      const u=(a-.09)/(beat.reveal-.09)
      if (change) comet(s=>{const [px,py]=path(s);return [px-27*sin(s*PI),py+41*sin(s*PI)]},u,red,4,1)
      comet(path,u,col,crown?12:4,1,crown)
      if (d>=0) {
        ripple(to,d,col,218+id*9)
        sparks(to,Y,d,col,23,325)
      }
    }
    for (const id of b.leaders) {
      const u=x(id)
      shock(u,Y,d,gold,W*.69)
      if (d>=0 && d<3.24) {
        const k=fade(d-.55,2.66)
        beam(u,gold,k*.81,186)
        seal(u,Y,338*ease(d/.46),.23,gold,k,a*.46)
        dust(u,gold,109,323,Y,a,k)
      }
    }
  }
  if (fx==='shot') {
    const [hunter,victim]=f.shot,from=x(hunter),to=x(victim),s=Math.sign(to-from)
    const gun=from+s*height(hunter)*.38,y=Y-height(hunter)*.877,hit=Y-height(victim)*.67
    const k=ease(a/.14)*fade(a-.43,.21),r=73+491*(1-ease(a/.32))
    const angle=Math.atan2(hit-y,to-gun)
    if (k>0) {
      glow(gun,y,88,88,gold,k)
      for (const sign of [-1,1]) {
        line([[to+14*sign,hit],[to+r*3*sign,hit]]);light(gold,2,k)
        line([[to,hit+14*sign],[to,hit+r*3*sign]]);light(gold,2,k)
      }
      ring(to,r,ink,k*.62,1,hit,4)
      ring(to,r,gold,k,1,hit,2)
      ring(to,r*.8,white,k,1,hit)
      for (let j=0;j<48;j++) {
        const b=j*TAU/48,dist=r*(j%6?.91:.69)
        line([[to+r*cos(b),hit+r*sin(b)],[to+dist*cos(b),hit+dist*sin(b)]])
        stroke(ember,j%6?1.6:4,k)
      }
      flare(to,hit,19,red,k)
    }
    const flight=a-beat.fire,d=a-beat.shot
    if (flight>=0 && flight<1.89) {
      const length=Math.hypot(to-gun,hit-y)*sat(flight/(beat.shot-beat.fire))+W*sat(d/.26)
      c.save();c.translate(gun,y);c.rotate(angle)
      const muzzle=fade(flight,.47)
      for (let i=0;i<36;i++) {
        const b=(rnd(i)-.5)*1.27,r=(87+rnd(i+7)*415)*muzzle
        line([[0,0],[r*cos(b),r*sin(b)],[67,11]],true)
        fill(i%3?gold:white,muzzle*.76)
      }
      flare(0,0,268,gold,muzzle)
      const trail=fade(d,1.25)
      line([[0,0],[length,0]])
      stroke(ink,16,trail*.42);light(ember,11,trail)
      stroke(white,4,trail)
      for (let i=78;i<length;i+=154) ring(i,9+29*flight,gold,trail,3.9,0,3)
      flare(length,0,172,gold,trail)
      c.restore()
    }
    if (d>=0) {
      shock(to,hit,d,gold,W*.77,.81)
      shock(to,Y,d,red)
      sparks(to,hit,d,ember,273,W*.62)
    }
  }
  if (fx==='run' || fx==='stay') {
    for (const [i,id] of (f.candidates || []).entries()) {
      const d=a-i*.094,u=x(id),out=fx==='stay' && !f.stage.includes(id)
      const k=out?fade(d,.91):ease(d/.49)*fade(d-1.71,1.67)
      beam(u,out?ice:gold,k*(fx==='run'?.52:.87),out?108*sat(1-d)+2:114)
      seal(u,Y,117,.29,gold,k,a*.8+i,8)
      if (out && d>=0) sparks(u,Y-132,d,ice,82,316)
      else dust(u,gold,63,139,Y,a,k)
    }
  }
  function badge(u,y,r,k) {
    c.save()
    c.translate(u,y);c.scale(.69+.31*abs(cos(a*4.7)),1)
    glow(0,0,r*1.95,r*1.95,gold,k)
    const pt=(i,radius)=>[sin(i*PI/6)*r*radius,-cos(i*PI/6)*r*radius]
    for (let i=0;i<12;i++) {
      const tip=pt(i,i%2?.91:1.18),base=pt(i,.43),next=pt(i+1,.45),back=pt(i-1,.45)
      line([tip,base,back],true);fill(i%2?'#d08427':gold,k);stroke(gold,2,k)
      line([tip,base,next],true);fill(i%2?white:'#875018',k);stroke(white,1.2,k)
    }
    c.beginPath();c.arc(0,0,r*.48,0,TAU);fill('#7f471d',k)
    ring(0,r*.48,gold,k,1,0,4)
    c.beginPath()
    for (let j=0;j<10;j++) c.lineTo(...pt(j*1.2,j%2?.18:.4))
    c.closePath();fill(gold,k);stroke(white,1.6,k)
    flare(0,0,r*.38,white,k)
    c.restore()
  }
  if (fx==='badge' || fx==='transfer' || fx==='tear') {
    const d=a-beat[fx],u=ease(a/beat[fx])
    if (p) {
      const top=Y-height(f.target)-113
      const path=s=>[source?source+(p-source)*s:p,source?top-197*sin(PI*s):top*s-107*(1-s)]
      const k=fade(d-.44,1.91)
      beam(p,gold,k*.82,344)
      if (source) ribbon(path,a/beat.transfer,gold,white,43,k)
      if (k>0) {
        badge(...path(u),114-46*u,k)
        feathers(W/2,H,a,gold,W,H,144,k)
      }
      shock(p,Y,d,gold,W)
    } else if (fx==='tear') {
      const y=Y-318
      if (d<0) badge(source+14*sin(a*111)*u,y,96+27*u,1)
      else {
        shards(source,y,d,47,W*.63,[gold,ember,white])
        sparks(source,y,d,gold,173,W*.61)
        shock(source,y,d,gold,W*.94,.72)
        shock(source,Y,d-.27,ember)
      }
    }
  }
  if (fx==='duel' || f.phase==='pk') {
    const group=f.pair || f.ballots.at(-1).leaders
    const left=Math.min(...group.map(x)),right=Math.max(...group.map(x)),mid=(left+right)/2
    const k=ease(a/.56)*(.46+.36*fade(a-2.1,2))
    for (const side of [-1,1]) glow(side<0?0:W,Y,W*.26,H,'#070f1b',k*.41)
    for (const id of group) {
      const u=x(id),hue=u<=mid?red:cyan
      glow(u,Y-96,161,286,hue,k*.48)
      glow(u,Y,245,56,hue,k)
      seal(u,Y,143,.31,hue,k,a*(u<=mid?.64:-.64),8)
      dust(u,hue,68,182,242,a,k)
      const z=(a*1.4+id*.21)%1
      const path=s=>[u+(mid-u)*s,Y-94*s-107*sin(s*PI)]
      comet(path,z,hue,3,k*.86)
      bolt(u,Y-64,mid,Y-94,hue,k*.6,id,23)
    }
    flare(mid,Y-94,108,pearl,k*(.64+.33*sin(a*17)))
    ring(mid,237*(a%1),white,k*(1-a%1),.87,Y-94,2)
    ripple(mid,a%2,ice,Math.max(609,right-left))
  }
  if (f.speaker && f.phase!=='night') {
    const e=v.energy,last=f.phase==='last',col=last?pearl:red
    if (last) {
      beam(actor,pearl,.65+.25*pulse,181)
      dust(actor,gold,112,311,Y,a,.91)
    }
    ripple(actor,a%2.4,col,171+123*e)
    glow(actor,Y,143+157*e,18+18*e,col,.74)
    for (let j=0;j<2;j++) {
      c.beginPath()
      for (let i=-178;i<=178;i+=3) {
        const gain=(1-abs(i)/178)**2
        c.lineTo(actor+i,Y+3+gain*e*(26+22*j)*sin(i*.18+a*18+j)*cos(i*.052-a*5))
      }
      stroke(j?col:pearl,1.84,.89)
    }
    for (const link of f.links || []) {
      if (link.cue!==undefined && link.cue!==ui.cue) continue
      if (a<link.start || a>link.until) continue
      const from=x(link.from),to=x(link.to),hue=link.tone==='gold'?gold:red
      const height=91+abs(to-from)*.13
      const path=s=>[from+(to-from)*s,Y-9-height*4*s*(1-s)]
      comet(path,((a-(link.start ?? ui.cueStart))*.86)%1.94,hue,4.1,1)
      glow(to,Y,114,49,hue,pulse)
    }
  }
  if (fx==='night') {
    const k=sin(PI*sat(a/3.48))
    glow(W/2,Y,W*.75,131,ice,k*.29)
    for (let i=0;i<3;i++) {
      const r=W*(.54-i*.032)*fade(a-.24,3.24)
      ring(W/2,r,ice,k*.53,.29,Y,1.6)
    }
  }
  if (fx==='dawn' || fx==='exile') {
    const dawn=fx==='dawn',safe=!f.gone.length,d=a-beat[fx]
    const k=ease(a/.45)*fade(d-1.31,2.03)
    if (dawn) {
      for (let i=0;i<16;i++) {
        const u=(rnd(i)+a*.046)%1
        glow(W*u,Y-74+sin(i+a)*62,479,151,safe?gold:ice,k*.21*sin(PI*u))
      }
    }
    if (safe) {
      flare(W*.54,Y-85,279,gold,k*.85)
      shock(W*.54,Y,d,gold,W*.69,.18)
      dust(W*.5,gold,163,W,Y,a,k)
    }
    for (const id of f.gone) {
      const u=x(id),col=dawn?ice:gold
      beam(u,col,k*.77,182)
      glow(u,Y+82,224,219,red,k*.49)
      if (d<0) continue
      shock(u,Y,d,col)
      shock(u,Y,d-.12,red,W*.53,.16)
      if (!dawn) seal(u,Y,312*ease(d/.42),.24,gold,k,a*.51,8)
    }
  }
  // 有遗言的席位保留站姿到发言结束，先剥离衣角的灰烬。枪下死者直接塌落。
  const departing=new Set([...v.departures,...(f.gone || [])])
  for (const id of departing) {
    const d=a-(beat[fx] ?? .21)
    if (d<0 || d>3.3) continue
    ripple(x(id),d,ice,415)
    for (let i=0;i<325;i++) {
      const k=sat((d-rnd(i)*.74)*.41)
      if (k<=0 || k>=1) continue
      const u=x(id)+(rnd(i+36)-.6)*84-k*(61+623*rnd(i+82))
      const y=Y-(1-k)*(rnd(i+13)*163+k*731)+k*154+17*sin(k*8+i)
      const hue=i%5?'#26343a':fx==='shot'?gold:pearl
      dot(u,y,1+6*rnd(i+52),hue,sin(k*PI))
    }
  }
  if (fx==='finale') {
    const col=blood?red:sunrise?gold:ice
    if (sunrise) {
      for (let i=0;i<12;i++) {
        const u=W*(i/10-.08)+sin(a*.27+i)*42
        const w=56+rnd(i)*131
        const grad=c.createLinearGradient(u,0,u-W*.32,H)
        grad.addColorStop(0,'#fffceb');grad.addColorStop(.64,'#ffcb7740');grad.addColorStop(1,'#ffefd400')
        line([[u,0],[u+w*.46,0],[u*1.33-W*.35+w,H],[u*1.33-W*.35-w,H]],true)
        fill(grad,sunrise*.26)
      }
      for (const id of f.alive) if (f.roles[id]!=='狼人') {
        seal(x(id),Y,121,.23,pearl,sunrise*.92,a*.38)
        glow(x(id),Y,164,57,gold,sunrise*.79)
      }
      feathers(W*.5,H,a,gold,W,H,118,sunrise*.74)
    } else if (blood) {
      for (let i=0;i<168;i++) {
        const z=(rnd(i)+a*(.078+.12*rnd(i+33)))%1
        const u=W*((rnd(i+81)+.26*z)%1)+24*sin(i+z*8),y=H*(1-z)
        const k=sin(PI*z)*blood
        glow(u,y,6,11,ember,k)
        line([[u,y],[u-4,y+8]]);stroke(gold,1.7,k)
      }
    } else {
      frost(417,v.closing,true)
      for (let i=0;i<18;i++) {
        const u=rnd(i)*W
        glow((u+a*47)%W,Y+62*sin(a*.35+i),529,205,white,v.closing*.16)
        // 冰裂纹按固定种子沿湖面蔓延，凝固后保留细枝。
        const root=Y+57+rnd(i+2)*(H-Y)*.67
        const k=ease((a-i*.055)/2.19)
        const branch=s=>[u+(s-.5)*581,root+86*sin(i+s*6)+randEdge(s)*29]
        function randEdge(s) {return rnd(Math.round(s*24)+i*31)-.5}
        if (k>0) {
          trace(branch,0,k,24);stroke(ice,1.72,v.closing*.78)
          for (let j=1;j<6*k;j++) {
            const [px,py]=branch(j/6)
            line([[px,py],[px+46,py+35],[px+37,py+67],[px+108,py+89]])
            stroke(white,1.14,v.closing*.56)
          }
        }
      }
    }
    f.finale.order.forEach((id,i)=>{
      const d=a-flipTime(i)
      if (d<0) return
      const u=x(id)
      if (d<1.81) {
        beam(u,col,fade(d,1.74),114)
        dust(u,col,55,149,217,d,.86,true)
      }
      glow(u,Y,86,24,col,.6)
    })
  }
  c.globalAlpha=1
}
