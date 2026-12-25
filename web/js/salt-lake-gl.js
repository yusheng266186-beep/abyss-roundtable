// 以母本的像素为世界坐标。先将岸上所有人物绘制到透明纹理，
// 再用同一张纹理采样实体和倒影。纹理坐标的原点在脚底。
const W=1920,H=1080,Y=552,BAND=288
const textures=['lake','wolf','empty','scarlet',...Array.from({length:5},(_,i)=>'coat-'+(i+1))]
const anchors=[.705,.73,.695,.70,.68]
const poses=[0,1,2,4,3,1,2,0,3,4,1,2]
const clamp=x=>Math.min(1,Math.max(0,x))
const ease=x=>clamp(x)**2*(3-2*clamp(x))

export function layout(n) {
  if (n===7) return [146,369,664,944,1201,1482,1764]
  const inset=n>9?94:145
  return Array.from({length:n},(_,i)=>inset+i*(W-inset*2)/(n-1))
}
export const baseHeight=(n,i)=>Math.min(168,2160/n-28)-[0,8,2,3,7,0,3,6,1,4,6,3][i]
export const raisedHeight=n=>Math.min(230,baseHeight(n,0)*1.38)

const vertex=`#version 300 es
uniform vec4 bounds;
uniform vec2 size;
out vec2 uv;
void main(){
  uv=vec2(gl_VertexID & 1,gl_VertexID >> 1);
  gl_Position=vec4((bounds.xy+uv*bounds.zw)*2./size-1.,0.,1.);
}`
const cast=`#version 300 es
precision highp float;
in vec2 uv;
out vec4 pixel;
uniform sampler2D figure,noiseMap;
uniform float time,seed,lifted,dead,alpha;
uniform int mode;
void main(){
  vec2 q=vec2(uv.x*1.16-.08,1.-uv.y);
  float t=time+seed*3.8;
  float fabric=smoothstep(.1,.94,q.y)*(1.-smoothstep(.0,.8,q.x));
  float breeze=sin(t*1.75+q.y*5.)+.33*sin(q.y*13.+t*2.3);
  q.x+=(.016+.031*lifted)*fabric*breeze+.003*sin(t*1.42)*(1.-q.y);
  q.y+=.014*fabric*sin(q.x*5.+t*1.7);
  float n=texture(noiseMap,q*.55+vec2(-t*.032,.0)).g;
  q.x+=dead*.16*(n-.13);
  vec4 f=texture(figure,q);
  f*=smoothstep(.0,.01,q.x)*(1.-smoothstep(.992,1.,q.x));
  float ink=smoothstep(.0,.24,lifted*1.47-1.+q.y+.24*(n-.5));
  if(mode==0){
    float v=dot(f.rgb,vec3(.3,.6,.1));
    vec3 red=vec3(max(0.,v*3.9-.046*f.a),v*.29,v*.34);
    f.rgb=mix(f.rgb,red,ink*smoothstep(.115,.18,q.y)*(1.-smoothstep(.90,.94,q.y)));
  }else if(mode==1){
    f.rgb*=vec3(.90,.98,1.);
    f.rgb=mix(vec3(dot(f.rgb,vec3(.15,.4,.45))),f.rgb,ink);
  }
  float fade=1.-smoothstep(.0,.22,dead*1.55-.45*(q.y+n));
  pixel=f*(alpha*fade);
}`

const surface=`#version 300 es
precision highp float;
in vec2 uv;
out vec4 pixel;
uniform sampler2D plate,shore,beast,noiseMap;
uniform float time,night,pk,wolf,origin,reveal,shot;
uniform vec2 gun;
float sat(float a){return clamp(a,0.,1.);}
float ring(vec2 d,float age,float speed) {
  float diff=length(d)-age*speed;
  return sin(diff*.155)*exp(-abs(diff)*.038)*sat(1.-age*.43);
}
void main(){
  vec2 p=vec2(uv.x,1.-uv.y)*vec2(1920.,1080.);
  float z=p.y-552., t=time;
  vec2 at=vec2(uv.x,1.-uv.y);
  vec3 lake;
  float valley=1.-smoothstep(.35,.96,abs(uv.x-.5)*2.);

  float wave=0., ripple=0.,hit=0.;
  if(z<0.){
    lake=textureLod(plate,at,0.).rgb*(1.008-pk*(.005+.019*(1.-valley)));
    if(night>.001){
      float sky=smoothstep(.747,.94,lake.r);
      float mist=texture(noiseMap,at*vec2(.56,.25)+vec2(t*.002,0.)).r;
      vec3 dusk=mix(vec3(.022,.05,.112),vec3(.165,.249,.35),at.y*1.86);
      vec3 ridge=vec3(.014,.042,.085)+lake*.065;
      float dust=texture(noiseMap,p/256.).b;
      vec3 stars=vec3(smoothstep(.986,1.,dust)*(.23+.16*sin(t+257.*mist)));
      dusk+=stars+.037*mist;
      lake=mix(lake,mix(ridge,dusk,sky),night);
    }
  }else{
    vec2 wind=vec2(p.x*.00057,z*.0031);
    vec3 n=texture(noiseMap,wind+vec2(-t*.036,t*.091)).rgb;
    vec3 m=texture(noiseMap,wind*vec2(.32,.29)+vec2(t*.008,-t*.031)).rgb;
    wave=(n.r-.5)*2.4+(m.g-.5)*1.55+(n.b-.5)*.35;
    wave*=sat(.08+z*.027)*(1.+night*.7);
    if(reveal<2.34) ripple=ring(vec2(p.x-origin,z*1.9),reveal,325.);
    if(shot>.22 && shot<2.55) hit=ring(vec2(p.x-gun.y,z*2.7),shot-.22,582.);
    lake=textureLod(plate,at+vec2(0.,(wave*1.6+hit*16.)/1080.),0.).rgb;
    lake*=mix(vec3(1.),vec3(.116,.175,.27),night);
    lake+=vec3(.58,.8,.91)*((n.g-.5)*.026+(m.r-.5)*.027+hit*.11);
    float glint=smoothstep(.79,.98,n.g)*smoothstep(.55,.96,m.r);
    lake+=vec3(.105,.125,.125)*glint*max(0.,1.-z*.007);
    lake+=vec3(.16,.008,.001)*(max(0.,ripple)+abs(hit));
  }
  if(abs(z)<286.){
    float dx=z>0.?wave*(2.35+z*.019)+ripple*5.+hit*14.:0.;
    vec2 q=vec2((p.x+dx)/1920.,(abs(z)+dx*.25)/288.);
    vec4 f=texture(shore,q);
    if(z>0.){
      f*=1.-smoothstep(82.,325.,z)*.5;
      f.rgb=f.rgb*vec3(.65,.75,.84)+vec3(.0,.060,.09)*f.a;
    }
    f.rgb*=mix(vec3(1.),vec3(.7,.78,.83),night);
    lake=lake*(1.-f.a)+f.rgb;
  }
  float side=origin>970.?-1.:1.;
  float center=clamp(origin,168.,1752.);
  float dxWolf=side*(p.x-center);
  if(z>0. && wolf>.001 && dxWolf<179. && dxWolf> -686.){
    vec2 q=vec2(.801+side*(p.x-center)/824.,(z-5.)/520.);
    vec2 smoke=texture(noiseMap,q*.049+vec2(t*.002,t*-.001)).rg-.5;
    float distanceToHead=length((q-vec2(.8,.56))*vec2(1.45,1.));
    float drift=smoothstep(.07,.64,distanceToHead);
    q+=smoke*(.001+.023*drift+.12*(1.-wolf));
    q.x+=wave*.00045+sin(q.y*31.+t*1.55)*(.0006+.008*drift);
    q.y+=ripple*.045+.002*sin(q.x*16.+t*1.4);
    vec4 w=textureLod(beast,q,1.);
    float mask=smoothstep(.0,.11,q.x)*(1.-smoothstep(.941,1.,q.x))*
      smoothstep(.045,.42,q.y)*(1.-smoothstep(.94,1.,q.y));
    float ink=mask*wolf*smoothstep(.0,.46,wolf*1.7-distanceToHead+.28*smoke.r);
    vec3 fire=w.rgb*vec3(.84,.89,.9);
    vec3 screen=1.-(1.-lake)*(1.-fire);
    ink*=.68+.32*smoothstep(.15,.74,q.x);
    lake=mix(lake,mix(screen,lake*(1.-w.a)+fire,.77),ink);
    lake+=vec3(.044,.002,.0)*mask*(1.-drift)*wolf;
  }
  float edge=abs(z)<20.?exp(-abs(z-1.)*.49):0.;
  lake+=edge*vec3(.19,.062,.018)*(.23+pk+.73*night);
  if(shot>=0. && shot<1.3){
    float x=mix(gun.x,gun.y,sat(shot*4.5));
    float d=abs(p.x-clamp(p.x,min(gun.x,x),max(gun.x,x)));
    float trace=exp(-abs(z+4.)*.21-d*.086)*exp(-max(0.,shot-.23)*5.);
    lake+=vec3(1.2,.045,.016)*(trace+exp(-length(vec2(x-p.x,z+3.))*.034)*sat(1.-shot));
  }
  pixel=vec4(lake,1.);
}`

function build(gl,fragment) {
  const program=gl.createProgram()
  for (const [type,src] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]]) {
    const sh=gl.createShader(type)
    gl.shaderSource(sh,src)
    gl.compileShader(sh)
    if (!gl.getShaderParameter(sh,gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(sh))
    gl.attachShader(program,sh)
    gl.deleteShader(sh)
  }
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program,gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program))
  const loc={}
  for (let i=0;i<gl.getProgramParameter(program,gl.ACTIVE_UNIFORMS);i++) {
    const key=gl.getActiveUniform(program,i).name
    loc[key]=gl.getUniformLocation(program,key)
  }
  return {program,...loc}
}

function makeNoise() {
  const map=new Uint8Array(256*256*4)
  for(let i=0;i<map.length;i+=4) {
    map[i]=Math.random()*256
    map[i+1]=Math.random()*256
    map[i+2]=Math.random()*256
    map[i+3]=255
  }
  return map
}

function renderer(gl,images) {
  const a=build(gl,cast), b=build(gl,surface)
  function texture(unit,src) {
    const tex=gl.createTexture(), type=gl.TEXTURE_2D
    gl.activeTexture(gl.TEXTURE0+unit)
    gl.bindTexture(type,tex)
    const repeat=unit===3
    for (const wrap of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T]) gl.texParameteri(type,wrap,repeat?gl.REPEAT:gl.CLAMP_TO_EDGE)
    gl.texParameteri(type,gl.TEXTURE_MIN_FILTER,gl.LINEAR)
    gl.texParameteri(type,gl.TEXTURE_MAG_FILTER,gl.LINEAR)
    if (src) {
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,true)
      gl.texImage2D(type,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,src)
      if (unit!==0) {
        gl.generateMipmap(type)
        gl.texParameteri(type,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_NEAREST)
      }
    } else if (repeat) gl.texImage2D(type,0,gl.RGBA,256,256,0,gl.RGBA,gl.UNSIGNED_BYTE,makeNoise())
    else gl.texImage2D(type,0,gl.RGBA,W,BAND,0,gl.RGBA,gl.UNSIGNED_BYTE,null)
    return tex
  }
  texture(0,images.lake)
  texture(2,images.wolf)
  texture(3)
  const fb=gl.createFramebuffer()
  gl.bindFramebuffer(gl.FRAMEBUFFER,fb)
  gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,texture(1),0)
  const sprites=Object.fromEntries(textures.slice(2).map(k=>[k,texture(4,images[k])]))
  gl.useProgram(a.program)
  gl.uniform1i(a.figure,4)
  gl.uniform1i(a.noiseMap,3)
  gl.uniform2f(a.size,W,BAND)
  gl.useProgram(b.program)
  for(const [i,name] of ['plate','shore','beast','noiseMap'].entries()) gl.uniform1i(b[name],i)
  gl.uniform2f(b.size,W,H)
  gl.uniform4f(b.bounds,0,0,W,H)
  gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA)
  gl.clearColor(0,0,0,0)
  return (v,actors)=>{
    gl.bindFramebuffer(gl.FRAMEBUFFER,fb)
    gl.viewport(0,0,W,BAND)
    gl.enable(gl.BLEND)
    gl.clear(gl.COLOR_BUFFER_BIT)
    gl.useProgram(a.program)
    gl.uniform1f(a.time,v.time)
    for (const c of actors) {
      gl.bindTexture(gl.TEXTURE_2D,sprites[c.asset])
      gl.uniform4f(a.bounds,c.x-.08*c.w,c.y,c.w*1.16,c.h)
      gl.uniform1f(a.seed,c.id)
      gl.uniform1f(a.lifted,c.lifted)
      gl.uniform1f(a.dead,c.dead)
      gl.uniform1f(a.alpha,c.alpha)
      gl.uniform1i(a.mode,c.asset==='empty'?2:c.asset==='scarlet'?1:0)
      gl.drawArrays(gl.TRIANGLE_STRIP,0,4)
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER,null)
    gl.disable(gl.BLEND)
    gl.viewport(0,0,gl.drawingBufferWidth,gl.drawingBufferHeight)
    gl.useProgram(b.program)
    for (const key of ['time','night','pk','wolf','origin','reveal','shot']) gl.uniform1f(b[key],v[key])
    gl.uniform2f(b.gun,...v.gun)
    gl.drawArrays(gl.TRIANGLE_STRIP,0,4)
  }
}

// 无 WebGL2 的白板保留相同资源、视角与可操作状态。
function flatRenderer(ctx,images) {
  const buffer=document.createElement('canvas')
  buffer.width=W; buffer.height=BAND
  const line=buffer.getContext('2d')
  return (v,actors)=>{
    line.clearRect(0,0,W,BAND)
    for(const c of actors) {
      line.globalAlpha=c.alpha*(1-c.dead)
      line.drawImage(images[c.asset],c.x,BAND-c.h-c.y,c.w,c.h)
    }
    ctx.drawImage(images.lake,0,0,W,H)
    ctx.drawImage(buffer,0,Y-BAND)
    ctx.save()
    ctx.translate(0,Y)
    ctx.scale(1,-1)
    ctx.globalAlpha=.82
    ctx.drawImage(buffer,0,-BAND)
    ctx.restore()
    ctx.fillStyle='rgba(1,12,34,'+v.night*.84+')'
    ctx.fillRect(0,0,W,H)
    if (v.wolf) {
      ctx.save()
      ctx.translate(v.origin,Y)
      ctx.scale(v.origin>970?-1:1,1)
      ctx.globalAlpha=v.wolf*.91
      ctx.drawImage(images.wolf,-655,0,824,520)
      ctx.restore()
    }
  }
}

export async function mountLake(canvas,mist) {
  const imgs={}
  await Promise.all(textures.map(async k=>{
    const img=new Image()
    img.src='assets/art/'+k+'.webp'
    await img.decode()
    imgs[k]=img
  }))
  const gl=canvas.getContext('webgl2',{alpha:false,antialias:false,depth:false,powerPreference:'high-performance'})
  const draw=gl?renderer(gl,imgs):flatRenderer(canvas.getContext('2d'),imgs)
  const fog=mist.getContext('2d')
  const v={time:0,night:0,pk:0,wolf:0,origin:664,reveal:9,shot:9,gun:[0,0]}
  let seats=[],last=performance.now(),goalNight=0,goalPK=0,goalWolf=0,particles=[],prev
  function update(f) {
    const n=f.config.n, xs=layout(n), instant=!prev
    const shot=f.shot && (prev?.seq!==f.seq || prev?.game!==f.game)
    if (shot) {v.shot=0; v.gun=f.shot.map(id=>xs[id-1])}
    goalNight=Number(f.phase==='night')
    goalPK=Number(f.phase==='pk')
    goalWolf=Number(Boolean(f.wolf && f.speaker))
    if (goalWolf && (!prev?.wolf || f.speaker!==prev.speaker)) {
      v.origin=xs[f.speaker-1]
      v.reveal=instant?9:0
      v.wolf=instant?1:0
    }
    const closed=goalNight && !f.speaker
    if (!f.wolf && !f.quote) {v.wolf=0; v.reveal=9}
    if (instant) { v.night=goalNight; v.pk=goalPK }
    seats=xs.map((x,i)=>{
      const id=i+1
      const old=prev?.config.n===n && seats[i]
      const up=Number(f.pair?.includes(id) || f.speaker===id)
      const dead=Number(!f.alive.includes(id))
      const kill=shot && f.shot[1]===id
      const down=kill?0:(old?old.down:dead)
      return {x,id,i,n,up,dead,down,delay:kill?.22:0,lift:closed?0:old?old.lift:instant?up:0}
    })
    prev=f
    if (instant) requestAnimationFrame(tick)
  }
  function tick(now) {
    const dt=Math.min((now-last)/1000,.075)
    last=now
    v.time+=dt
    v.shot+=dt
    v.reveal+=dt
    v.night+=(goalNight-v.night)*(1-Math.exp(-dt*1.8))
    v.pk+=(goalPK-v.pk)*(1-Math.exp(-dt*3))
    v.wolf+=(goalWolf-v.wolf)*(1-Math.exp(-dt*3.4))
    const actors=[]
    for (const c of seats) {
      const {i,id,n,x}=c
      c.lift+=(c.up-c.lift)*(1-Math.exp(-dt*5.1))
      c.delay-=dt
      if (c.delay<=0) c.down=clamp(c.down+(c.dead?1:-1)*dt*1.05)
      const down=ease(c.down), lift=ease(c.lift), pose=poses[i]
      const h=(baseHeight(n,i)*(1-lift)+raisedHeight(n)*lift)*(1-.76*down**2)
      const hero=(i===2 && n<=9)||!gl
      const red=hero?ease(lift*1.65-.18):0
      function sprite(asset,anchor,width,height,alpha,dead=0) {
        if (alpha>.001) actors.push({asset,x:x-anchor*width,y:0,w:width,h:height,alpha,dead,id,lifted:lift})
      }
      if (down<1) {
        sprite('coat-'+(pose+1),anchors[pose],h*.59,h,1-red,down)
        sprite('scarlet',.763,Math.min(h*1.36,n>7?242:326),h,red,down)
      }
      const width=Math.min(190,1550/n)
      sprite('empty',.56,width,width*.185,ease((down-.34)*1.56))
      if (c.dead && down>0 && down<1) {
        for (let j=0;j<dt*230;j++) particles.push({x:x+Math.random()*60-32,y:Y-Math.random()*h,
          speed:Math.random()*68+8,life:1,r:.7+Math.random()*2.4})
      }
    }
    draw(v,actors)
    if (particles.length) {
      fog.clearRect(0,0,W,H)
      for(const p of particles) {
        p.x-=p.speed*dt
        p.y-=dt*39
        p.life-=dt*1.17
        fog.fillStyle='rgba(21,37,44,'+Math.max(0,p.life*.31)+')'
        fog.beginPath()
        fog.arc(p.x,p.y,p.r,0,Math.PI*2)
        fog.fill()
      }
      particles=particles.filter(p=>p.life>0)
    }
    requestAnimationFrame(tick)
  }
  return update
}
