import {paintLake} from './lake-fx.js'
// 以母本的像素为世界坐标。先将岸上所有人物绘制到透明纹理，
// 再用同一张纹理采样实体和倒影。纹理坐标的原点在脚底。
const W=1920,H=1080,Y=552,BAND=288
// 倒影主体在各自原画中的横向重心，微光采用同一色谱。
const spirits={
  狼人:['wolf',.801,[1,.04,.02]],预言家:['seer',.69,[.44,.85,1]],
  女巫:['witch',.70,[.38,.83,.72]],猎人:['hunter',.78,[1,.56,.18]],
  守卫:['guard',.69,[.38,.72,1]],平民:['villager',.75,[1,.88,.65]]
}
const textures=['lake','empty','scarlet',...Array.from({length:8},(_,i)=>'coat-'+(i+1)),
  ...Object.values(spirits).map(([asset])=>asset)]
const anchors=[.705,.73,.695,.70,.68,.67,.707,.676]
const poses=[0,1,2,4,3,5,6,7,1,0,3,4]

function reflections(f,xs) {
  if (!f.reflectionRole) return []
  const [asset,anchor,color]=spirits[f.reflectionRole]
  const dose=f.fx==='save' || f.fx==='clash'?1:f.fx==='poison'?-1:0
  const hue=dose>0?[.47,1,.73]:dose<0?[.74,.33,.98]:color
  const glow='#'+hue.map(c=>Math.round(c*255).toString(16).padStart(2,'0')).join('')
  const pack=f.fx==='plot' || f.fx==='knife'
  const actors=pack && f.pack?.length?f.pack:[f.reflectionSeat]
  return actors.map(id=>{
    const origin=xs[id-1], secondary=id!==f.reflectionSeat
    const w=secondary?405:asset==='wolf'?824:765
    const h=secondary?264:asset==='wolf'?520:510
    // 两端向画内留出主体空间，中部烟尾朝远离字幕的一侧消散。
    const mirror=Number(origin<420 || (origin>970 && origin<1500))
    const margin=w*(1-anchor)
    const center=Math.min(W-margin,Math.max(margin,origin))
    return {id,asset,anchor,hue,glow,dose,mirror,w,h,x:center-w*(mirror?1-anchor:anchor),
      y:secondary?34:8,age:0,alpha:0,goal:secondary?.74:1}
  })
}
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
uniform float time,seed,lifted,dead,alpha,hover,mirror;
uniform int mode;
void main(){
  vec2 q=vec2(uv.x*1.16-.08,1.-uv.y);
  if(mirror>0.) q.x=1.-q.x;
  float t=time+seed*3.8;
  float fabric=smoothstep(.1,.94,q.y)*(1.-smoothstep(.0,.8,q.x));
  float breeze=sin(t*1.75+q.y*5.)+.33*sin(q.y*13.+t*2.3);
  q.x+=(.031+.045*lifted)*fabric*breeze+.008*sin(t*1.42)*(1.-q.y);
  q.y+=.026*fabric*sin(q.x*5.+t*1.7);
  float n=texture(noiseMap,q*.55+vec2(-t*.032,.0)).g;
  q.x+=dead*.16*(n-.13);
  vec4 f=texture(figure,q);
  f*=smoothstep(.0,.01,q.x)*(1.-smoothstep(.992,1.,q.x));
  float ink=smoothstep(.0,.24,lifted*1.47-1.+q.y+.24*(n-.5));
  if(mode==0){
    float v=dot(f.rgb,vec3(.3,.6,.1));
    vec3 red=vec3(max(0.,v*3.9-.046*f.a),v*.29,v*.34);
    f.rgb=mix(f.rgb,red*1.27,ink*smoothstep(.115,.18,q.y)*(1.-smoothstep(.90,.94,q.y)));
  }else if(mode==1){
    f.rgb*=vec3(.90,.98,1.);
    f.rgb=mix(vec3(dot(f.rgb,vec3(.15,.4,.45))),f.rgb,ink);
  }
  if(hover>0.){
    float edge=abs(f.a-texture(figure,q+vec2(.014,.006)).a);
    f.rgb+=vec3(.92,.78,.59)*hover*(edge+.13*f.a);
  }
  float fade=1.-smoothstep(.0,.22,dead*1.55-.45*(q.y+n));
  pixel=f*(alpha*fade);
}`

const surface=`#version 300 es
precision highp float;
in vec2 uv;
out vec4 pixel;
uniform sampler2D plate,shore,noiseMap;
uniform float time,night,pk,shot,age,blade,dawn,finale,closing,energy;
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

  float wave=0.,hit=0.;
  if(z<0.){
    lake=textureLod(plate,at,0.).rgb*(1.008-pk*(.005+.019*(1.-valley)));
    if(night>.001){
      float sky=smoothstep(.747,.94,lake.r);
      float mist=texture(noiseMap,at*vec2(.56,.25)+vec2(t*.002,0.)).r;
      vec3 dusk=mix(vec3(.022,.05,.112),vec3(.165,.249,.35),at.y*1.86);
      vec3 ridge=vec3(.014,.042,.085)+lake*.065;
      float dust=texture(noiseMap,p/256.).b;
      vec3 stars=vec3(smoothstep(.986,1.,dust)*(.23+.16*sin(t+257.*mist)));
      float fog=texture(noiseMap,at*vec2(.024,.17)+vec2(t*.003,-t*.003)).r;
      dusk+=stars+.03*mist;
      dusk+=vec3(.20,.24,.27)*fog*smoothstep(.24,.48,at.y);
      lake=mix(lake,mix(ridge,dusk,sky),night);
      lake+=night*.14*fog*exp(-abs(z+62.)*.017);
    }
  }else{
    vec2 wind=vec2(p.x*.00057,z*.0031);
    vec3 n=texture(noiseMap,wind+vec2(-t*.036,t*.091)).rgb;
    vec3 m=texture(noiseMap,wind*vec2(.32,.29)+vec2(t*.008,-t*.031)).rgb;
    wave=(n.r-.5)*2.4+(m.g-.5)*1.55+(n.b-.5)*.35;
    wave*=sat(.08+z*.027)*(1.5+night*.7);
    if(shot>.49 && shot<2.82) hit=ring(vec2(p.x-gun.y,z*2.7),shot-.49,582.);
    if(blade>0. && age>.55 && age<2.8){
      hit+=ring(vec2(p.x-blade,z*2.),age-.55,275.);
      float splinter=sat(1.-abs(p.x-blade)/119.)*sat(1.-z/258.)*sat(2.8-age);
      wave+=splinter*(n.b-.5)*22.;
    }
    lake=textureLod(plate,at+vec2(0.,(wave*1.6+hit*16.)/1080.),0.).rgb;
    lake*=mix(vec3(1.),vec3(.116,.175,.27),night);
    lake+=vec3(.58,.8,.91)*((n.g-.5)*.052+(m.r-.5)*.046+hit*.11);
    float glint=smoothstep(.79,.98,n.g)*smoothstep(.55,.96,m.r);
    lake+=vec3(.105,.125,.125)*glint*max(0.,1.-z*.007);
    lake+=vec3(.37,.024,.001)*abs(hit);
  }
  if(dawn>0.) {
    float halo=exp(-length(vec2((p.x-1030.)*.26,z+78.))*.0045);
    lake+=vec3(.68,.38,.105)*halo*dawn;
  }
  if(finale!=0.){
    vec2 moon=vec2(p.x-1488.,abs(z)+wave*2.-320.);
    float halo=exp(-length(moon)*.0035);
    vec3 sky;
    if(finale<0.) {
      sky=lake*vec3(.23,.057,.108)+vec3(.42,.013,.011)*halo;
      float craters=texture(noiseMap,p*.00016).r*.12+texture(noiseMap,p*.0007).g*.09;
      sky+=vec3(.92,.18,.06)*(1.-smoothstep(82.,86.,length(moon)))*(1.-craters);
      sky+=vec3(.13,.017,.01)*exp(-abs(length(moon)-85.)*.12);
      sky+=vec3(.24,.018,.012)*exp(-abs(z)*.006);
    }else if(finale==1.){
      sky=lake*vec3(1.04,.88,.74)+vec3(.34,.24,.16)*halo;
      sky+=vec3(.32,.15,.055)*exp(-abs(z)*.009);
    }else{
      float fog=texture(noiseMap,at*vec2(.023,.082)+vec2(t*.003,0.)).r;
      sky=vec3(.89,.95,1.)*(dot(lake,vec3(.3,.5,.2))+.45*fog*exp(-abs(z)*.004));
    }
    sky=mix(sky,lake*vec3(.17,.39,.57),smoothstep(40.,285.,z)*.88);
    lake=mix(lake,sky,closing);
  }
  if(abs(z)<286.){
    float dx=z>0.?wave*(2.35+z*.019)+hit*14.:0.;
    vec2 q=vec2((p.x+dx)/1920.,(abs(z)+dx*.25)/288.);
    vec4 f=texture(shore,q);
    if(z>0.){
      f*=1.-smoothstep(82.,325.,z)*.5;
      f.rgb=f.rgb*vec3(.65,.75,.84)+vec3(.0,.060,.09)*f.a;
    }
    f.rgb*=mix(vec3(1.),vec3(.7,.78,.83),night);
    lake=lake*(1.-f.a)+f.rgb;
  }
  if(abs(z)<20.){
    float edge=exp(-abs(z-1.)*.49);
    lake+=edge*vec3(.19,.062,.018)*(.23+pk+.73*night);
    lake+=edge*vec3(.67,.64,.48)*(.5+.5*sin(p.x*.046+t*3.2))*(.47+energy);
  }
  if(shot<.3) lake*=.42+.58*exp(-abs(p.x-gun.x)*.003);
  if(shot>=0. && shot<1.3){
    float x=mix(gun.x,gun.y,sat((shot-.3)*5.3));
    float d=abs(p.x-clamp(p.x,min(gun.x,x),max(gun.x,x)));
    float trace=exp(-abs(z+4.)*.21-d*.086)*exp(-max(0.,shot-.49)*5.);
    lake+=vec3(1.2,.045,.016)*(trace+exp(-length(vec2(x-p.x,z+3.))*.034)*sat(1.-shot));
  }
  pixel=vec4(lake,1.);
}`

// 每个倒影只在自己的矩形内采样。与镜面一样用世界坐标采风场，保留核心细节，
// 烟尾与初显阶段受扰动更强。透明度已在上传时预乘。
const apparition=`#version 300 es
precision highp float;
in vec2 uv;
out vec4 pixel;
uniform sampler2D spirit,noiseMap;
uniform vec4 bounds;
uniform vec3 hue;
uniform float time,age,alpha,anchor,mirror,witch,dose;
void main(){
  vec2 q=vec2(uv.x,1.-uv.y);
  if(mirror>0.) q.x=1.-q.x;
  vec2 p=vec2(bounds.x+uv.x*bounds.z,q.y*bounds.w);
  float t=time;
  vec2 smoke=texture(noiseMap,q*.049+vec2(t*.002,t*-.001)).rg-.5;
  float distanceToCore=length((q-vec2(anchor,.54))*vec2(1.45,1.));
  float spread=alpha*1.7-distanceToCore+.28*smoke.r;
  if(spread<=0.) { pixel=vec4(0.); return; }
  vec2 wind=vec2(p.x*.00057,p.y*.0031);
  vec3 n=textureLod(noiseMap,wind+vec2(-t*.036,t*.091),0.).rgb;
  float m=textureLod(noiseMap,wind*vec2(.32,.29)+vec2(t*.008,-t*.031),0.).g;
  float wave=(n.r-.5)*2.4+(m-.5)*1.55+(n.b-.5)*.35;
  float drift=smoothstep(.07,.64,distanceToCore);
  float ripple=0.;
  if(age<2.17){
    float d=length(vec2((q.x-anchor)*bounds.z,p.y*1.9))-age*385.;
    ripple=sin(d*.15)*exp(-abs(d)*.038)*(1.-age*.46);
  }
  q.y+=.009*sin(t*2.15)*smoothstep(.0,.5,q.y);
  q+=smoke*(.006+.041*drift+.12*(1.-alpha));
  q.x+=wave*.0015+sin(q.y*31.+t*1.55)*(.0006+.008*drift);
  q.y+=ripple*.04+.002*sin(q.x*16.+t*1.4);
  vec4 f=textureLod(spirit,q,bounds.z<500.?2.:1.);
  float mask=smoothstep(.0,.09,q.x)*(1.-smoothstep(.96,1.,q.x))*
    smoothstep(.04,.34,q.y)*(1.-smoothstep(.94,1.,q.y));
  float ink=alpha*mask*smoothstep(.0,.46,spread);
  if(witch>0.){
    float jade=smoothstep(-.08,.16,f.g-f.r);
    vec3 save=mix(vec3(1.,.78,.36),vec3(.33,1.,.77),jade);
    vec3 poison=mix(vec3(.73,.32,.98),vec3(.12,.71,.53),jade);
    vec3 tincture=mix(poison,save,step(0.,dose))*max(f.r,max(f.g,f.b));
    f.rgb=mix(f.rgb,tincture,abs(dose)*.84);
    f.rgb*=1.+.13*sin(t*1.7+q.x*7.+jade*3.);
  }
  f.rgb*=vec3(.98,.99,1.)*(.94+.07*sin(t*2.15));
  f.rgb+=hue*((.037+.09*abs(ripple))*(1.-drift)+.25*max(0.,ripple));
  pixel=f*ink*(.68+.32*smoothstep(.15,.74,q.x));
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
  const a=build(gl,cast), b=build(gl,surface), r=build(gl,apparition)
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
  texture(3)
  const fb=gl.createFramebuffer()
  gl.bindFramebuffer(gl.FRAMEBUFFER,fb)
  gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,texture(1),0)
  const sprites=Object.fromEntries(textures.slice(1).map(k=>[k,texture(4,images[k])]))
  gl.useProgram(a.program)
  gl.uniform1i(a.figure,4)
  gl.uniform1i(a.noiseMap,3)
  gl.uniform2f(a.size,W,BAND)
  gl.useProgram(b.program)
  gl.uniform1i(b.plate,0)
  gl.uniform1i(b.shore,1)
  gl.uniform1i(b.noiseMap,3)
  gl.uniform2f(b.size,W,H)
  gl.uniform4f(b.bounds,0,0,W,H)
  gl.useProgram(r.program)
  gl.uniform1i(r.spirit,4)
  gl.uniform1i(r.noiseMap,3)
  gl.uniform2f(r.size,W,H)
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
      gl.uniform1f(a.hover,c.hover)
      gl.uniform1f(a.mirror,c.mirror)
      gl.uniform1i(a.mode,c.asset==='empty'?2:c.asset==='scarlet'?1:0)
      gl.drawArrays(gl.TRIANGLE_STRIP,0,4)
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER,null)
    gl.disable(gl.BLEND)
    gl.viewport(0,0,gl.drawingBufferWidth,gl.drawingBufferHeight)
    gl.useProgram(b.program)
    for (const key of ['time','night','pk','shot','age','blade','dawn','finale','closing','energy']) gl.uniform1f(b[key],v[key])
    gl.uniform2f(b.gun,...v.gun)
    gl.drawArrays(gl.TRIANGLE_STRIP,0,4)
    if (!v.layers.length) return
    gl.enable(gl.BLEND)
    gl.useProgram(r.program)
    gl.uniform1f(r.time,v.time)
    for (const layer of v.layers) {
      gl.bindTexture(gl.TEXTURE_2D,sprites[layer.asset])
      gl.uniform4f(r.bounds,layer.x,H-Y-layer.h-layer.y,layer.w,layer.h)
      gl.uniform3fv(r.hue,layer.hue)
      gl.uniform1f(r.witch,Number(layer.asset==='witch'))
      for (const key of ['age','alpha','anchor','mirror','dose']) gl.uniform1f(r[key],layer[key])
      gl.drawArrays(gl.TRIANGLE_STRIP,0,4)
    }
    gl.bindTexture(gl.TEXTURE_2D,null)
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
    for (const layer of v.layers) {
      ctx.save()
      ctx.translate(layer.x+(layer.mirror?layer.w:0),Y+layer.y)
      if (layer.mirror) ctx.scale(-1,1)
      ctx.globalAlpha=layer.alpha*.91
      ctx.drawImage(images[layer.asset],0,0,layer.w,layer.h)
      ctx.restore()
    }
  }
}

export async function mountLake(canvas,mist,level) {
  const imgs={}
  await Promise.all(textures.map(async k=>{
    const img=new Image()
    img.src='assets/art/'+k+'.webp'
    await img.decode()
    imgs[k]=img
  }))
  const gl=canvas.getContext('webgl2',{alpha:false,antialias:false,depth:false,powerPreference:'high-performance'})
  // 软件光栅化直接采用最低一档镜面采样，避免第一次昼夜交叠途中重建画布。
  const info=gl?.getExtension('WEBGL_debug_renderer_info')
  if (info && /SwiftShader|llvmpipe|Software Rasterizer/i.test(gl.getParameter(info.UNMASKED_RENDERER_WEBGL))) {
    canvas.width=1440
    canvas.height=810
  }
  const draw=gl?renderer(gl,imgs):flatRenderer(canvas.getContext('2d'),imgs)
  const fog=mist.getContext('2d')
  canvas.dataset.renderer=gl?'webgl2':'canvas'
  const v={time:0,night:0,pk:0,layers:[],shot:9,gun:[0,0]}
  const ui={hover:0,selected:0,legal:[],cue:0,cueStart:0}
  let seats=[],xs,prev,last=performance.now(),start,goalNight,enabled=true
  // 保持人物纹理、字与点选坐标不变。持续掉帧时只降低镜面合成的采样密度。
  let sample=0,elapsed=0
  function adapt(ms) {
    if (!gl || canvas.width<=1440 || ms>100 || document.hidden) return
    elapsed+=ms
    if (++sample<60) return
    if (elapsed>1050) {
      canvas.width-=240
      canvas.height=canvas.width*9/16
    }
    sample=elapsed=0
  }
  let moving
  function update(f,reset=false,labels) {
    const n=f.config.n, instant=!prev
    const target=layout(n)
    // 重排被打断时从上一绘制帧接续。岸线、纹理和铭牌共享同一组世界坐标。
    moving=f.phase==='setup' && !instant && (n!==seats.length || moving)
      ?{target,labels,from:target.map((_,i)=>xs[i]??W+42*(i-xs.length)),count:xs.length}:null
    xs=moving?[...moving.from]:target
    start=performance.now()
    v.age=0
    v.gun=f.shot?f.shot.map(id=>xs[id-1]):[0,0]
    v.blade=f.fx==='knife' && f.target?xs[f.target-1]:0
    v.finale=f.result?({'好人胜':1,'狼人胜':-1,'和局':2})[f.result]:0
    goalNight=Number(f.phase==='night')
    const next=enabled?reflections(f,xs):[]
    // 仅在获准的切席之间交叠两幕。撤权或关闭开关时连同旧纹理、涟漪一起清空。
    const old=[]
    if (!reset && next.length) for (const l of v.layers) {
      if (!l.goal || l.alpha<.01) continue
      // 连续密谋、落刀复用同席狼影，避免前后两层相互遮暗。
      const same=next.find(r=>r.id===l.id && r.asset===l.asset && r.x===l.x && r.dose===l.dose)
      if (same) same.alpha=l.alpha
      else {l.goal=0;old.push(l)}
    }
    if (instant) for (const l of next) {l.alpha=l.goal;l.age=3}
    v.layers=old.concat(next)
    if (instant || (reset && goalNight)) v.night=goalNight
    if (f.fx==='dawn') v.night=.94
    ui.hover=ui.selected=ui.cue=ui.cueStart=ui.invalid=0
    ui.legal=[...new Set(f.seat?.turn?.choices.map(c=>c.target).filter(Boolean))]
    seats=xs.map((x,i)=>{
      const id=i+1
      const old=prev?.config.n===n && seats[i]
      const up=Number(f.pair?.includes(id) || f.speaker===id)
      const dead=Number(!f.alive.includes(id))
      return {x,id,i,n,up,dead,hover:0,dying:f.gone?.includes(id),
        mirror:f.fx==='duel' && f.pair.includes(id) && x>xs[f.pair.find(k=>k!==id)-1]?1:0,
        lift:reset || instant?up:old?old.lift:0}
    })
    prev=f
    if (reset || instant || !next.length) paint(performance.now(),0)
    if (instant) requestAnimationFrame(tick)
  }
  function tick(now) {
    adapt(now-last)
    const dt=Math.min((now-last)/1000,.1)
    last=now
    paint(now,dt)
    requestAnimationFrame(tick)
  }
  function paint(now,dt) {
    v.time+=dt
    v.age=Math.max(0,(now-start)/1000)
    if (moving) {
      const {labels,from,target,count}=moving
      const u=clamp(v.age/.68)
      const spring=1-(1-u)**3*Math.cos(u*4.4)
      for (let i=0;i<seats.length;i++) {
        seats[i].x=xs[i]=from[i]+(target[i]-from[i])*spring
        labels[i].style.left=xs[i]+'px'
        if (i>=count) labels[i].style.opacity=seats[i].opacity=ease(u*1.8)
      }
      if (u===1) moving=null
    }
    v.shot=prev.shot?v.age:9
    v.night+=(goalNight-v.night)*(1-Math.exp(-dt*2.2))
    v.pk=Number(prev.phase==='pk')
    for (const l of v.layers) {
      l.age+=dt
      l.alpha+=(l.goal-l.alpha)*(1-Math.exp(-dt*(l.goal?3.6:5.5)))
    }
    if (v.layers.length && !v.layers[0].goal) v.layers=v.layers.filter(l=>l.goal || l.alpha>.003)
    v.dawn=prev.fx==='dawn'?Math.sin(Math.PI*clamp(v.age/3.5)):0
    v.closing=ease(v.age*.87)
    v.energy=prev.speaker?level() || .32*(1+Math.sin(v.time*6)):0
    const actors=[]
    for (const c of seats) {
      const {i,id,n,x}=c
      c.lift+=(c.up-c.lift)*(1-Math.exp(-dt*5.1))
      c.hover+=(Number(ui.hover===id)-c.hover)*(1-Math.exp(-dt*12))
      const down=c.dying?ease((v.age-(prev.shot ? .49 : .29))*1.08):c.dead
      const lift=ease(c.lift), pose=poses[i]
      const h=(baseHeight(n,i)*(1-lift)+raisedHeight(n)*lift)*(1-.76*down**2)
      const hero=(i===2 && n<=9)||!gl
      const red=hero?ease(lift*1.65-.18):0
      function sprite(asset,anchor,width,height,alpha,dead=0) {
        alpha*=c.opacity??1
        const mirror=c.mirror && lift>.01?1:0
        if (alpha>.001) actors.push({asset,x:x-(mirror?1-anchor:anchor)*width,y:0,w:width,h:height,
          alpha,dead,id,lifted:lift,hover:c.hover,mirror})
      }
      if (down<1) {
        const coat='coat-'+(pose+1)
        sprite(coat,anchors[pose],h*imgs[coat].width/imgs[coat].height,h,1-red,down)
        sprite('scarlet',.763,Math.min(h*1.36,n>7?242:326),h,red,down)
      }
      const width=Math.min(190,1550/n)
      sprite('empty',.56,width,width*.185,ease((down-.34)*1.56))
    }
    draw(v,actors)
    paintLake(fog,prev,v,xs,ui)
  }
  function toggleReflections(on) {
    enabled=on
    v.layers=on?reflections(prev,xs):[]
    if (!on) paint(performance.now(),0)
  }
  return {update,toggleReflections,hover(id){ui.hover=id;ui.since=v.time},select(id){ui.selected=id},
    warn(id){ui.invalid=id;ui.warningAt=v.time},
    cue(index){ui.cue=index;ui.cueStart=v.age}}
}
