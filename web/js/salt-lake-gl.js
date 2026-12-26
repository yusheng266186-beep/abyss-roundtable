import {beat,clamp,ease,feedback,cadence} from './cues.js'
import {flipTime} from './sfx.js'
import {paintLake} from './lake-fx.js'
import {layout,viewport,idlePose,poseFor,cameraGoal,baseHeight,raisedHeight,spriteBounds} from './stage.js'

// 人物与镜像共用沿岸的高分辨率透明纹理，原点在靴底。
const BAND=288
const cores={hunter:[.917,.84],seer:[.69,.39],guard:[.68,.39]}
const spirits={
  狼人:['wolf',[1,.04,.02]],预言家:['seer',[.44,.85,1]],
  女巫:['witch',[.38,.83,.72]],猎人:['hunter',[1,.56,.18]],
  守卫:['guard',[.38,.72,1]],平民:['villager',[1,.88,.65]]
}
// 水底虚影只取获准的行动席。终局只读完整翻开的公开身份，忽略局中推演表。
export function reflections(f,xs,art,W) {
  const finale=f.phase==='end' && f.result==='狼人胜' && f.finale?.order.length===xs.length &&
    f.finale.order.every(id=>f.roles?.[id])
  if (!finale && !f.reflectionRole) return []
  const {fx}=f
  const pack=fx==='plot' || fx==='knife'
  const actors=finale?f.finale.order.filter(id=>f.roles[id]==='狼人'):
    pack && f.pack?.length?[...f.pack]:[f.reflectionSeat]
  if (fx==='clash' && f.guardian) actors.unshift(f.guardian)
  return actors.map((id,i)=>{
    const role=finale?'狼人':fx==='clash' && id===f.guardian?'守卫':f.reflectionRole
    const [asset,color]=spirits[role]
    const {width,height,anchorX:anchor}=art[asset]
    const dose=asset!=='witch'?0:fx==='save' || fx==='clash'?1:fx==='poison'?-1:0
    const hue=dose>0?[.47,1,.73]:dose<0?[.74,.33,.98]:color
    const glow='#'+hue.map(c=>Math.round(c*255).toString(16).padStart(2,'0')).join('')
    const origin=xs[id-1],secondary=pack && id!==f.reflectionSeat
    const target=xs[(f.shot?.[1] || f.target)-1]
    const action=!secondary && target && ['knife','inspect','save','poison','guard','clash','shot'].includes(fx)?fx:null
    const mirror=Number(action && target!==origin?target<origin:
      finale?origin>W/2:origin<420 || (origin>W/2 && origin<W-420))
    const width0=finale?Math.min(924,W*2/actors.length):secondary?395:asset==='wolf'?733:699
    const delay=finale?flipTime(xs.length-1)+.62+i*.1:0
    return {id,asset,anchor,core:cores[asset] || [anchor,.56],hue,glow,dose,mirror,origin,target,action,secondary,finale,delay,width0,
      ratio:height/width,opacity:secondary?.74:1,evil:f.inspectResult==='查杀'}
  })
}

const charge={
  knife:[beat.claw,.34,.42],inspect:[1.1,.28,.1],save:[beat.save,.25,.14],
  poison:[beat.poison,.32,.31],guard:[beat.guard,.29,.16],clash:[beat.clash,.31,.21],shot:[.42,.24,.09]
}
// 每帧从锚点重建，位移、尺寸与角度都不累加。火光与粒子也使用这里算出的核心坐标。
export function animateSpirit(l,a,W) {
  const {origin,target,action,secondary,finale,mirror,asset,anchor}=l
  const age=Math.max(0,a-l.delay)
  const [at,growth,reach]=charge[action] || [1,0,0]
  const k=action?ease(age/at)*(1-ease((age-1.2)/1.6)):0
  const burst=action?k*Math.exp(-(((age-at)/.15)**2)):0
  const dir=mirror?-1:1
  const fracture=action==='clash' && asset==='guard'?ease((age-beat.clash)/.32):0
  const w=l.width0*(1+k*growth+(finale?.14*ease(age/1.8):0)),h=w*l.ratio
  const margin=w*(1-anchor)*.95
  const step=action?(target-origin)*reach*k*k:0
  const core=Math.min(W-margin,Math.max(margin,origin+step))
  const jolt=action==='shot'?-dir*burst*25:fracture*38*Math.sin(age*141)
  const x=core-w*(mirror?1-anchor:anchor)+jolt
  const y=(secondary?34:8)-k*h*.091+(finale?35*(1-ease(age/1.2)):0)
  let tilt=action==='inspect'?-.14*k:action==='poison'?-.11*k:0
  if (action==='shot') {
    // 枪管经过原画高度的 75.5%，轴线向下约 19 度，绕枪身转向岸上胸口。
    tilt=-(.325+Math.atan2(.755*h+y+110,Math.abs(target-core-jolt)))*ease(a/beat.fire)*(1-ease((a-.6)/1.7))
  }
  const alpha=l.opacity*ease(age/(finale?.86:action?.34:.63))*(1-fracture)
  const hue=action==='inspect' && age>=beat.inspect?(l.evil?spirits.狼人[1]:[1,.8,.36]):l.hue
  Object.assign(l,{age,x,y,w,h,tilt,alpha,power:k,burst,fracture,light:hue,cx:core+jolt,cy:y+h*(asset==='seer'?.39:.56)})
  return l
}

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
uniform float time,seed,lifted,dead,alpha,hover,mirror,retreat,cloth,scarlet;
void main(){
  vec2 q=vec2(uv.x*1.16-.08,1.-uv.y);
  if(mirror>0.) q.x=1.-q.x;
  float t=time+seed*3.8;
  float freeCloth=cloth*(1.-smoothstep(.79,.94,q.y));
  float hem=smoothstep(.17,.64,q.y)*(1.-smoothstep(.02,.67,q.x))*freeCloth;
  float breeze=sin(t*1.45+q.y*5.)+.33*sin(q.y*13.+t*2.3);
  float hair=(1.-smoothstep(.06,.2,q.y))*freeCloth;
  q.x+=(.025+.016*lifted)*hem*breeze+.004*hair*sin(t*1.48);
  q.y+=.016*hem*sin(q.x*5.+t*1.6);
  float n=texture(noiseMap,q*.37+vec2(-t*.032,.0)).g;
  q.x+=dead*.08*(n-.5)*freeCloth;
  vec4 f=texture(figure,q,retreat*.39-.23);
  f*=smoothstep(.0,.01,q.x)*(1.-smoothstep(.992,1.,q.x));
  float ink=smoothstep(.0,.3,lifted*1.52-1.+q.y+.22*(n-.5));
  float v=dot(f.rgb,vec3(.3,.6,.1));
  if(scarlet>0.){
    f.rgb=mix(vec3(v*.62),f.rgb,ink);
  }else if(lifted>0.){
    vec3 red=vec3(max(0.,v*3.48-.037*f.a),v*.32,v*.35);
    f.rgb=mix(f.rgb,red,ink*smoothstep(.17,.27,q.y)*(1.-smoothstep(.85,.95,q.y))*lifted);
  }
  f.rgb=mix(f.rgb,vec3(.49,.57,.59)*f.a,retreat*.16);
  if(hover>0.){
    float edge=abs(f.a-texture(figure,q+vec2(.014,.006)).a);
    f.rgb+=vec3(.92,.78,.59)*hover*(edge+.13*f.a);
  }
  float fade=1.-smoothstep(.0,.23,dead*1.25-.7*q.y-.3*n);
  pixel=f*(alpha*fade);
}`

const surface=`#version 300 es
precision highp float;
in vec2 uv;
out vec4 pixel;
uniform sampler2D plate,shore,noiseMap;
uniform float time,night,pk,shot,age,blade,dawn,finale,closing,energy;
uniform vec2 gun,size,cover,shake;
uniform float focus,shade,flash,shock,voiceX;
uniform vec3 tint;
uniform float horizon,zoom,pan,band;
float sat(float a){return clamp(a,0.,1.);}
float ring(vec2 d,float age,float speed) {
  float diff=length(d)-age*speed;
  return sin(diff*.155)*exp(-abs(diff)*.038)*sat(1.-age*.43);
}
void main(){
  vec2 screen=vec2(uv.x,1.-uv.y)*size-shake;
  vec2 pivot=vec2(size.x*.5,horizon);
  vec2 p=pivot+(screen-pivot-vec2(pan,0.))/zoom;
  float z=p.y-horizon, t=time;
  vec2 at=vec2(.5,552./1080.)+(p-pivot)/cover;
  float grain=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))-.5;
  vec3 lake;
  float valley=1.-smoothstep(.35,.96,abs(uv.x-.5)*2.);

  float wave=0.,hit=0.;
  if(z<0.){
    lake=textureLod(plate,at,0.).rgb*(1.008-pk*(.005+.019*(1.-valley)));
    float cloud=texture(noiseMap,p*vec2(.000015,.000052)+vec2(-t*.00032,t*.00009)).r;
    float veil=exp(-abs(z+58.)*.018);
    lake=mix(lake,vec3(1.,.982,.935),veil*(.05+.18*cloud));
    lake+=(cloud-.5)*.013;
    if(night>.001){
      float sky=smoothstep(.747,.94,lake.r);
      float mist=texture(noiseMap,at*vec2(.56,.25)+vec2(t*.002,0.)).r;
      vec3 dusk=mix(vec3(.022,.05,.112),vec3(.165,.249,.35),at.y*1.86);
      vec3 ridge=vec3(.014,.042,.085)+lake*.065;

      float fog=texture(noiseMap,at*vec2(.024,.17)+vec2(t*.003,-t*.003)).r;
      dusk+=.025*mist;
      dusk+=vec3(.20,.24,.27)*fog*smoothstep(.24,.48,at.y);
      lake=mix(lake,mix(ridge,dusk,sky),night);
      lake+=night*vec3(.12,.19,.24)*veil*(.48*cloud+.35*fog);
    }
  }else{
    vec2 wind=vec2(p.x*.00057,z*.0031);
    vec3 n=texture(noiseMap,wind+vec2(-t*.036,t*.091)).rgb;
    vec3 m=texture(noiseMap,wind*vec2(.32,.29)+vec2(t*.008,-t*.031)).rgb;
    wave=(n.r-.5)*2.4+(m.g-.5)*1.55+(n.b-.5)*.35;
    wave*=sat(.08+z*.027)*(1.5+night*.7);
    if(shock>=0.) hit=ring(vec2(p.x-focus,z*2.15),shock,814.);
    if(shot>.5 && shot<2.82) hit+=ring(vec2(p.x-gun.y,z*2.7),shot-.50,582.);
    if(energy>0.) {
      float d=length(vec2(p.x-voiceX,z*2.8));
      wave+=sin(d*.143-age*17.)*energy*4.*exp(-d*.005);
    }
    if(blade>0. && age<2.8){
      float swell=exp(-abs(p.x-mix(gun.x,blade,smoothstep(.18,.68,age)))*.0032);
      swell*=smoothstep(0.,.45,age)*(1.-smoothstep(.72,2.8,age));
      wave+=swell*(n.r-.5)*25.;
      hit+=swell*(.36+.5*m.r);
    }
    if(blade>0. && age>.68 && age<2.8){
      hit+=ring(vec2(p.x-blade,z*2.),age-.68,475.);
      float splinter=sat(1.-abs(p.x-blade)/119.)*sat(1.-z/258.)*sat(2.8-age);
      wave+=splinter*(n.b-.5)*22.;
    }
    lake=textureLod(plate,at+vec2(0.,(wave*1.6+hit*16.)/1080.),0.).rgb;
    lake*=mix(vec3(1.),vec3(.116,.175,.27),night);
    lake+=vec3(.58,.8,.91)*((n.g-.5)*.052+(m.r-.5)*.046+hit*.11);
    float glint=smoothstep(.79,.98,n.g)*smoothstep(.55,.96,m.r);
    lake+=vec3(.105,.125,.125)*glint*max(0.,1.-z*.007);
    float salt=texture(noiseMap,p*vec2(.00053,.0062)+vec2(t*.005,-t*.017)).b;
    lake+=vec3(.65,.84,.90)*(salt-.5)*.029*(1.-.65*night);
    lake+=tint*abs(hit)*.39;
  }
  if(dawn>0.) {
    float halo=exp(-length(vec2((p.x-size.x*.54)*.26,z+78.))*.0045);
    lake+=vec3(.68,.38,.105)*halo*dawn;
  }
  if(finale!=0.){
    float t=age;
    float radius=min(horizon*.33,size.x*.115);
    float mx=p.x-.5*size.x;
    float rise=horizon*(.26+.33*closing);
    vec2 moon=vec2(mx,abs(z)-rise);
    float distanceToMoon=length(moon);
    float fog=texture(noiseMap,p*vec2(.000019,.000068)+vec2(t*.0033,-t*.0007)).r;
    float cloud=texture(noiseMap,p*vec2(.000052,.00025)+vec2(-t*.005,.05)).g;
    float bank=exp(-abs(z)*.004)*(.38+.44*fog+.18*cloud);
    float luminosity=dot(lake,vec3(.3,.5,.2));
    vec3 sky;
    if(finale<0.) {
      float limb=abs(distanceToMoon-radius);
      float flicker=texture(noiseMap,moon*.00043+vec2(t*.014,0.)).b;
      float corona=exp(-limb*(.021+.022*flicker))+.64*exp(-limb*.004);
      sky=lake*vec3(.115,.031,.055)+vec3(.4,.023,.009)*bank;
      if(z<0.) {
        float craters=texture(noiseMap,moon*.00018).r*.27+texture(noiseMap,moon*.00067).g*.12;
        float shadow=smoothstep(.56,1.13,length(moon+vec2(-.16,.16)*radius)/radius);
        vec3 disc=vec3(.16,.007,.019)+vec3(.92,.117,.035)*shadow*(1.13-craters);
        sky+=vec3(.58,.026,.014)*corona*(.76+.24*fog);
        sky=mix(sky,disc,1.-smoothstep(radius-2.,radius,distanceToMoon));
        sky+=vec3(1.,.29,.071)*exp(-limb*.31)*(.7+flicker);
        sky+=vec3(.165,.027,.016)*exp(-abs(moon.y)*.049);
      }else{
        float ripple=texture(noiseMap,vec2(mx*.000048,z*.0029-t*.064)).g;
        float path=abs(mx+wave*(5.+z*.042))/(radius*.44+z*.42);
        float sheen=exp(-path*path*1.8);
        sky+=vec3(.95,.053,.016)*sheen*(.34+.31*ripple+.15*wave);
        sky+=vec3(1.,.38,.15)*sheen*smoothstep(.69,.98,ripple+.16*wave);
        sky+=vec3(.36,.012,.012)*exp(-abs(mx)*.0018)*(.45+.19*wave);
      }
    }else if(finale==1.){
      float ray=(p.x-size.x*.81)/(p.y+size.y*.50);
      float shafts=texture(noiseMap,vec2(ray*.049+t*.0009,.04)).r;
      float gaps=texture(noiseMap,vec2(ray*.17+t*.001,.07)).g;
      float rays=smoothstep(.31,.8,shafts*.74+gaps*.26)*(.71+.29*cloud);
      float sunrise=exp(-length(vec2((p.x-size.x*.66)*.41,z+92.))*.004);
      vec3 amber=vec3(1.,.71,.30);
      sky=lake*vec3(.96,.78,.61)+vec3(.16,.072,.023)*bank;
      if(z<0.){
        sky+=vec3(.28,.28,.24)*(fog-.5)*smoothstep(.52,.91,luminosity);
        sky+=vec3(.42,.34,.26)*bank*cloud;
      }
      sky+=amber*(.55*sunrise+.38*rays)*(.4+.6*exp(-max(z,0.)*.005));
      sky+=vec3(.095,.148,.175)*smoothstep(0.,230.,z);
    }else{
      float mist=exp(-abs(z)*.0021)*(.41+.31*fog+.18*cloud);
      sky=vec3(.79,.89,.98)*(.85*luminosity+.1);
      sky=mix(sky,vec3(.81,.89,.92),mist*.84);
      sky+=vec3(.13,.17,.19)*exp(-distanceToMoon*.0038);
      sky+=vec3(.18,.16,.15)*(1.-smoothstep(radius*.63-2.,radius*.63,distanceToMoon));
      if(z>0.) sky+=vec3(.12,.16,.22)*fog+.044*wave;
    }
    lake=mix(lake,sky,closing);
  }
  if(abs(screen.y-horizon)<band-1.){
    float dx=z>0.?wave*(2.35+z*.019)+hit*14.:0.;
    vec2 q=vec2((screen.x+dx*zoom)/size.x,(abs(screen.y-horizon)+dx*.25)/band);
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
    float filigree=texture(noiseMap,vec2(p.x*.00061-t*.002,.17)).g;
    lake+=exp(-abs(z)*2.3)*mix(vec3(.19,.32,.41),vec3(.62,.43,.18),filigree);
    lake+=edge*vec3(.19,.062,.018)*(.23+pk+.73*night);
    lake+=edge*vec3(.67,.64,.48)*(.5+.5*sin(p.x*.046+t*3.2))*(.47+energy);
  }
  if(shade>0.) {
    vec2 axis=(p-vec2(focus,horizon-91.))/size;
    float away=smoothstep(.065,.44,length(axis*vec2(1.18,.82)));
    float edge=smoothstep(.25,.72,length(uv-.5));
    float weight=shade*(away*.64+edge*.36);
    float vapor=texture(noiseMap,uv*vec2(.058,.041)+vec2(.011*age,.008*age)).r;
    lake*=1.-weight*(vec3(1.13)-tint*.29);
    lake+=tint*weight*(.13+.42*vapor*vapor)*edge;
  }
  if(flash>0.) lake+=mix(tint,vec3(1.),.29)*flash*.55;
  pixel=vec4(lake+grain*.012,1.);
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
uniform float age,alpha,anchor,mirror,witch,dose,tilt,power,burst,fracture,pad,waterline;
uniform vec2 core;
void main(){
  float depth=waterline-(bounds.y+uv.y*bounds.w);
  if(depth<0.) {pixel=vec4(0.);return;}
  vec2 q=vec2(uv.x,1.-uv.y)*(1.+2.*pad)-pad;
  if(mirror>0.) q.x=1.-q.x;
  vec2 p=vec2(bounds.x+uv.x*bounds.z,depth);
  vec2 origin=vec2(anchor,.755);
  vec2 d=(q-origin)*bounds.zw;
  q=origin+mat2(cos(tilt),-sin(tilt),sin(tilt),cos(tilt))*d/bounds.zw;
  q.x+=fracture*(texture(noiseMap,vec2(.01,q.y*.16)).r-.5)*.61;
  float t=age;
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
  q+=smoke*(.006+.041*drift+.12*(1.-alpha)+.057*power*drift);
  q.x+=wave*.0015+sin(q.y*31.+t*1.55)*(.0006+.008*drift);
  q.y+=ripple*.04+.002*sin(q.x*16.+t*1.4);
  vec4 f=texture(spirit,q);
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
  if(power>0.){
    vec2 ray=(q-core)*vec2(1.5,1.);
    float flame=texture(noiseMap,q*vec2(.105,.041)+vec2(-age*.024,age*.082)).g;
    float streak=exp(-abs(ray.y+smoke.x*.022)*72.)*exp(-abs(ray.x)*3.);
    f.rgb*=1.+power*(.09+.46*flame);
    f.rgb+=hue*(power*.17*flame*f.a+burst*(.21*f.a+.58*streak));
    f.rgb+=mix(hue,vec3(1.),.52)*exp(-length(ray)*13.)*(.34*power+.55*burst);
  }
  pixel=f*ink*(.68+.32*smoothstep(.15,.74,q.x))*smoothstep(0.,32.,depth);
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

function renderer(gl,art) {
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
        gl.texParameteri(type,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR)
      }
    } else if (repeat) gl.texImage2D(type,0,gl.RGBA,256,256,0,gl.RGBA,gl.UNSIGNED_BYTE,makeNoise())
    return tex
  }
  texture(0,art.lake.img)
  texture(3)
  const fb=gl.createFramebuffer(),shore=texture(1)
  const reduced=gl.createFramebuffer(),color=gl.createRenderbuffer()
  let bw,bh,rw,rh
  gl.bindFramebuffer(gl.FRAMEBUFFER,fb)
  gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,shore,0)
  const sprites=Object.fromEntries(Object.keys(art).filter(k=>k!=='lake' && k!=='scarlet').map(k=>[k,texture(4,art[k].img)]))
  gl.useProgram(a.program)
  gl.uniform1i(a.figure,4)
  gl.uniform1i(a.noiseMap,3)
  gl.useProgram(b.program)
  gl.uniform1i(b.plate,0)
  gl.uniform1i(b.shore,1)
  gl.uniform1i(b.noiseMap,3)
  gl.useProgram(r.program)
  gl.uniform1i(r.spirit,4)
  gl.uniform1i(r.noiseMap,3)
  gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA)
  gl.clearColor(0,0,0,0)
  return (v,actors)=>{
    const {w:W,h:H,y:Y,zoom,pan,cover}=v
    gl.bindFramebuffer(gl.FRAMEBUFFER,fb)
    const height=Math.ceil(gl.drawingBufferHeight*BAND/H)
    if (bw!==gl.drawingBufferWidth || bh!==height) {
      bw=gl.drawingBufferWidth
      bh=height
      gl.activeTexture(gl.TEXTURE1)
      gl.bindTexture(gl.TEXTURE_2D,shore)
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,bw,bh,0,gl.RGBA,gl.UNSIGNED_BYTE,null)
      gl.activeTexture(gl.TEXTURE4)
    }
    gl.viewport(0,0,bw,bh)
    gl.enable(gl.BLEND)
    gl.clear(gl.COLOR_BUFFER_BIT)
    gl.useProgram(a.program)
    gl.uniform2f(a.size,W,BAND)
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
      gl.uniform1f(a.cloth,Number(c.asset!=='empty'))
      gl.uniform1f(a.scarlet,Number(c.asset==='pose-speak-scarlet'))
      gl.uniform1f(a.retreat,c.retreat)
      gl.drawArrays(gl.TRIANGLE_STRIP,0,4)
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER,v.scale<1?reduced:null)
    const sw=Math.round(bw*v.scale),sh=Math.round(gl.drawingBufferHeight*v.scale)
    if (v.scale<1 && (sw!==rw || sh!==rh)) {
      rw=sw;rh=sh
      gl.bindRenderbuffer(gl.RENDERBUFFER,color)
      gl.renderbufferStorage(gl.RENDERBUFFER,gl.RGBA8,rw,rh)
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.RENDERBUFFER,color)
    }
    gl.disable(gl.BLEND)
    gl.viewport(0,0,sw,sh)
    gl.useProgram(b.program)
    for (const key of ['time','night','pk','shot','age','blade','dawn','finale','closing','energy','voiceX','focus','shade','shock','flash']) gl.uniform1f(b[key],v[key])
    gl.uniform3fv(b.tint,v.tint)
    gl.uniform2f(b.shake,...v.shake)
    gl.uniform2f(b.size,W,H)
    gl.uniform4f(b.bounds,0,0,W,H)
    gl.uniform2f(b.cover,...cover)
    gl.uniform1f(b.horizon,Y)
    gl.uniform1f(b.zoom,zoom)
    gl.uniform1f(b.pan,pan)
    gl.uniform1f(b.band,BAND)
    gl.uniform2f(b.gun,...v.gun)
    gl.drawArrays(gl.TRIANGLE_STRIP,0,4)
    if (v.scale<1) {
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER,null)
      gl.blitFramebuffer(0,0,rw,rh,0,0,bw,gl.drawingBufferHeight,gl.COLOR_BUFFER_BIT,gl.LINEAR)
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER,null)
      gl.viewport(0,0,bw,gl.drawingBufferHeight)
    }
    if (!v.layers.length) return
    gl.enable(gl.BLEND)
    gl.useProgram(r.program)
    gl.uniform2f(r.size,W,H)
    gl.uniform1f(r.waterline,H-Y-v.shake[1])
    for (const layer of v.layers) {
      if (!layer.alpha) continue
      const pad=layer.tilt?.26:0
      gl.bindTexture(gl.TEXTURE_2D,sprites[layer.asset])
      gl.uniform4f(r.bounds,projectX(v,layer.x-layer.w*pad)+v.shake[0],H-Y-v.shake[1]-(layer.h*(1+pad)+layer.y)*zoom,
        layer.w*zoom*(1+2*pad),layer.h*zoom*(1+2*pad))
      gl.uniform1f(r.pad,pad)
      gl.uniform2f(r.core,...layer.core)
      gl.uniform3fv(r.hue,layer.light)
      gl.uniform1f(r.witch,Number(layer.asset==='witch'))
      for (const key of ['age','alpha','anchor','mirror','dose','tilt','power','burst','fracture']) gl.uniform1f(r[key],layer[key])
      gl.drawArrays(gl.TRIANGLE_STRIP,0,4)
    }
    gl.bindTexture(gl.TEXTURE_2D,null)
  }
}

const projectX=(v,x)=>v.w/2+(x-v.w/2)*v.zoom+v.pan

// 无 WebGL2 的白板同样保留等比取景、镜像、锚点与权限。
function flatRenderer(ctx,art) {
  return (v,actors)=>{
    const {w,h,y,cover:[cw,ch],zoom}=v
    ctx.setTransform(ctx.canvas.width/w,0,0,ctx.canvas.height/h,0,0)
    ctx.fillStyle='#07151f'
    ctx.fillRect(0,0,w,h)
    ctx.translate(...v.shake)
    ctx.drawImage(art.lake.img,projectX(v,(w-cw)/2),y-ch*zoom*552/1080,cw*zoom,ch*zoom)
    for(const c of actors) {
      ctx.save()
      ctx.translate(c.x+(c.mirror?c.w:0),y)
      if (c.mirror) ctx.scale(-1,1)
      ctx.globalAlpha=c.alpha*(1-c.dead)
      ctx.drawImage(art[c.asset].img,0,-c.h,c.w,c.h)
      ctx.scale(1,-1)
      ctx.globalAlpha*=.8
      ctx.drawImage(art[c.asset].img,0,-c.h,c.w,c.h)
      ctx.restore()
    }
    ctx.fillStyle='rgba(1,12,34,'+v.night*.84+')'
    ctx.fillRect(0,0,w,h)
    ctx.save()
    ctx.beginPath()
    ctx.rect(0,y,w,h-y)
    ctx.clip()
    for (const l of v.layers) {
      if (!l.alpha) continue
      ctx.save()
      ctx.translate(projectX(v,l.x+(l.mirror?l.w:0)),y+l.y*zoom)
      ctx.scale(l.mirror?-zoom:zoom,zoom)
      ctx.translate(l.w*l.anchor,l.h*.755)
      ctx.rotate(l.tilt)
      ctx.translate(-l.w*l.anchor,-l.h*.755)
      ctx.globalAlpha=l.alpha*.91
      ctx.drawImage(art[l.asset].img,0,0,l.w,l.h)
      ctx.restore()
    }
    ctx.restore()
  }
}

async function loadArt() {
  const manifest=await (await fetch('assets/art/manifest.json')).json()
  const art={}
  await Promise.all(manifest.map(async entry=>{
    const img=new Image()
    img.src='assets/art/'+entry.file
    await img.decode()
    if (img.naturalWidth!==entry.width || img.naturalHeight!==entry.height) throw Error('原画尺寸不符 '+entry.file)
    art[entry.file.replace('.webp','')]={...entry,img}
  }))
  return art
}

// 切换中途再次换姿时，从屏幕上现有的各层权重接续，双靴中心始终共用同一个投影点。
function changePose(c,pose,age,instant=false) {
  if (!instant && pose.asset===c.pose?.asset && pose.mirror===c.pose.mirror) return
  c.pose=pose
  c.since=age
  c.layers=instant?[]:c.layers.filter(l=>l.alpha>.002)
  for (const layer of c.layers) layer.from=layer.alpha
  let incoming=c.layers.find(l=>l.asset===pose.asset && l.mirror===pose.mirror)
  if (!incoming) {
    incoming={...pose,from:0,alpha:0}
    c.layers.push(incoming)
  }
  c.incoming=incoming
  if (instant) incoming.alpha=incoming.from=1
}

export async function mountLake(canvas,mist,level) {
  const art=await loadArt()
  const gl=canvas.getContext('webgl2',{alpha:false,antialias:false,depth:false,powerPreference:'high-performance'})
  const info=gl?.getExtension('WEBGL_debug_renderer_info')
  const software=info && /SwiftShader|llvmpipe|Software Rasterizer/i.test(gl.getParameter(info.UNMASKED_RENDERER_WEBGL))
  const draw=gl?renderer(gl,art):flatRenderer(canvas.getContext('2d'),art)
  const fog=mist.getContext('2d')
  canvas.dataset.renderer=gl?'webgl2':'canvas'
  const v={time:0,night:0,pk:0,layers:[],shot:9,gun:[0,0],zoom:1,pan:0}
  const ui={hover:0,selected:0,legal:[],cue:0,cueStart:0}
  let seats=[],xs=[],prev,last,start,goalNight,goal,enabled=true,moving,labels,dpr
  let rate=1,baseAge=0,spirits=[],rhythm,offset=''
  const hud=canvas.parentElement.querySelectorAll('#summary,#surface,#below')
  const ageAt=now=>Math.max(0,baseAge+(now-start)*rate/1000)
  function changeRate(next) {
    const now=performance.now()
    baseAge=ageAt(now)
    start=now
    rate=next
    return baseAge
  }
  function castSpirits(f) {
    spirits=enabled?reflections(f,xs,art,v.w):[]
  }
  let sample=0,elapsed=0,slow=0,steady=0,ceiling
  function resolution(scale) {
    v.scale=scale
    canvas.dataset.sample=v.pixels.map(n=>Math.round(n*scale)).join('×')
  }
  function resize() {
    dpr=devicePixelRatio
    const before=v.w
    Object.assign(v,viewport(innerWidth,innerHeight,dpr))
    const {width,height}=art.lake
    const ratio=Math.max(v.w/width,v.h/height)
    v.cover=[width*ratio,height*ratio]
    for (const layer of [canvas,mist]) {
      if (layer.width!==v.pixels[0]) layer.width=v.pixels[0]
      if (layer.height!==v.pixels[1]) layer.height=v.pixels[1]
    }
    ceiling=software?Math.min(1,1440/v.pixels[0],900/v.pixels[1]):1
    resolution(ceiling)
    sample=elapsed=slow=steady=0
    if (!prev) return
    moving=null
    xs=layout(seats.length,v.w)
    v.pan*=v.w/before
    goal=cameraGoal(prev,xs,v.w)
    castSpirits(prev)
    paint(performance.now(),0)
  }
  resize()
  addEventListener('resize',resize)

  // 画布始终保持原生像素。连续两窗掉帧才降低湖面合成采样，稳定后逐档恢复。
  function adapt(ms) {
    if (!gl || ms<=0 || ms>250 || document.hidden) return
    elapsed+=ms
    if (++sample<60) return
    slow=elapsed>1170?slow+1:0
    steady=elapsed<1040?steady+1:0
    if (slow>=2 || steady>=5) {
      const floor=software?ceiling*.75:.5
      const step=ceiling*.1
      resolution(Math.max(floor,Math.min(ceiling,v.scale+(slow?-step:step))))
      slow=steady=0
    }
    sample=elapsed=0
  }
  function update(f,reset=false,nodes) {
    const n=f.config.n, instant=!prev, target=layout(n,v.w)
    labels=nodes
    moving=f.phase==='setup' && !instant && (n!==seats.length || moving)
      ?{target,from:target.map((_,i)=>xs[i]??v.w+42*(i-xs.length)),count:xs.length}:null
    xs=moving?[...moving.from]:target
    start=performance.now()
    v.age=0
    v.finale=f.result?({'好人胜':1,'狼人胜':-1,'和局':2})[f.result]:0
    goalNight=Number(f.phase==='night')
    goal=cameraGoal(f,target,v.w)
    baseAge=0
    rhythm=null
    castSpirits(f)
    if (instant || reset) v.night=goalNight
    if (f.fx==='dawn') v.night=.94
    ui.hover=ui.selected=ui.cue=ui.cueStart=ui.invalid=0
    ui.legal=[...new Set(f.seat?.turn?.choices.map(c=>c.target).filter(Boolean))]

    // 撤权时连同正在淡出的夜行纹理、跟焦偏移一起清除。私屏选中环不驱动姿态。
    const clearNight=!f.identities && (goalNight || prev?.phase==='night' || reset && prev?.identities)
    if (reset || clearNight) {v.zoom=1;v.pan=0}
    v.departures=[]
    seats=xs.map((_,i)=>{
      const id=i+1,pose=poseFor(f,id)
      const old=n===seats.length && !clearNight && !reset && seats[i]
      const exiting=!reset && !clearNight && prev?.game===f.game && (seats[i]?.pose.asset==='pose-last' || seats[i]?.pose.asset==='pose-hunter')
      const dying=pose.asset==='empty' && (f.gone?.includes(id) || exiting)
      const c=old || {id,hover:0,lift:Number(pose.active),layers:[]}
      if (dying) {
        v.departures.push(id)
        if (!old || old.pose.asset==='empty') changePose(c,idlePose(id),0,true)
      }
      changePose(c,pose,0,!dying && !old)
      for (const l of c.layers) l.from=l.alpha
      c.since=0
      c.dying=dying
      c.hover=0
      c.opacity=1
      c.votes=f.voters?.includes(id) || (f.fx==='reveal' && f.ballots.at(-1).votes.some(b=>b.id===id))
      return c
    })
    prev=f
    paint(start,0)
    if (instant) {
      last=start
      requestAnimationFrame(tick)
    }
  }
  function tick(now) {
    if (dpr!==devicePixelRatio) resize()
    adapt(now-last)
    const dt=Math.min(Math.max(now-last,0)/1000,.1)
    last=now
    paint(now,dt)
    requestAnimationFrame(tick)
  }
  function paint(now,dt) {
    v.time+=dt
    v.age=ageAt(now)
    dt*=rate
    Object.assign(v,feedback(prev,v.age,xs,v.w))
    const shift=v.flash?Math.round(v.shake[0]*.11)+'px '+Math.round(v.shake[1]*.14)+'px':''
    if (shift!==offset) {
      offset=shift
      for (const el of hud) el.style.translate=shift
    }
    const approach=1-Math.exp(-dt*4.2)
    for (const key of ['zoom','pan']) {
      v[key]+=(goal[key]-v[key])*approach
      if (Math.abs(goal[key]-v[key])<(key==='zoom'?.00005:.04)) v[key]=goal[key]
    }
    if (moving) {
      const {from,target,count}=moving,u=clamp(v.age/.68)
      const spring=1-(1-u)**3*Math.cos(u*4.4)
      for (let i=0;i<seats.length;i++) {
        xs[i]=from[i]+(target[i]-from[i])*spring
        if (i>=count) labels[i].style.opacity=seats[i].opacity=ease(u*1.8)
      }
      if (u===1) moving=null
    }
    v.shot=prev.shot?v.age:9
    v.gun=prev.shot?prev.shot.map(id=>xs[id-1]):[xs[prev.source-1] || 0,0]
    v.blade=prev.fx==='knife' && prev.target?xs[prev.target-1]:0
    v.night+=(goalNight-v.night)*(1-Math.exp(-dt*2.2))
    v.pk=Number(prev.phase==='pk')
    v.layers=spirits.filter(l=>v.age>=l.delay)
    for (const l of v.layers) animateSpirit(l,v.age,v.w)
    v.dawn=prev.fx==='dawn'?Math.sin(Math.PI*clamp(v.age/3.5)):0
    v.closing=ease(v.age*.87)
    v.voiceX=xs[prev.speaker-1] || 0
    v.energy=prev.speaker && !goalNight?(level() ?? rhythm?.(v.age-ui.cueStart) ?? 0):0
    const actors=[],n=seats.length
    v.heights=[]
    for (const [i,c] of seats.entries()) {
      const {id,pose}=c,x=projectX(v,xs[i])
      const active=Number(pose.active)
      c.lift+=(active-c.lift)*(1-Math.exp(-dt*6))
      c.hover+=(Number(ui.hover===id)-c.hover)*(1-Math.exp(-dt*12))
      const lift=ease(c.lift)
      const retreat=clamp((v.zoom-1)*22)*(1-lift)
      const charge=c.votes?(prev.fx==='waiting'?ease(v.age*1.8):1-ease((v.age-.16)*2.2)):0
      const base=baseHeight(n,i)*(1-.045*retreat)
      const height=base+(raisedHeight(n)-base)*lift+charge*6
      const breath=1+.004*Math.sin(v.time*1.87+id*2.13)
      const delay=beat[prev.fx] ?? .21
      const down=c.dying?ease((v.age-delay)/1.13):0
      const k=c.dying?ease((down-.28)/.67):ease((v.age-c.since)/(prev.shot ? .27 : .53))
      const label=labels[i]
      const left=(x*v.unit).toFixed(2)+'px'
      if (c.left!==left || c.label!==label) label.style.left=left
      c.left=left
      const top=Math.ceil(height*v.zoom+62)
      if (c.top!==top || c.label!==label) label.style.setProperty('--rise',top/100+'rem')
      c.top=top
      c.label=label
      v.heights.push(height)
      for (const layer of c.layers) {
        const {asset,mirror}=layer
        layer.alpha=layer.from+(Number(layer===c.incoming)-layer.from)*k
        if (layer.alpha<.001) continue
        const empty=asset==='empty',meta=art[asset],anchor=mirror?1-meta.anchorX:meta.anchorX
        const dead=empty?0:down
        let h=empty?Math.min(203,1590/n)*meta.height/meta.width:height*breath*(1-.58*dead**2)
        h*=v.zoom
        if (!moving) h=Math.min(h,Math.min(x/anchor,(v.w-x)/(1-anchor))*meta.height/meta.width*.98)
        const speaking=id===prev.speaker && prev.phase!=='night'
        const tint=asset==='pose-speak-noir' || asset==='pose-last' ? .34 : 1
        const lifted=speaking && !empty?lift*tint:0
        actors.push({...spriteBounds(meta,x,h,mirror),asset,mirror,id,lifted,retreat,hover:c.hover,
          alpha:layer.alpha*c.opacity,dead,y:0})
      }
      if (k===1 && c.layers.length>1) c.layers=[c.incoming]
    }
    draw(v,actors)
    paintLake(fog,prev,v,xs,ui)
  }
  function toggleReflections(on) {
    enabled=on
    castSpirits(prev)
    if (!on) paint(performance.now(),0)
  }
  return {update,changeRate,get age(){return ageAt(performance.now())},toggleReflections,hover(id){ui.hover=id;ui.since=v.time},select(id){ui.selected=id},
    warn(id){ui.invalid=id;ui.warningAt=v.time},
    cue(index,text,duration){
      ui.cue=index
      ui.cueStart=ageAt(performance.now())
      rhythm=prev.speaker && !goalNight?cadence(text,duration):null
      if (prev.links) for (const c of seats) changePose(c,poseFor(prev,c.id,index),v.age)
    }}
}
