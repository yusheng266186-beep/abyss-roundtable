import {detectCloud} from './cloud-transport.js'
import {assetUrl,fetchAsset,registerAssets,singleHtml,enhanceFonts} from './assets.js'
import {preset,validate,ids,project,isSpeech,label,connect,totals,MODELS,GPT_MODELS} from './protocol.js'
import {transport,replayAudio,replaySteps,nearestStep,correspondingIndex,previewStep,updateReplayTransport} from './replay-transport.js'
import {ReplayDirector,mappedAudio} from './replay-director.js'
import {teacherButton,settings,lock,locks,bindRounds,entryMode,clearAdmin,liveAddress,shareAddress,loadPrefs,savePrefs} from './controls.js'
import {mountLake} from './salt-lake-gl.js'
import {layout,captionLayout,pages,publicTrail,speechScript,readingMs} from './stage.js'
import {icon,bottles,astrolabe,corners} from './icons.js'
import {collectDirectorNights,constellationGraph,modelFull,modelParts,modelLines,substituteLabel,decisionItem,mindBadges} from './charts.js'
import {soundStage,sceneForFrame,flipTime} from './sfx.js'
import {judgeClip,extractStance,thoughtTags,formatSpeechHtml} from './cues.js'
import {safe,changes,seatVote,profile,journal,watermark,logPanel,hall,hallTabs,setupPanel,balance,validText,report,ceremony,finalDelay,museum,
  heading,livePanel,cloudSession,healthLamps,sessionPanel,sharePanel,replayCards,seriesPanel,reviewSection,mountMemory} from './panels.js'

const $=selector=>document.querySelector(selector)
const stage=$('#stage'),sheet=$('#sheet'),voice=$('#voice'),human=$('#human'),bar=$('#bar')
const query=new URLSearchParams(location.search)
const dock=$('#dock'),dots=$('#parts'),popover=$('#popover')
let speed=1,steps=[],scrubbing=false
let clip,playRequest=0,nightEntry=false
const authorized=()=>!!admin && !stream && (!cloud || cloud.unlocked) || !!cloud?.demo
const humanGame=(f=frame)=>!!(f?.human || f?.seat || director?.hasHuman || liveStream && state.human)
const canUpgrade=()=>authorized() && !humanGame()
const observing=(f=frame)=>!stream && (!cloud || authorized()) && god && !!f?.observer && !humanGame(f)
const sound=soundStage(voice)
const prefs=loadPrefs()
function prefer(patch) {
  Object.assign(prefs,patch)
  savePrefs(patch)
}
sound.setVoiceVolume(prefs.voiceVolume)
sound.setBgmVolume(prefs.bgmVolume)
sound.setEffectsVolume(prefs.effectsVolume)
sound.muteVoice(prefs.voiceMuted)
sound.muteBgm(prefs.bgmMuted)
sound.muteEffects(prefs.effectsMuted)
stage.classList.toggle('bright-board',prefs.brightBoard)
stage.dataset.speechMode=prefs.speechMode
stage.dataset.speechScale=prefs.speechScale
const cloud=await detectCloud(query)
let {admin,stream,csrfToken}=cloud?{}:await entryMode(query)
const publicLive=()=>cloud && !admin && !director
let lake,sessionEpoch=0,remotePaused=false,seatCount=7,connection=''
const drafts=new Map()
const unlockBar=$('#unlock')
const broadcast={pace:'manual',voiceMode:'deferred',memory:true}
let liveStream,state={status:'idle',links:{}},shareOrigin=cloud?'':location.origin
const pendingLive=[]
const liveDirectorFrames=[]
let stateVersion=0,refreshing,changing=false,probing=false,checking=false,loading,upgrading,archiveVersion=0
let playingBeforeHall=false
const probes={}
const liveAuto=()=>state.pace?.mode==='auto' && !state.pace.paused && state.status==='running'
const canJoin=()=>!!liveStream && state.blindStart && state.canTakeover
let director,frame,view,god=true,privateSeat=false,panel='',send,turnDraft
let draft,perspective,assigned=0,noticeTimer,tab=0,inspected=0,selected
let logDay,timelineFilter='all'
const graphFilters=new Set()
let auto=false,timer,due=0,remaining=0,part=0,parts=[],paused=false
const btn=name=>$('#bar [data-do="'+name+'"],#popover [data-do="'+name+'"]')
const inHall=name=>hallTabs.some(([key])=>key===name)
function showSettings(open) {
  popover.hidden=!open
  btn('settings').setAttribute('aria-expanded',open)
}
document.addEventListener('pointerdown',e=>{
  if (!popover.hidden && !e.target.closest('#popover,[data-do=settings]')) showSettings(false)
})
for(const b of bar.querySelectorAll('button')) b.innerHTML=icon(b.dataset.do==='thoughts'?'密录':b.dataset.do)+b.textContent
function notice(message,ruling=false) {
  $('#notice').classList.toggle('ruling',ruling)
  $('#notice').textContent=message
  $('#notice').classList.add('show')
  clearTimeout(noticeTimer)
  noticeTimer=setTimeout(()=>$('#notice').classList.remove('show'),2500)
}
document.addEventListener('pointerdown',sound.unlock)

export {pages}
const soundRibbon='<i class="ribbon" aria-hidden="true">'+Array.from({length:23},(_,i)=>
  '<i style="height:'+(18+Math.round(80*Math.sin(i*.68)**2*Math.sin(i*Math.PI/22)))+'%;animation-delay:-'+i*.14+'s"></i>').join('')+'</i>'
const surface=$('#surface'),below=$('#below')
function fitCaption(line) {
  const text=line.textContent.replaceAll('\n','')
  line.textContent=text
  line.style.fontSize='1rem'
  const rem=parseFloat(getComputedStyle(document.documentElement).fontSize)
  const room=surface.getBoundingClientRect().right-$('#summary').getBoundingClientRect().right
  const available=Math.min(parseFloat(getComputedStyle(surface).maxWidth)/rem,room/rem-.38)-.08
  // 直接量正文的等宽数字、标点与正字距，不按汉字个数估算净宽。
  const range=document.createRange()
  range.selectNodeContents(line)
  const {lines,size}=captionLayout(text,available,prefix=>{
    range.setEnd(line.firstChild,prefix.length)
    return range.getBoundingClientRect().width/rem
  })
  line.parentElement.classList.toggle('two-lines',lines.length===2)
  line.parentElement.classList.toggle('three-lines',lines.length===3)
  line.style.fontSize=size+'rem'
  line.textContent=lines.join('\n')
}
if (typeof ResizeObserver!=='undefined') {
  const resize=new ResizeObserver(()=>{
    const line=surface.querySelector('.caption:not(.past) p')
    if (line) fitCaption(line)
  })
  resize.observe(stage)
  resize.observe($('#summary'))
}
function caption(box,eyebrow,text) {
  if (!text) {box.replaceChildren();return}
  const old=box.querySelector('.caption:not(.past)')
  if (old) {
    old.inert=true
    old.classList.add('past')
    old.addEventListener('animationend',()=>old.remove(),{once:true})
  }
  const part=document.createElement('div')
  part.className='caption'
  part.innerHTML='<h2><span>'+safe(eyebrow)+'</span>'+soundRibbon+'</h2><p></p>'
  const head=part.querySelector('h2')
  head.append(dots)
  const label=view.audio?'重听发言':'重播本幕'
  head.insertAdjacentHTML('beforeend',`<button data-do="replay" title="${label}" aria-label="${label}">${icon('replay')}</button>`)
  if (view.thinking?.seats.length)
    head.insertAdjacentHTML('beforeend','<span class="thinking">'+safe(view.thinking.label)+'（不限时）</span>')
  const line=part.querySelector('p')
  line.textContent=text.replace(/[\r\n\t]/g,' ')
  line.tabIndex=0
  line.setAttribute('role','button')
  box.append(part)
  fitCaption(line)
}
let segments=[],manualThought=false
const lengthOf=text=>Array.from(text || '').length
const longLine=text=>lengthOf(text)>36 || /[\r\n]/.test(text)

function cueTime(i) {
  const {cue,fraction}=segments[i]
  const start=view.cues[cue][0]
  const end=view.cues[cue+1]?.[0] ?? voice.duration
  return fraction?start+(end-start)*fraction:start
}
function partControls() {
  dots.classList.toggle('meter',parts.length>5)
  dots.innerHTML=parts.length>5?
    '<button data-step="-1" aria-label="上一句">‹</button><input aria-label="跳转分句" type="range" min="1" max="'+parts.length+'">'+
    '<output></output><button data-step="1" aria-label="下一句">›</button>':
    parts.length>1?parts.map((_,i)=>'<button data-part="'+i+'" aria-label="回看第 '+(i+1)+' 句"></button>').join(''):''
}
function progress(current) {
  if (dots.classList.contains('meter')) {
    const input=dots.querySelector('input')
    input.value=current+1
    input.style.setProperty('--read',current*100/(parts.length-1)+'%')
    dots.querySelector('output').textContent=(current+1)+' / '+parts.length+' 句'
    dots.firstElementChild.disabled=current===0
    dots.lastElementChild.disabled=current===parts.length-1
  } else for (const [i,b] of [...dots.children].entries()) b.setAttribute('aria-current',i===current)
}
function buildPrompt() {
  const {phase,speaker,config,audio}=view
  const card=prefs.speechMode==='card'
  const seal=phase==='night'?'仅导演':{last:'遗言',pk:'平票',focus:'对质',campaign:'竞选'}[phase] || (speaker?'公开':'公告')
  const model=speaker?modelFull(config.seats[speaker-1].model):''
  const role=observing() && view.identities?.[speaker]
  const who=view.dialogue?(view.dialogue.length===1?'孤狼密谋':'狼队密谋'):speaker?
    '<b class="coin">'+safe(speaker)+'号</b><b class="speaker" title="'+safe(model)+'">'+safe(model)+'</b>'+
    (role?'<span class="identity">'+icon(role)+safe(role)+'</span>':''):''
  const claims=speaker?extractStance(view.line,view):[]
  const marks=claims.length?'<span class="claims">口述'+claims.map(c=>'<em>'+safe(c)+'</em>').join('')+'</span>':''
  const replay=audio?'重听发言':'重播本幕'
  const roll=card?'':'<div class="lines">'+parts.map((s,i)=>'<button data-part="'+i+'"><span>'+formatSpeechHtml(s)+'</span></button>').join('')+'</div>'
  surface.classList.add('prompter')
  surface.removeAttribute('title')
  const when='第 '+safe(view.day)+(phase==='night'?' 夜':' 天')+' · '+seal
  surface.innerHTML='<div class="speech-roll"><header>'+who+'<strong>'+when+'</strong>'+soundRibbon+marks+
    '<button class="change-mode" data-speech-mode="'+(card?'roll':'card')+'">'+(card?'提词卷':'全文')+'</button>'+
    (card?'':'<button data-do="transcript" aria-expanded="false" title="展开或收起全文">展开</button>')+
    '<button data-do="replay" aria-label="'+replay+'" title="'+replay+'">'+icon('replay')+(audio?'重听':'重播')+'</button></header>'+roll+
    '<div class="transcript"'+(card?'':' hidden')+'>'+parts.map((s,i)=>'<span role="button" tabindex="0" data-part="'+i+'">'+formatSpeechHtml(s)+'</span>').join('')+'</div></div>'
  for (const node of surface.querySelectorAll('.lines button')) {
    const count=lengthOf(node.textContent)
    node.style.setProperty('--focus',Math.min(.43,10.8/count)+'rem')
    node.style.setProperty('--limit',(count>26?10.6:10.8)/count+'rem')
    node.classList.toggle('dense',count>26)
  }
  surface.firstChild.append(dots)
}
function focusLine(current) {
  const lines=surface.querySelector('.lines')
  const all=surface.querySelector('.transcript')
  const slot=parts.length<=2?(parts.length-1)/2:Math.min(Math.max(current,1),parts.length-2)
  if (lines) for (const [i,node] of [...lines.children].entries()) {
    node.inert=i<slot-1 || i>slot+1
    node.style.setProperty('--row',i-slot)
    node.classList.toggle('before',i<current)
    node.setAttribute('aria-current',i===current)
  }
  all.querySelector('[aria-current=true]')?.removeAttribute('aria-current')
  all.children[current].setAttribute('aria-current',true)
  if (!all.hidden) centerLine(all,current)
}
function centerLine(all,index) {
  const line=all.children[index]
  const top=line.offsetTop
  if (top<all.scrollTop || top+line.offsetHeight>all.scrollTop+all.clientHeight)
    all.scrollTo({top:top+(line.offsetHeight-all.clientHeight)/2,behavior:'smooth'})
}
function changeReading(patch) {
  if (surface.matches('.expanded') && patch.speechMode==='card') toggleRoll(surface)
  prefer(patch)
  stage.dataset.speechMode=prefs.speechMode
  stage.dataset.speechScale=prefs.speechScale
  if (surface.matches('.prompter')) {
    if (patch.speechMode) buildPrompt()
    focusLine(part)
  }
  controls()
}
function publicLine(text,index=0) {
  const current=Math.max(0,index)
  if (index>=0 && (parts.length>1 || /[\r\n]/.test(view.line) || view.speaker && isSpeech(view.phase))) {
    if (!surface.classList.contains('prompter')) buildPrompt()
    focusLine(current)
  } else {
    const eyebrow=view.phase==='night' && view.speaker?'仅导演':view.speaker?'公开':'公告'
    caption(surface,eyebrow,text)
  }
  progress(current)
  lake?.cue(segments[index]?.cue ?? index,text,reading()/1000)
  const mind=below.querySelector('.mind')
  if (mind && !manualThought && parts.length>1) {
    const height=parseFloat(getComputedStyle(mind).lineHeight)
    const steps=(mind.scrollHeight-mind.clientHeight)/height
    mind.scrollTo({top:height*Math.round(steps*current/(parts.length-1)),behavior:'smooth'})
  }
}

const decisionTitles={vote:'放逐投票',revote:'平票复票',elect:'警长投票',run:'竞选报名',stay:'留选退水',knife:'狼队落刀'}
const expandThought='<button data-do="thought" aria-expanded="false">全思</button>'
function innerVoice(f) {
  const x=lake?.reflectionX ?? layout(f.config.n)[(f.reflectionSeat || f.speaker)-1] ?? 0
  below.replaceChildren()
  below.className=x>960?'left':''
  below.style.removeProperty('--space')
  manualThought=false
  if (!observing() || !f.identities) return
  if (f.dialogue) {
    below.classList.add('pack')
    below.innerHTML='<div class="wolf-lines" tabindex="0">'+f.dialogue.map(({id,text})=>
      '<div><header><b class="coin">'+safe(id)+'号</b>'+icon('狼人')+safe(modelFull(f.config.seats[id-1].model))+
      '</header><span>'+formatSpeechHtml(text)+'</span></div>').join('')+'</div>'
  } else if (prefs.showThoughts && f.decisionNotes?.length) {
    const title=decisionTitles[f.decisionKind] || '决策'
    const detail=f.detail?'<div class="decision-detail">'+safe(f.detail)+'</div>':''
    const matrix=f.phase==='reveal'?'<button data-do="matrix">'+icon('亮票')+'查看完整票型</button>':''
    below.className='fold decisions'
    below.innerHTML='<header>'+title+'依据 · 仅导演'+matrix+expandThought+'</header>'+
      '<div class="decision-grid" tabindex="0">'+detail+f.decisionNotes.map(t=>decisionItem(f,t)).join('')+'</div>'
  } else if (prefs.showThoughts && (f.quote || f.detail)) {
    below.classList.add('fold')
    // 为主倒影留下锚点两侧的瓶身、狼首与枪管，中央席位相应收窄卷面。
    below.style.setProperty('--space',(Math.max(x,1920-x)-265)/100+'rem')
    const id=f.phase==='transfer'?f.source:f.reflectionSeat,role=f.identities[id]
    const stamp=role?'<b>'+icon(role)+safe(id)+'号 '+safe(role)+'</b>':''
    below.innerHTML='<header>心声 · 仅导演'+stamp+mindBadges({action:f.action,tags:thoughtTags(f)})+expandThought+'</header>'+
      '<div class="mind" tabindex="0">'+safe(f.quote || '')+(f.detail?'<small>'+safe(f.detail)+'</small>':'')+'</div>'
    const mind=below.querySelector('.mind')
    const fade=()=>below.classList.toggle('more',mind.scrollTop+mind.clientHeight<mind.scrollHeight-2)
    mind.onscroll=fade
    mind.onwheel=mind.onpointerdown=()=>{manualThought=true}
    fade()
  }
}

// 展卷只留住本幕，不触碰媒体时钟。合上最后一卷时再放行已经读完的幕。
const expanded=()=>surface.matches('.expanded') || below.matches('.expanded')
function toggleRoll(box) {
  const button=box.querySelector('[aria-expanded]')
  if (!button || panel && !box.matches('.expanded')) return
  const open=box.classList.toggle('expanded')
  button.setAttribute('aria-expanded',open)
  button.textContent=open?'收起':box===surface?'展开':'全思'
  if (box===surface) {
    const all=surface.querySelector('.transcript')
    all.hidden=!open
    surface.querySelector('.lines').hidden=open
    if (open) centerLine(all,part)
    $('#summary').inert=open
  } else {
    manualThought=true
    below.querySelector('.mind')?.onscroll()
  }
  if (!expanded() && auto && !due && !paused && (!clip || clip.failed || voice.ended)) schedule(320)
}
const switches=(name,value)=>{
  for (const button of stage.querySelectorAll('[data-do="'+name+'"]')) button.setAttribute('aria-checked',value)
}
function volumeDisplay(input) {
  const value=Math.round(sound[input.dataset.vol+'Volume']*100)
  input.value=value
  input.style.setProperty('--level',value+'%')
  input.nextElementSibling.textContent=value+'%'
}
function updateTransport() {
  dock.hidden=!frame || !director || !prefs.pinTransport || !!panel || bar.hidden
  stage.classList.toggle('docked',!dock.hidden)
  if (dock.hidden) dock.replaceChildren()
  else if (!dock.childElementCount) dock.innerHTML=transport()
  if (stream) return
  for (const b of stage.querySelectorAll('[data-speed]')) b.setAttribute('aria-pressed',+b.dataset.speed===speed)
  if (!director || !frame) return
  const observer=observing()
  steps=replaySteps(director,observer,prefs)
  switches('pin',prefs.pinTransport)
  switches('skipWait',prefs.skipWait)
  switches('skipPass',prefs.skipPass)
  const jump=popover.querySelector('[data-do=jumpEnd]')
  if (jump) jump.disabled=!steps.some(step=>step.mark==='终局')
  if (dock.hidden) return
  const current=steps.findLastIndex(step=>step.index<=director.index)+1
  updateReplayTransport(dock,{director,observer,current,steps,auto})
  dock.querySelector('[data-do=playReplay]').disabled=btn('auto').disabled
}
function filterReplay(name) {
  prefer({[name]:!prefs[name]})
  updateTransport()
  const step=steps[nearestStep(steps,director.index)]
  if (step.index===director.index) return
  const frozen=paused
  render(director.seek(step.index),auto)
  if (frozen) pause()
}
function controls() {
  const playing=liveStream?liveAuto():auto
  const mode=director?'replay':publicLive()?'public':'live'
  if (popover.dataset.mode!==mode) {
    popover.dataset.mode=mode
    popover.innerHTML=settings(stream || publicLive(),!director)
  }
  btn('logout').hidden=!admin
  if (cloud) btn('logout').textContent='已解锁遥控 · 锁定退出'
  for (const name of ['auto','back','next','view','log']) btn(name).hidden=!frame || !!(stream || publicLive()) && ['auto','back','next'].includes(name)
  btn('setup').hidden=!!stream && !!frame
  btn('replay').disabled=!frame
  switches('voice',!voice.muted)
  switches('bgm',!sound.bgmMuted)
  switches('effects',!sound.effectsMuted)
  switches('bright',prefs.brightBoard)
  for (const input of popover.querySelectorAll('[data-vol]')) volumeDisplay(input)
  for (const b of popover.querySelectorAll('[data-speech-mode],[data-speech-scale]'))
    b.setAttribute('aria-pressed',b.dataset.speechMode===prefs.speechMode || b.dataset.speechScale===prefs.speechScale)
  const reason=locks(humanGame()?{human:true,seat:frame?.seat}:frame || {},god,stream || !authorized(),canUpgrade())
  for (const [name,enabled,title] of [['reflection',prefs.showReflections,'身份倒影'],['thoughts',prefs.showThoughts,'导演心声']]) {
    for (const b of stage.querySelectorAll('[data-do="'+name+'"]')) {
      b.hidden=!frame && bar.contains(b)
      lock(b,frame?reason[name]:'请先进入导演透视',title)
      b.setAttribute('aria-checked',observing() && enabled && !reason[name])
    }
  }
  if (!frame) return updateTransport()
  btn('auto').innerHTML=icon(playing?'pause':'auto')+(playing?'暂停':'自动演播')
  btn('auto').classList.toggle('playing',playing)
  const label=frame.seat?(privateSeat?'本席私屏':'共屏 · 进入私屏'):humanGame()?'真人共屏':observing()?'上帝透视':'学生盲猜'
  btn('view').innerHTML=icon(reason.view?'锁定':'view')+label
  lock(btn('view'),reason.view,frame.seat?'共屏与本席私屏切换':god?'切换到学生盲猜':'切换到上帝透视')
  const blocked=frame.seat?.turn?'请先在本席私屏定案，再重播本幕':''
  lock(btn('replay'),blocked,'重播本幕')
  const replay=$('#surface > :not(.past) [data-do=replay]')
  if (replay) lock(replay,blocked,replay.getAttribute('aria-label'))
  const blockedLive=liveStream && (state.status!=='running' || !!state.fault || frame.game!==state.game)
  if (liveStream && view.result && $('#review-status')) {
    const pending=state.status==='running'
    $('#report [data-do=restart]').disabled=pending
    if (!view.postgame?.length) $('#review-status').textContent=pending?'正在整理赛后复盘…':'逐轮存活与减员'
  }
  btn('next').disabled=!!stream || !!frame.seat?.turn || !!view.result || !!blockedLive
  btn('back').disabled=!!stream || !director || director.index===0
  lock(btn('back'),liveStream?'直播不可回退，终局后可在录像馆回看':'','上一步')
  btn('auto').disabled=!!stream || !!frame.seat?.turn || !!view.result || !!blockedLive
  updateTransport()
}
function clearVoice() {
  playRequest++
  cancelAnimationFrame(voiceFrame)
  unlockBar.hidden=true
  voice.pause()
  if (clip) {
    clip.controller.abort()
    voice.removeAttribute('src')
    voice.load()
    if (clip.url) URL.revokeObjectURL(clip.url)
    const review=clip.review
    clip=null
    if (review) reviewButtons()
  }
}
function stop() {
  clearTimeout(timer)
  clearVoice()
  sound.stop()
  due=remaining=0
  freeze(false)
}
function freeze(value) {
  paused=value
  lake?.pause(value)
  stage.classList.toggle('paused',value)
}
function pause() {
  auto=false
  playRequest++
  if (!paused && due) remaining=Math.max(1,(due-performance.now())*speed)
  freeze(true)
  clearTimeout(timer)
  due=0
  voice.pause()
  sound.stop()
  controls()
}
function resumeStage() {
  freeze(false)
  if (!view) return
  sound.play(view,speed,lake?.age)
  const playable=clip && !clip.failed && (!voice.ended || clip.position!==null)
  if (playable) playVoice()
  if (remaining) schedule(remaining)
  else if (!playable && auto) schedule(voice.ended?760:reading())
}
function syncPace(pace) {
  const changed=remotePaused!==pace.paused
  remotePaused=pace.paused
  changeSpeed(pace.speed)
  if (!changed || !view || paused===remotePaused) return
  if (remotePaused) pause()
  else resumeStage()
}
function schedule(ms) {
  clearTimeout(timer)
  if (paused) {remaining=ms;return}
  remaining=0
  ms/=speed
  due=performance.now()+ms
  timer=setTimeout(()=>{
    due=0
    if (paused) return
    if ((!view.audio || clip?.failed) && part+1<parts.length) {
      part++
      publicLine(parts[part],part)
      schedule(reading())
    } else if (auto && director && !(clip && !clip.failed && !voice.ended) && !expanded()) advance(1)
  },ms)
}
function reading() {
  return readingMs(view)*(parts[part]?.length || 1)/(view.line?.length || 1)
}
// 翻牌、亮票和帷幕与本幕共用倍速，控制条及抽屉的动画始终按实时运行。
function syncAnimations() {
  for (const anim of stage.getAnimations({subtree:true})) {
    if (anim.effect.target.closest('#seats,#scores,#report,#curtain') || anim.animationName==='float-in' && anim.effect.target.matches('#surface,#summary'))
      anim.updatePlaybackRate(speed)
  }
}
function changeSpeed(value) {
  if (speed===value) return
  const left=due?Math.max(1,(due-performance.now())*speed):0
  speed=value
  const age=lake?.changeRate(speed)
  syncAnimations()
  if (view && !paused && !panel) sound.play(view,speed,age)
  voice.playbackRate=speed
  if (left) schedule(left)
  updateTransport()
}
// 静态服务器可能不支持范围请求。整段短录音在本地建立可寻址的媒体源。
function prepareVoice(path,judge=false,review) {
  const epoch=sessionEpoch
  const next={path,controller:new AbortController(),position:0,judge,review}
  clip=next
  if (view.dialogue && view.cues) {
    // 密谋按狼队轮序合成，逐席用原话分配连续的媒体分句。
    const lines=below.querySelector('.wolf-lines')
    lines.onwheel=lines.onpointerdown=()=>{manualThought=true}
    let start=0
    next.dialogue=view.dialogue.map(({text},i)=>{
      const time=view.cues[start]?.[0] ?? Infinity
      let left=text.replace(/\s/g,'').length
      const limit=view.cues.length-(view.dialogue.length-i-1)
      do {
        left-=view.cues[start++]?.[1].replace(/\s/g,'').length || 0
      } while (left>0 && start<limit)
      return time
    })
  }
  async function loadClip() {
    const {signal}=next.controller
    if (director) return replayAudio(director,path,frame,observing(),signal)
    if (cloud && path.startsWith('/voice/')) {
      if (path===frame.observer?.audio && !observing()) return
      return mappedAudio(frame,path,signal)
    }
    let source=path
    if (path===frame.observer?.audio) {
      if (!observing() || !/^\/voice\/[\w-]+\/d-\d+-0\.wav$/.test(path) || path.split('/')[2]!==frame.game) return
      const key=new URL(liveStream.url,location.href).searchParams.get('s')
      source=path+'?s='+encodeURIComponent(key)
    }
    const response=await fetchAsset(source,signal)
    if (response.ok) return response.blob()
  }
  next.ready=loadClip().then(blob=>{
    if (epoch!==sessionEpoch || next!==clip || !blob?.size) return
    voice.src=next.url=URL.createObjectURL(blob)
    voice.playbackRate=speed
  }).catch(()=>null)
}
function unlockPrompt(show) {
  if (show) {
    unlockBar.classList.remove('fading')
    unlockBar.hidden=false
  } else if (!unlockBar.hidden) {
    unlockBar.classList.add('fading')
    unlockBar.ontransitionend=()=>{
      if (unlockBar.classList.contains('fading')) unlockBar.hidden=true
    }
  }
}
async function playVoice() {
  if (clip.review?clip.review.paused:paused) return
  const request=++playRequest,epoch=sessionEpoch
  await clip.ready
  if (epoch!==sessionEpoch || request!==playRequest) return
  try {
    if (!clip.url) throw Error('录音未送达')
    if (clip.position!==null) voice.currentTime=clip.position
    clip.position=null
    voice.playbackRate=speed
    await voice.play()
    if (request===playRequest) unlockPrompt(false)
  } catch (e) {
    if (epoch!==sessionEpoch || request!==playRequest) return
    if (e.name==='NotAllowedError') {
      clip.position=0
      unlockPrompt(true)
      return drainLive()
    }
    failedVoice()
  }
}
function failedVoice() {
  if (!clip || clip.failed) return
  clip.failed=true
  clip.dialogue=null
  unlockPrompt(false)
  notice('录音未能播放，已切回原文')
  if (clip.review) return finishReview()
  surface.replaceChildren()
  surface.className=''
  setScript({...view,audio:null,cues:null})
  schedule(reading())
  drainLive()
}
voice.addEventListener('error',()=>{
  if (clip?.url && voice.currentSrc===clip.url && voice.error) failedVoice()
})
// 复盘沿用舞台主音源、离线缓存与撤权清场流程。连播只按媒体结束事件前进。
function reviewButtons() {
  const review=clip?.review
  for (const b of document.querySelectorAll('#postgame [data-review]')) {
    const all=b.dataset.review==='all'
    const current=review && (all?review.all:review.id===+b.dataset.review)
    const playing=!!current && !review.paused
    b.setAttribute('aria-pressed',playing)
    const label=playing?(all?'暂停连播':'暂停'):current?(all?'继续连播':'继续播放'):
      all?'按顺序连续播报全员赛后复盘':'播放原声'
    b.innerHTML=icon(playing?'pause':'auto')+label
    b.closest('article')?.classList.toggle('listening',!!current)
  }
}
function startReview(item,all) {
  clearVoice()
  if (!item) return
  if (voice.muted) {sound.muteVoice(false);prefer({voiceMuted:false});controls()}
  prepareVoice(item.audio,false,{id:item.id,all,paused:false})
  reviewButtons()
  if (all) $('#postgame .listening')?.scrollIntoView({block:'nearest',behavior:'smooth'})
  playVoice()
}
function recordings() {
  return view.postgame.filter(item=>item.audio==='/voice/'+view.game+'/p-'+item.id+'.wav').toSorted((a,b)=>a.id-b.id)
}
function finishReview() {
  const {id,all}=clip.review
  startReview(all && recordings().find(item=>item.id>id),all)
}
function toggleReview(key) {
  if (panel || view?.phase!=='end' || !view.postgame) return
  const all=key==='all',current=clip?.review
  if (current && (all?current.all:current.id===+key)) {
    current.paused=!current.paused
    if (current.paused) {
      playRequest++
      voice.pause()
      unlockPrompt(false)
    } else playVoice()
    return reviewButtons()
  }
  const list=recordings()
  startReview(all?list[0]:list.find(item=>item.id===+key),all)
}
function toggleAuto() {
  if (btn('auto').disabled || panel) return
  if (liveStream) return command(liveAuto()?'pause':'auto')
  if (auto) return pause()
  auto=true
  controls()
  if (paused) resumeStage()
  else if (clip && !voice.ended && !clip.failed) playVoice()
  else render(frame,true)
}
function sync() {
  if (clip?.review || voice.paused || !view?.cues || clip?.failed || paused) return
  const level=sound.level()
  if (level!==null) surface.style.setProperty('--volume',.45+Math.min(1,level))
  if (clip.dialogue) {
    const row=clip.dialogue.findLastIndex(time=>time<=voice.currentTime)
    if (row!==clip.row) {
      clip.row=row
      const lines=below.querySelector('.wolf-lines')
      for (const [i,node] of [...lines.children].entries()) node.setAttribute('aria-current',i===row)
      if (!manualThought && row>=0) lines.children[row].scrollIntoView({block:'nearest',behavior:'smooth'})
    }
  }
  const index=segments.findLastIndex((_,i)=>cueTime(i)<=voice.currentTime)
  if (index>=0 && index!==part) {
    part=index
    publicLine(parts[index],index)
  }
}
// 语音进度以媒体时钟为准，避免低频 timeupdate 事件延迟换句。
let voiceFrame
function followVoice() {
  if (voice.paused) return
  sync()
  voiceFrame=requestAnimationFrame(followVoice)
}
voice.addEventListener('playing',()=>{
  cancelAnimationFrame(voiceFrame)
  followVoice()
})
voice.addEventListener('ended',()=>{
  if (!clip || !voice.ended || voice.currentSrc!==clip.url) return
  if (clip.review) return finishReview()
  if (paused) return
  if (stream || liveStream) return drainLive()
  if (due) return
  if (auto) schedule(Math.max(clip.judge?320:760,readingMs(view)-Math.max(voice.currentTime,lake?.age || 0)*1000))
})
function seekPart(i) {
  if (panel || !parts[i]) return
  if (paused) freeze(false)
  clearTimeout(timer)
  remaining=due=0
  part=i
  publicLine(parts[part],part)
  if (view.audio && !clip.failed) {
    clip.position=cueTime(i)
    if (Number.isFinite(clip.position)) playVoice()
    else {
      // 最后一条长录音需要先读到总时长，才能算出段内跳转位置。
      const pending=++playRequest
      voice.addEventListener('loadedmetadata',()=>{
        if (pending===playRequest) seekPart(i)
      },{once:true,signal:clip.controller.signal})
    }
  } else schedule(reading())
}
surface.onclick=e=>{
  if (panel || e.target.closest('#parts')) return
  const line=e.target.closest('[data-part]')
  if (line) seekPart(+line.dataset.part)
  else if (!surface.matches('.prompter') && !e.target.closest('button')) invoke('replay')
}
surface.onwheel=e=>{
  if (prefs.speechMode==='roll' && surface.matches('.prompter:not(.expanded)') && e.deltaY) toggleRoll(surface)
}
dots.onclick=e=>{
  const b=e.target.closest('button')
  if (b) seekPart(b.dataset.step?Math.max(0,part)+Number(b.dataset.step):Number(b.dataset.part))
}
dots.oninput=e=>seekPart(Number(e.target.value)-1)
surface.addEventListener('transitionend',e=>{
  if (e.propertyName==='--spread' && surface.matches('.expanded')) centerLine(surface.querySelector('.transcript'),part)
  if (e.propertyName==='font-size' && e.target.matches('.transcript') && !e.target.hidden) centerLine(e.target,part)
})
below.addEventListener('transitionend',()=>below.querySelector('.mind')?.onscroll())

function scriptStatus(f) {
  const script=$('#script')
  script.hidden=!!stream || f.phase==='setup'
  const fault=!!liveStream && !!state.fault
  let name='录像回放'
  if (liveStream) {
    name=f.result?'真实终局':state.pace?.paused?'直播 · 暂停':liveAuto()?'直播 · 自动':'直播 · 步进'
    if (fault) name=state.fault.retryable?'故障 · 重试':'故障停局'
  }
  script.classList.toggle('fault',fault)
  script.title=liveStream?(fault?state.fault.message+' · 进入联机演播台':'进入联机演播台'):'进入剧场大厅换局'
  script.innerHTML=icon(liveStream?'live':'recording')+f.config.n+'人 · '+name
}
function standings(f) {
  const results=f.phase==='waiting' || f.phase==='reveal' && f.fx!=='reveal'?[]:f.ballots || []
  const goal=validate(f.config).goal
  $('#chapter').innerHTML=(f.phase==='setup'?'':astrolabe(f.day,f.phase==='night',f.alive.length,f.config.n))+
    '<span class="goal">'+icon(goal)+goal+'</span>'+
    (f.quiet?'<strong>'+icon('空轮')+'空轮 '+f.quiet+'/2</strong>':'')+
    (f.potions && f.config.gods.includes('女巫')?'<span class="crystals">'+bottles(f.potions)+'</span>':'')
  scriptStatus(f)
  $('h1').style.removeProperty('font-size')
  $('h1').textContent=f.title.replace(/^第 \d+ [夜天] · /,'')
  if (f.clash) $('h1').textContent='同守同救 · 奶穿'
  if (f.inspectResult) $('h1').textContent='预言家 · '+f.inspectResult
  const seal=f.inspectResult || {clash:'奶穿',guard:'结界',save:'解药',poison:'毒药',
    shot:'猎人',badge:'警徽',transfer:'警徽',tear:'撕徽',plot:'狼人',knife:'狼人'}[f.fx]
  const emblem=seal || {pk:'改票',last:'遗言',campaign:'警徽',focus:'真人',waiting:'弃票',reveal:'改票',
    speak:'voice',night:'轮次',dawn:'bright'}[f.phase] || goal
  $('h1').insertAdjacentHTML('beforeend','<i class="brush"></i>'+icon(emblem))
  let html=''
  for (const b of results) {
    const prefix=results.length>1?(b.kind==='vote'?'初票　':'复票　'):''
    html+='<p class="'+(results.length>1 || Object.keys(b.totals).length>2?'compact':'')+'">'+prefix+safe(totals(b))+'</p>'
  }
  if (results.at(-1)?.changes?.length) html+='<p class="changes">'+icon('改票')+safe(changes(results.at(-1)))+'</p>'
  $('#scores').innerHTML=html
  $('#scores').classList.toggle('dense',results.length>1)
  const unit=parseFloat(getComputedStyle(document.documentElement).fontSize)/100
  const room=longLine(f.line || '') || f.cues?.length>1?684:874
  for (const line of [$('h1'),...$('#scores').children]) {
    if (line.scrollWidth>room*unit) line.style.fontSize=parseFloat(getComputedStyle(line).fontSize)*(room-9)/100/line.scrollWidth+'rem'
  }
  $('#order').innerHTML=f.phase==='speak'?(f.direction===1?'顺行':'逆行')+'　'+f.order.map(safe).join(' '+icon('next')):''
}

const actionName={刀:'落刀',守:'守护',验:'查验',投:'投给',毒:'毒杀',救:'救治',交徽:'交徽给',邀请:'邀约',开枪:'射击'}
function seats(f) {
  const xs=layout(f.config.n), n=xs.length
  const {exits,text}=publicTrail(f.history)
  const trail=$('#trail')
  trail.hidden=!text
  trail.innerHTML=text?icon('对话')+safe(text):''
  const holder=$('#seats'), options=f.seat?.turn?.choices || []
  const count=holder.childElementCount
  holder.classList.toggle('crowded',n>9)
  for (let i=count;i<n;i++) holder.append(document.createElement('button'))
  for (let i=count;i>n;i--) holder.lastElementChild.remove()
  xs.forEach((x,i)=>{
    const id=i+1,node=holder.children[i],alive=f.alive.includes(id),speaking=id===f.speaker
    const role=f.roles?.[id]
    const seat=f.config.seats[i],{total,tally,state}=seatVote(f,id)
    const legal=options.filter(c=>c.target===id)
    const tip=f.phase==='setup' && cloud?id+' 号 AI 席位':f.phase==='setup'?(assigned===id?'取消接管':'接管 '+id+' 号'):legal.length?'点击'+legal.map(c=>actionName[c.action]||c.action).join('或')+' '+id+' 号':
      options.some(c=>c.target)?'不可选 · 点击查看原因':'查看 '+id+' 号档案'
    node.type='button'
    node.dataset.id=id
    const exit=!alive && exits.get(id)
    const {vendor,model:modelName}=modelParts(seat.model)
    const sub=substituteLabel(f,id)
    const fullModel=modelFull(seat.model)+(sub?' · '+sub:'')
    node.setAttribute('aria-label',tip+' · '+fullModel+(total>0?' · '+total+' 票':'')+(f.badge===id?' · 警长':'')+(alive?'':' · '+(exit || '出局')))
    node.className=['seat',!alive?'gone':'',speaking || f.shot?.[0]===id?'speaking':'',legal.length?'legal':'',
      f.gone?.includes(id)?'dying':'',f.badge===id?'sheriff':''].join(' ')
    node.style.opacity=''
    const gap=Math.min(x-(xs[i-1]??0),(xs[i+1]??1920)-x)
    node.style.width=Math.min(222,gap*.99)/100+'rem'
    const space=Math.min(gap+18,(Math.min(x,1920-x)-52)*2)
    node.style.setProperty('--label',Math.min(56,space/(id>9?5:4))/100+'rem')
    const mark=f.shot?.[0]===id?id+'号开枪':speaking?id+'号'+(f.phase==='last'?'遗言':f.phase==='night'?'行动':'发言'):id
    const isHuman=(f.human || f.seat?.id)===id
    const status=(isHuman?icon('真人'):'')+(!alive?icon(f.phase==='last' && speaking?'遗言':'离场'):'')
    const delay=role?flipTime(f.finale.order.indexOf(id)):0
    const stamp=role?'':icon(f.identities?.[id] || (alive && !isHuman?'在场':''))
    const crown=f.badge===id?'<i title="警长">'+icon('冠')+'</i>':''
    const vendorTag=vendor?'<em class="vendor">'+safe(sub?'替补代打':vendor)+'</em>':''
    node.innerHTML='<b>'+mark+'</b>'+tally+'<span class="plate" title="'+safe(fullModel)+'">'+vendorTag+
      '<span class="model-line">'+stamp+'<span>'+modelLines(modelName)+'</span>'+crown+(status?'<small>'+status+'</small>':'')+'</span></span>'+
      (exit?'<span class="exit">'+safe(exit)+'</span>':'')+
      (role?'<span style="animation-delay:'+delay+'s" class="role '+(role==='狼人'?'wolf':role==='平民'?'':'god')+'">'+icon(role)+safe(role)+'</span>':state)+'<span class="tip">'+safe(tip)+'</span>'
  })
  // 按席间净宽缩放过长的模型名与附注，保留两端推镜余量。
  const plates=[...holder.querySelectorAll('.plate,.state,.role,.tip')]
  const unit=parseFloat(getComputedStyle(document.documentElement).fontSize)/100
  const sizes=plates.map(p=>[p.offsetWidth,parseFloat(getComputedStyle(p).fontSize)])
  plates.forEach((p,i)=>{
    const id=Number(p.closest('button').dataset.id),x=xs[id-1]
    const available=Math.min((xs[id]??Infinity)-x-12,x-(xs[id-2]??-Infinity)-12,
      (Math.min(x,1920-x)-(n>9?47:62))*2)
    const [width,size]=sizes[i]
    if (width<=available*unit) return
    p.style.maxWidth=available/100+'rem'
    if (p.matches('.plate')) p.classList.add('wrapped')
    else {
      p.style.fontSize=Math.max(18,size*(available-2)/width)/100+'rem'
      p.title=p.textContent
    }
  })
}
function visual(f,reset=false) {
  stage.classList.toggle('night',f.phase==='night')
  sound.setScene(sceneForFrame(f,panel))
  stage.classList.toggle('ending',!!f.result)
  stage.classList.toggle('blood',f.result==='狼人胜')
  stage.dataset.fx=f.fx || f.phase
  standings(f)
  seats(f)
  lake?.update(f,reset,$('#seats').children)
  $('#curtain').innerHTML=ceremony(f)
  $('#report').classList.remove('expanded')
  $('#report').innerHTML=report(f,stream,!!liveStream,cloud)
  $('#report').scrollTop=0
  $('#report').style.animationDelay=f.result?finalDelay(f):'0s'
  if (f.result) for (const a of $('#report').getAnimations()) a.startTime=document.timeline.currentTime
  if (speed!==1) syncAnimations()
}
function render(next,speak=false,reset=false) {
  // 直播暂停时仍可在本地重听本幕。下一张裁判快照继续遵循远端节奏。
  const replaying=frame===next && speak
  stop()
  $('#notice').classList.remove('show')
  $('#notice').textContent=''
  if (frame!==next) {
    const previous=director?director.frames[director.index-1]:frame
    nightEntry=next.phase==='night' && !next.observer?.fx && !next.seat?.turn &&
      (previous?.phase!=='night' || previous.game!==next.game || previous.day!==next.day)
  }
  frame=next
  stage.classList.remove('idle')
  seatCount=next.config.n
  if (connection==='connected') statusLine('')
  reconcileTurn(next)
  view=project(next,observing(),privateSeat)
  const f=view
  if (f.phase==='end') f.finale??={order:ids(f.config.n)}
  if (f.result || next.seat?.turn) auto=false
  if (reset && panel!=='setup') $('#seats').replaceChildren()
  $('#summary').inert=false
  if (reset || f.phase==='night' || surface.matches('.prompter')) surface.replaceChildren()
  surface.style.removeProperty('--volume')
  surface.className=f.audio?'audio':''
  if (panel!=='setup') visual(f,reset)
  innerVoice(f)
  surface.title=f.audio?'重播语音':'重播本幕'
  setScript(f)
  if (remotePaused && !replaying) freeze(true)
  if (!scrubbing && !paused) sound.play(f,speed,lake?.age)
  const judge=speak && !scrubbing && !voice.muted && judgeClip(f,nightEntry)
  if (f.audio || judge) {
    prepareVoice(f.audio || judge,!!judge)
    if (speak) playVoice()
    if (judge && parts.length>1) schedule(reading())
  } else {
    if (!scrubbing && (parts.length>1 || auto)) schedule(reading())
  }
  controls()
  renderHuman()
  if (next.seat?.turn && !privateSeat) notice('等待本席定案 · 请在独立设备进入私屏')
}
// 一次声纹续写可以包含几句短话。媒体锚点不变，句内跳读只细分相邻锚点之间的时间。
const sentences=new Intl.Segmenter('zh-CN',{granularity:'sentence'})
function readingSegments(f) {
  const script=speechScript(f)
  if (!isSpeech(f.phase)) return script
  return script.flatMap((entry,i)=>{
    const {text,cue,fraction=0}=entry
    const cuts=[...sentences.segment(text)].filter(s=>s.segment.trim()).map(s=>s.index)
    if (cuts.length<2) return entry
    cuts[0]=0
    const end=script[i+1]?.cue===cue && cue!==undefined?script[i+1].fraction:1
    return cuts.map((start,j)=>({text:text.slice(start,cuts[j+1]),cue,
      fraction:fraction+(end-fraction)*start/text.length}))
  })
}
function setScript(f,index=0) {
  segments=readingSegments(f)
  parts=segments.map(s=>s.text)
  part=Math.min(index,parts.length-1)
  partControls()
  publicLine(parts[part] || '',part)
}
function advance(by) {
  if (!director || panel) return
  const current=steps.findLastIndex(step=>step.index<=director.index)
  const step=steps[current+by]
  if (!step) return pause()
  render(director.seek(step.index),by>0)
}
function statusLine(message) {
  const box=$('#connection')
  box.hidden=!message
  box.querySelector('span').textContent=message
  box.querySelector('[data-do=idle]').hidden=message===unauthorized || !message
}
const unauthorized='未获导演授权 · 请使用本机启动器的一次性入口'
function drawIdle() {
  stage.classList.add('idle')
  stage.classList.remove('ending','night','blood')
  stage.dataset.fx='idle'
  const holder=$('#seats')
  holder.replaceChildren(...ids(seatCount).map(()=>document.createElement('button')))
  lake?.update({phase:'idle',config:preset(seatCount),alive:ids(seatCount)},true,holder.children)
  sound.setScene('idle')
}
// 同步撤去文字、音源、卷宗和画布。只有同一授权流内的本地视角切换可保留原始快照。
function clearProjection() {
  liveDirectorFrames.length=0
  frame=view=selected=turnDraft=null
  segments=parts=steps=[]
  stop()
  showSettings(false)
  closeSheet(true)
  layer(human,false,true)
  for (const node of [surface,below,dots,$('#report'),$('#curtain'),$('#chapter'),$('#script'),$('#trail'),
    $('h1'),$('#scores'),$('#order'),$('#notice'),dock]) node.replaceChildren()
  surface.className=below.className=''
  $('#script').removeAttribute('title')
  $('#script').classList.remove('fault')
  surface.removeAttribute('title')
  surface.style.removeProperty('--volume')
  $('#summary').inert=false
  $('#notice').classList.remove('show')
  $('#report').classList.remove('expanded')
  drawIdle()
}
function leaveStage() {
  sessionEpoch++
  pendingLive.length=0
  changing=false
  stateVersion++
  archiveVersion++
  loading?.abort()
  upgrading?.abort()
  loading=upgrading=null
  liveStream?.source.close()
  send?.close()
  director=liveStream=send=null
  auto=privateSeat=god=remotePaused=false
  drafts.clear()
  connection=''
  clearProjection()
  controls()
}
function enterIdle(message=admin || cloud?'':stream?'已退出观演，可重新连接本局':unauthorized) {
  leaveStage()
  bar.hidden=false
  $('#unfold').hidden=true
  statusLine(message)
}
async function mountArt() {
  const error=$('#art-error')
  error.hidden=true
  if (singleHtml()) {
    try {
      const {assets}=await cloud.loadAssets()
      registerAssets(assets)
      sound.syncScene()
      document.documentElement.style.setProperty('--lake-bg','url("'+assetUrl('assets/art/lake.webp')+'")')
    } catch (err) {
      error.firstChild.textContent='无法加载云端素材表 · '+(err.message.startsWith('静态素材')?err.message:'请检查网关地址和网络连接')
      error.hidden=false
      return
    }
  }
  // 直播可以在图片解码时接入，此时首幕的法官语音已经有了签名。
  drawLake(error)
}
async function drawLake(error) {
  try {
    lake=await mountLake($('#lake'),$('#mist'),sound.level)
    lake.changeRate(speed)
    if (panel==='setup') visual(draftView(),true)
    else if (view) lake.update(view,true,$('#seats').children)
    else drawIdle()
    lake.toggleReflections(prefs.showReflections)
    lake.pause(paused)
    enhanceFonts(cloud)
  } catch (err) {
    const tip=singleHtml()?'请检查网络并重新载入。':'请检查网络与本机素材。'
    error.firstChild.textContent='盐湖原画加载失败，'+tip+(err.message.startsWith('原画')?err.message:'')
    error.hidden=false
  }
}

// 退场可以被下一次打开取消。切换权限时先抹除旧文字，不让它参与退场。
function layer(node,open,clear=false) {
  const drawer=node.matches('.log,.profile,.journal')
  const edge={opacity:0,transform:drawer?'translateX(86px)':'translateY(34px)'}
  const visible={opacity:1,transform:'none'}
  const start=!open && node.motion?{opacity:getComputedStyle(node).opacity,transform:getComputedStyle(node).transform}:visible
  if (node.motion) node.motion.cancel()
  node.inert=!open
  if (!open && (clear || node.hidden)) {
    node.hidden=true
    node.replaceChildren()
    return
  }
  node.hidden=false
  const motion=node.animate(open?[edge,visible]:[start,edge],{
    duration:open?390:265,easing:open?'cubic-bezier(.16,.7,.2,1)':'cubic-bezier(.45,0,.8,.45)'
  })
  node.motion=motion
  motion.onfinish=()=>{
    if (motion!==node.motion) return
    node.motion=null
    if (!open) {node.hidden=true;node.replaceChildren()}
  }
}
function closeSheet(clear=false) {
  if (!panel && !clear) return
  const setupOpen=panel==='setup'
  if (inHall(panel)) btn('setup').setAttribute('aria-expanded',false)
  if (panel) sound.touch()
  panel=''
  playingBeforeHall=false
  layer(sheet,false,clear)
  stage.classList.remove('setup','overlay')
  if (setupOpen && !clear) {
    if (view) visual(view,true)
    else drawIdle()
    lake?.pause(paused)
  }
  updateTransport()
}
const draftView=()=>({title:'组局 · '+draft.n+' 人',config:draft,phase:'setup',alive:ids(draft.n),human:assigned})
function setupOptions() {
  const open=$('.rule-preview')?.open
  const body=$('#hall-body')
  const top=body.scrollTop
  body.innerHTML=setupPanel(draft,assigned,perspective,admin?{...broadcast,remote:!!cloud}:null)
  if (open) $('.rule-preview').open=true
  body.scrollTop=top
}
function setup() {
  lake?.pause(false)
  stage.classList.add('setup')
  visual(draftView())
  setupOptions()
}
// 旧直播只缓存已经演到的暗幕和结算幕。排队等待原声收尾的快照不参与回溯。
function rememberNight(f) {
  if (!observing(f) || privateSeat) {
    liveDirectorFrames.length=0
    return
  }
  // 带逐夜快照的旧版只缺刀票，保留落刀幕供卷宗补读。
  if (f.observer.nights) {
    const {fx,pack,target,detail}=f.observer
    if (fx==='knife' && !f.observer.nights.at(-1)?.knifeVotes)
      liveDirectorFrames.push({game:f.game,day:f.day,phase:f.phase,observer:{fx,pack,target,detail}})
    return
  }
  if (['night','dawn','end'].includes(f.phase)) {
    const {game,day,phase,observer,gone,finale}=f
    liveDirectorFrames.push({game,day,phase,observer,gone,finale})
  }
}
function logView() {
  if (!observing() || !view.identities) return project(frame,false,privateSeat)
  if (view.nights?.every(n=>n.knife==null || n.knifeVotes)) return view
  const nights=director?collectDirectorNights(director.frames,director.index):
    collectDirectorNights(view.nights?[...liveDirectorFrames,frame]:liveDirectorFrames)
  return {...view,nights}
}
function filterGraph() {
  const active=[]
  for (const button of sheet.querySelectorAll('[data-filter]')) {
    const key=button.dataset.filter,on=graphFilters.has(key)
    button.setAttribute('aria-pressed',on)
    if (on) active.push(key==='vote'?'.vote,.revote':'.'+key)
  }
  const match=active.join(',') || ':not(.skill)'
  for (const arc of sheet.querySelectorAll('.flow')) arc.classList.toggle('filtered',!arc.matches(match))
}
function filterThoughts(group) {
  for (const button of sheet.querySelectorAll('[data-thought-filter]'))
    button.setAttribute('aria-pressed',button.dataset.thoughtFilter===group)
  for (const article of sheet.querySelectorAll('[data-thought-group]'))
    article.hidden=group!=='all' && article.dataset.thoughtGroup!==group
}
function refreshPanel(keep=false) {
  if (panel==='log') {
    const top=keep?$('#scroll').scrollTop:0
    const plots=keep?[...sheet.querySelectorAll('[data-night]:has(.wolf-plots[open])')].map(n=>n.dataset.night):[]
    if (!view.identities && tab===3) tab=1
    sheet.innerHTML=logPanel(logView(),tab,timelineFilter,logDay)
    if (tab===1) filterGraph()
    if (keep) {
      $('#scroll').classList.add('refresh')
      for (const fold of sheet.querySelectorAll('.wolf-plots')) {
        if (plots.includes(fold.closest('[data-night]').dataset.night)) fold.open=true
      }
      $('#scroll').scrollTop=top
    }
  } else if (panel==='profile') {
    const top=keep?$('#scroll').scrollTop:0
    const group=keep && sheet.querySelector('[data-thought-filter][aria-pressed=true]')?.dataset.thoughtFilter
    const f=observing() && view.identities?view:project(frame,false,privateSeat)
    sheet.innerHTML=profile(f,inspected,canJoin())
    if (group) filterThoughts(group)
    if (keep) $('#scroll').scrollTop=top
  } else if (panel==='invite') {
    sheet.innerHTML=heading('真人',state.human+' 号已入席','仅将私屏链接交给该席')+
      sharePanel(state,shareOrigin)+'<button class="secondary" data-do="live">联机演播台 '+icon('next')+'</button>'
  } else if (panel==='journal') {
    sheet.innerHTML=journal(view)
  }
  sheet.scrollTop=0
}
function switchHall(name) {
  let refreshed
  const leavingSetup=panel==='setup' && name!==panel
  panel=name
  if (leavingSetup) {
    stage.classList.remove('setup')
    if (view) visual(view,true)
    else drawIdle()
    lake?.pause(paused)
  }
  sheet.className='hall '+name
  for (const b of sheet.querySelectorAll('[data-hall]')) {
    b.setAttribute('aria-selected',b.dataset.hall===name)
    b.tabIndex=b.dataset.hall===name?0:-1
  }
  const body=$('#hall-body')
  body.setAttribute('aria-labelledby','tab-'+name)
  if (name==='setup' && cloud && !admin) {
    sound.setScene('idle')
    body.innerHTML='<p class="empty">老师解锁后可远程开局。公开直播与回放可在「真实对局与录像」观看。</p>'
    showTeacher()
  } else if (name==='setup') setup()
  else if (name==='live') {
    if (!admin && !cloud) {
      body.innerHTML='<p class="empty">'+unauthorized+'</p><button class="secondary" data-do="reconnect">重新连接</button>'
      return
    }
    body.innerHTML=livePanel(cloud)
    if (!cloud || admin) $('.memory-library').ontoggle=refreshMemory
    paintSession()
    refreshed=refreshState()
    if (!cloud) health()
    archives()
  }
  body.scrollTop=0
  updateTransport()
  return refreshed
}
function openPanel(name,id=0) {
  if (clip?.review) clearVoice()
  showSettings(false)
  if (name===panel && !id) return closeSheet()
  if (inHall(name) && loading) enterIdle()
  if (inHall(name) && inHall(panel)) {
    sound.touch()
    return switchHall(name)
  }
  closeSheet()
  playingBeforeHall=!!director && auto && inHall(name)
  if (director) pause()
  sheet.className=name
  stage.classList.add('overlay')
  layer(sheet,true)
  sound.touch()
  if (inHall(name)) {
    draft=frame?{...structuredClone(frame.config),self:preset(seatCount).self}:preset(seatCount)
    assigned=0
    perspective='god'
    btn('setup').setAttribute('aria-expanded',true)
    sheet.innerHTML=hall(cloud)
    return switchHall(name)
  }
  panel=name
  if (name==='profile') inspected=id
  if (name==='log') {
    tab=id==='thread'?0:id===1 || !view.identities?1:3
    timelineFilter='all'
    logDay=undefined
    graphFilters.clear()
  }
  refreshPanel()
  updateTransport()
}
function seekStep(position) {
  if (!director) return
  auto=false
  scrubbing=true
  render(director.seek(steps[position-1].index),false,true)
  scrubbing=false
}
function showPreview(input,position=+input.value) {
  const track=input.parentElement
  track.classList.add('previewing')
  previewStep(track,steps,position,observing(),director,privateSeat)
  const bubble=track.querySelector('.preview')
  if (bubble.offsetWidth) {
    const {left}=track.getBoundingClientRect(),edge=bubble.offsetWidth/2+8
    bubble.style.left='clamp('+(edge-left)+'px,'+bubble.style.left+','+(innerWidth-left-edge)+'px)'
  }
}
for (const event of ['pointerover','focusin']) dock.addEventListener(event,e=>{
  const mark=e.target.closest('.marks button')
  if (mark) showPreview(dock.querySelector('.track input'),+mark.dataset.mark)
})
for (const event of ['pointerout','focusout']) dock.addEventListener(event,e=>{
  if (e.target.closest('.marks button')) e.target.closest('.track').classList.remove('previewing')
})
dock.addEventListener('pointerdown',e=>{
  if (!e.target.matches('.track input')) return
  e.target.setPointerCapture(e.pointerId)
  showPreview(e.target)
})
for (const event of ['pointerup','pointercancel','lostpointercapture']) dock.addEventListener(event,e=>{
  e.target.closest('.track')?.classList.remove('previewing')
})
stage.addEventListener('input',e=>{
  const input=e.target
  if (input.matches('.track input')) {
    seekStep(+input.value)
    showPreview(input)
  }
  if (input.matches('[data-vol]')) {
    const value=Number(input.value)/100
    if (input.dataset.vol==='voice') sound.setVoiceVolume(value)
    else if (input.dataset.vol==='bgm') sound.setBgmVolume(value)
    else sound.setEffectsVolume(value)
    prefer({[input.dataset.vol+'Volume']:value})
    volumeDisplay(input)
  }
})
sheet.addEventListener('change',e=>{
  const id=Number(e.target.dataset.modelSeat)
  if (!id || !draft?.seats[id-1] || !MODELS.includes(e.target.value)) return
  draft.seats[id-1].model=e.target.value
  setup()
  sheet.querySelector('[data-model-seat="'+id+'"]').focus({preventScroll:true})
})
stage.addEventListener('change',e=>{
  if (e.target.matches('.track input')) sound.touch()
})
bindRounds(sheet,day=>{
  logDay=day
  $('.star-map').outerHTML=constellationGraph(logView(),day)
  filterGraph()
})
// 沿席位聚焦关联线，不改变本轮已公开的票型。
function traceSeat(target) {
  const map=target.closest?.('.constellation')
  if (!map) return
  const id=target.closest('[data-profile]')?.dataset.profile
  map.classList.toggle('tracing',!!id)
  for (const arc of map.querySelectorAll('.flow'))
    arc.classList.toggle('related',arc.dataset.from===id || arc.dataset.to===id)
}
sheet.onpointerover=e=>traceSeat(e.target)
sheet.addEventListener('focusin',e=>traceSeat(e.target))
function clearTrace(e) {
  const map=e.target.closest('.constellation')
  if (map && !map.contains(e.relatedTarget)) map.classList.remove('tracing')
}
sheet.onpointerout=clearTrace
sheet.addEventListener('focusout',clearTrace)
sheet.onclick=e=>{
  const node=e.target.closest('[data-profile]')
  if (node) {e.stopPropagation();return openPanel('profile',+node.dataset.profile)}
  const b=e.target.closest('button')
  if (!b) return
  if (b.getAttribute('aria-disabled')==='true') return notice(b.title)
  if (b.dataset.thoughtFilter && observing() && view.identities) return filterThoughts(b.dataset.thoughtFilter)
  if (cloud && admin && b.dataset.remote) {
    return command(b.dataset.remote,b.dataset.rate?+b.dataset.rate:undefined)
  }
  if (admin || cloud) {
    if (b.dataset.origin) {
      shareOrigin=b.dataset.origin
      return panel==='invite'?refreshPanel():paintSession()
    }
    if (b.dataset.copy || b.dataset.open) return share(b.dataset.copy || b.dataset.open,!!b.dataset.open)
    if (b.dataset.series) return openSeries(b)
    if (b.dataset.section) return scrollSeries(b.dataset.section)
    if (b.dataset.watch) return playRecording(b.dataset.game,b.dataset.watch)
    if (admin && b.dataset.remove) return removeRecording(b)
    if (admin && b.dataset.backfill) return backfillRecording(b)
    if (admin && b.dataset.clear!==undefined) return clearMemory(b)
  }
  if (b.dataset.hall) {
    if (b.dataset.hall!==panel) openPanel(b.dataset.hall)
    return
  }
  if (b.dataset.step) {
    const counter=b.closest('[data-count]')
    const key=counter.dataset.count
    draft[key]+=Number(b.dataset.step)
    const n=draft[key]
    counter.querySelector('output').textContent=n
    counter.querySelector('[data-step="-1"]').disabled=n===1
    counter.querySelector('[data-step="1"]').disabled=n===Number(counter.dataset.max)
    standings(draftView())
    $('#balance').innerHTML=balance(draft)
    $('.rule-preview .fold-body').innerHTML=museum({config:draft})
    $('#valid').textContent=validText(draft)
    for (const start of sheet.querySelectorAll('[data-do=launch]')) start.disabled=!!validate(draft).errors.length
    sound.touch()
    return
  }
  if (b.dataset.filter) {
    const key=b.dataset.filter
    if (!graphFilters.delete(key)) graphFilters.add(key)
    return filterGraph()
  }
  if (b.dataset.timeline) {
    if (timelineFilter===b.dataset.timeline) return
    timelineFilter=b.dataset.timeline
    refreshPanel()
    $('#scroll').classList.add('refresh')
    return sheet.querySelector('[data-timeline][aria-pressed=true]').focus({preventScroll:true})
  }
  if (b.dataset.join) return takeover(+b.dataset.join)
  if (b.dataset.tab!==undefined) {
    sound.touch()
    tab=+b.dataset.tab
    return refreshPanel()
  }
  const {key,value}=b.dataset
  if (!key) return
  sound.touch()
  if (key==='perspective') perspective=value
  else if (key==='pace') broadcast.pace=value
  else if (key==='voiceMode') broadcast.voiceMode=value
  else if (key==='memory') {
    broadcast.memory=!broadcast.memory
    b.setAttribute('aria-checked',broadcast.memory)
    return
  } else if (key==='n') {
    draft={...preset(+value),self:draft.self,sheriff:draft.sheriff,focus:draft.focus}
    if (assigned>draft.n) assigned=0
  } else if (key==='gpt') {
    const models=b.getAttribute('aria-pressed')==='true'?MODELS:GPT_MODELS
    draft.seats.forEach((seat,i)=>{ seat.model=models[i] })
  } else if (key==='seat') {
    const seat=value==='random'?value:+value
    assigned=assigned===seat?0:seat
  } else if (key==='gods') {
    draft.gods=draft.gods.includes(value)?draft.gods.filter(g=>g!==value):[...draft.gods,value]
    draft.villagers=Math.max(1,Math.min(6,draft.n-draft.wolves-draft.gods.length))
  } else if (key==='self') draft.self=value
  else {
    draft[key]=!draft[key]
    b.setAttribute('aria-checked',draft[key])
    $('.rule-preview .fold-body').innerHTML=museum({config:draft})
    return
  }
  if (key==='seat' || key==='n' || key==='gods' || key==='gpt') setup()
  else setupOptions()
  sheet.querySelector('[data-key="'+key+'"]'+(value?'[data-value="'+value+'"]':'')).focus({preventScroll:true})
}
// 草稿仅存在本页内存。切换私屏保留同一回合，撤去 turn 后才丢弃。
function reconcileTurn(f) {
  const seat=f.seat,turn=seat?.turn
  const key=turn && JSON.stringify([f.game,seat.id,turn.id])
  if (!turn) {
    const locked=drafts.size && seat && privateSeat
    drafts.clear()
    turnDraft=null
    if (locked) notice('本回合已锁定')
    return
  }
  const attempts=turn.attempts || 0
  if (!drafts.has(key)) {
    drafts.clear()
    drafts.set(key,{text:'',note:'',attempts})
  }
  turnDraft=drafts.get(key)
  if (turnDraft.attempts!==attempts) {
    Object.assign(turnDraft,{attempts,delivery:'',submissionId:null})
  }
}
function renderHuman() {
  const seat=view.seat,turn=seat?.turn
  selected=null
  if (!turn) {layer(human,false,true);return}
  const memory=turnDraft
  if (human.hidden || human.inert) layer(human,true)
  const speech=isSpeech(turn.kind)
  human.innerHTML=corners+watermark(seat.role,seat.id,view)+'<header><i class="stamp">'+icon(seat.role)+'</i><h2>'+
    seat.id+'号 · '+safe(seat.role)+' · '+safe(turn.label)+'</h2><small>'+safe(turn.audience)+'</small>'+
    (seat.potions?bottles(seat.potions):'')+'<button data-do="own">'+icon('密录')+'查看本席记录</button></header>'+
    (seat.brief?.length?'<div class="brief" aria-label="本席所知">'+seat.brief.map(text=>'<span>'+safe(text)+'</span>').join('')+'</div>':
      '<p class="private-note">'+icon('卷宗')+safe(seat.records.at(-1) || '仅本席可见')+'</p>')+
    (speech?'<div class="speech-card"><textarea aria-label="发言正文" placeholder="输入本次正文，或选择过"></textarea><output>0 字</output></div>':'')+
    '<div class="choices">'+turn.choices.map((c,i)=>'<button data-option="'+i+'">'+
      icon(({救:'解药',毒:'毒药',验:'预言家',守:'结界',开枪:'枪决',交徽:'警徽',撕徽:'撕徽',弃票:'弃票',发言:'voice',投:'亮票'})[c.action] || (c.target?'目标':'卷宗'))+safe(label(c))+'</button>').join('')+'</div>'+
    '<p id="error">'+safe(turn.error?('第 '+turn.attempts+' 次退回 · '+turn.error):turn.reason || (speech?'':turn.choices.some(c=>c.target)?'点击湖岸人物选择目标，再确认定案。':''))+'</p>'+
    '<div class="row"><input id="note" aria-label="本席私记" placeholder="本席私记（可选）">'+
    '<button class="submit" data-do="send">确认定案 '+icon('next')+'</button></div>'
  const note=$('#note')
  note.value=memory.note
  note.oninput=()=>{memory.note=note.value;memory.submissionId=null}
  if (speech) {
    const text=human.querySelector('textarea')
    text.value=memory.text
    const count=()=>{human.querySelector('output').textContent=Array.from(text.value).length+' 字'}
    count()
    text.oninput=()=>{
      memory.text=text.value
      count()
      select(turn.choices[1])
    }
  }
  if (memory.choice) {
    selected=turn.choices.find(c=>c.action===memory.choice.action && c.target===memory.choice.target)
    if (selected) markChoice(selected)
  }
  if (turn.error) warning(memory.choice?.target)
  delivery()
}
function delivery() {
  if (!view?.seat?.turn) return
  const status=turnDraft.delivery
  for (const node of human.querySelectorAll('textarea,input,[data-option],.submit')) node.disabled=!!status
  if (status) human.querySelector('.submit').textContent=status
}
function warning(id) {
  sound.touch(true)
  lake?.warn(id || view.seat.id)
  $('#error').animate([{translate:'0',backgroundSize:'0% 100%'},{translate:'-6px',backgroundSize:'42% 100%'},
    {translate:'4px',backgroundPosition:'20% 50%'},{translate:'0',backgroundPosition:'220% 50%',backgroundSize:'90% 100%'}],
    {duration:650})
}
function markChoice(choice) {
  const turn=view.seat.turn
  for(const b of human.querySelectorAll('[data-option]')) {
    const active=turn.choices[b.dataset.option]===choice
    b.classList.toggle('selected',active)
    b.setAttribute('aria-pressed',active)
  }
}
function select(choice,bad=false) {
  if (turnDraft.delivery) return
  selected=turnDraft.choice=choice
  turnDraft.submissionId=null
  markChoice(choice)
  lake?.select(bad?0:choice.target)
  if (bad) warning(choice.target)
  $('#error').textContent=bad?reason(choice.target)+'　确认提交才计入纠错。':'已选 · '+label(choice)
  human.querySelector('.submit').innerHTML=(bad?'确认提交此选择 ':'确认定案 ')+icon('next')
}
function reason(id) {
  const turn=view.seat.turn
  if (!view.alive.includes(id)) return id+' 号已出局。'
  return turn.reason || (id===view.seat.id?'本次行动不能选择自己。':id+' 号不在合法目标中。')
}
human.onclick=e=>{
  const i=e.target.closest('button')?.dataset.option
  if (i!==undefined) select(view.seat.turn.choices[i])
}
$('#seats').onpointerover=e=>{
  const b=e.target.closest('.seat')
  if (b && !b.contains(e.relatedTarget)) lake?.hover(+b.dataset.id)
}
$('#seats').onpointerout=e=>{
  const b=e.target.closest('.seat')
  if (b && !b.contains(e.relatedTarget)) lake?.hover(0)
}
$('#seats').onclick=e=>{
  const id=+e.target.closest('.seat')?.dataset.id
  if (!id) return
  if (panel==='setup') {
    if (cloud) return
    assigned=assigned===id?0:id
    return setup()
  }
  const turn=view?.seat?.turn
  if (!view) return
  if (!turn?.choices.some(c=>c.target)) return openPanel('profile',id)
  closeSheet()
  const possible=turn.choices.filter(c=>c.target===id)
  if (!possible.length) return select({action:turn.choices.find(c=>c.target).action,target:id},true)
  const same=possible.find(c=>c.action===selected?.action)
  select(same || possible[0])
  if (possible.length>1) $('#error').textContent+='　也可在上方选择另一瓶药'
}
async function decide() {
  if (!view?.seat?.turn || turnDraft.delivery) return
  if (!selected) return notice('请先选择本次行动')
  const choice={...selected}
  const memory=turnDraft,epoch=sessionEpoch,attempt=memory.attempts
  if (choice.action==='发言') choice.text=memory.text
  // 局域网 HTTP 也能使用 getRandomValues。未知送达结果重试时复用编号。
  memory.submissionId??=crypto.getRandomValues(new Uint32Array(4)).join('-')
  memory.delivery='正在提交…'
  delivery()
  const current=()=>epoch===sessionEpoch && turnDraft===memory && memory.attempts===attempt
  try {
    await send(choice,memory.note,memory.submissionId)
    if (!current()) return
    memory.delivery='已送达 · 等待裁判裁决'
    delivery()
  } catch {
    if (!current()) return
    memory.delivery=''
    delivery()
    if (privateSeat) {
      human.querySelector('.submit').textContent='重新提交'
      notice('未确认送达，可重试同一次提交')
    }
  }
}
// 白板提交后立即清空动态码，锁定退出同步撤下全知投影。
function drawTeacher() {
  $('#idle [data-do=setup]').hidden=!admin
  $('#idle .teacher')?.remove()
  if (cloud.gateway && !cloud.spectator) $('#idle .entrances').insertAdjacentHTML('beforeend',teacherButton(admin))
}
function showTeacher() {
  if (admin) return cloud.lock()
  if (!cloud.gateway) return notice('未配置中继网关 · 当前仅支持离线放映')
  if (!inHall(panel)) openPanel('live')
  if (!$('#teacher-access')) $('#hall-body').before($('#teacher-prompt').content.cloneNode(true))
  const input=$('#teacher-code')
  input.oninput=()=>{input.value=input.value.replace(/[\s-]/g,'')}
  input.focus()
}
sheet.addEventListener('submit',async event=>{
  if (event.target.id!=='teacher-access') return
  event.preventDefault()
  const form=event.target,input=form.querySelector('input'),button=form.querySelector('[type=submit]')
  if (button.disabled) return
  button.disabled=true
  const attempt=cloud.unlock(input.value)
  input.value=''
  try {
    await attempt
    if (!form.isConnected || !inHall(panel)) return cloud.lock()
    admin=true
    const page=panel,watching=liveStream
    drawTeacher()
    controls()
    sheet.innerHTML=hall(cloud)
    const refreshed=switchHall(page)
    if (watching) {
      await (refreshed || refreshState())
      if (watching!==liveStream || !authorized()) return
      watchLive(canUpgrade()?'director':'public')
    } else if (director && canUpgrade() && !frame.observer) {
      return upgradeReplay(playingBeforeHall)
    } else if (page==='setup') refreshState()
    notice('老师遥控已解锁')
  } catch (error) {notice(error.message)}
  finally {button.disabled=false}
})
function lockedOut() {
  const watching=!!liveStream
  admin=false
  state={status:'idle',links:{}}
  for (const name of Object.keys(probes)) delete probes[name]
  if (watching) reconnect()
  else enterIdle()
  drawTeacher()
  notice('遥控已锁定 · 已退出全知视角')
}
async function syncCloud() {
  const button=$('[data-do=cloudSync]')
  button.disabled=true
  const epoch=sessionEpoch
  notice('正在同步家里主机的录像与合集')
  try {
    const result=await api('sync',{data:{}})
    if (epoch!==sessionEpoch) return
    notice('已同步 '+result.games+' 局录像 · '+result.series+' 个合集')
    if (panel==='live') archives()
  } catch (error) {if (epoch===sessionEpoch) notice(error.message)}
  finally {button.disabled=false}
}

function logout(message='已退出导演台 · 重新授权请使用新的导演入口') {
  if (cloud) return cloud.lock()
  clearAdmin()
  admin=false
  csrfToken=null
  state={status:'idle',links:{}}
  enterIdle(message)
}
async function api(path,{data,method=data?'POST':'GET',signal}={}) {
  const epoch=sessionEpoch
  if (cloud) return cloud.api(path,{data,method,signal})
  if (!admin) throw Error('仅本机导演可操作')
  const res=await fetch('/api/'+path,{method,signal,credentials:'same-origin',
    headers:{'X-Admin-Session':csrfToken,...(data && {'Content-Type':'application/json'})},
    ...(data && {body:JSON.stringify(data)})})
    .catch(()=>{throw Error('无法连接本机裁判，请检查服务是否正在运行')})
  if (epoch!==sessionEpoch || signal?.aborted) throw Error('已离开本场')
  if (res.status===403) {
    logout('导演授权已失效 · 请使用新的本机导演入口')
    throw Error('导演授权已失效')
  }
  if (res.status===204) return
  const result=await res.json()
  if (!res.ok) throw Error(result.error || '裁判暂时不可用')
  const replayKey=res.headers.get('X-Replay-Session')
  if (replayKey) result.replayKey=replayKey
  return result
}
function paintSession() {
  if (panel!=='live') return
  const target=$('#session')
  const html=cloud?cloudSession(state,!!liveStream,cloud):sessionPanel(state,!!liveStream,shareOrigin)
  if (cloud && admin && !probing) {
    const lamps=$('#lamps')
    const report=state.health?healthLamps(state.health,probes):state.online?'正在读取家里主机状态…':'等待家里主机上线'
    if (lamps.content!==report) {lamps.innerHTML=report;lamps.content=report}
  }
  if (target.content!==html) {
    target.innerHTML=html
    target.content=html
  }
}
const connectionText={
  connecting:'正在连接裁判…',
  connected:'裁判已连接 · 等待第一幕',
  reconnecting:'连接暂时中断 · 正在重连…',
  closed:'观演凭证已失效或连接已关闭 · 请核对本局链接'
}
function showLive(f) {
  rememberNight(f)
  if (f.phase==='end' && frame?.phase==='end' && frame.game===f.game) {
    frame=f
    view=project(frame,observing(),privateSeat)
    const section=$('#postgame')
    if (section && view.postgame?.length) {
      section.innerHTML=reviewSection(view)
      $('#review-status').textContent=view.postgame.length+' 席复盘可回看'
      if (!$('#report').classList.contains('expanded')) notice('全员赛后复盘与心得已更新')
    }
  } else render(f,true,!frame)
  if (['profile','log','journal'].includes(panel)) refreshPanel(true)
}
function drainLive() {
  while (pendingLive.length) {
    if (clip && !clip.failed && !clip.stepping && !voice.ended && !voice.muted && unlockBar.hidden && !paused) return
    showLive(pendingLive.shift())
  }
}
function listen(url,game,switching=false) {
  let epoch=sessionEpoch
  const status=value=>{
    if (epoch!==sessionEpoch) return
    if (value==='closed') return enterIdle(connectionText.closed)
    connection=value
    statusLine(frame && (value==='connected' || value==='connecting')?'':connectionText[value])
  }
  const receive=f=>{
    if (epoch!==sessionEpoch) return
    if (game && f.game!==game) return reconnect()
    if (frame && (frame.game!==f.game || frame.seat?.id!==f.seat?.id || (frame.observer && (!f.observer || f.human)))) {
      epoch=++sessionEpoch
      pendingLive.length=0
      privateSeat=god=false
      drafts.clear()
      clearProjection()
    }
    if (connection==='connecting') connection='connected'
    if (switching && frame) {
      switching=false
      rememberNight(f)
      replaceProjection(f)
      if (!cloud) refreshState()
      return
    }
    // 私屏待决、撤权和跨局从不排队。其余同局快照可在原声收尾后依序显示。
    if (f.seat?.turn || frame?.seat?.turn || paused || (frame?.result && f.result)) {
      pendingLive.length=0
      showLive(f)
    } else {
      pendingLive.push(f)
      drainLive()
    }
    if (game && !cloud) refreshState()
  }
  if (cloud) return cloud.connect(url,receive,status,null,state,next=>{
    if (epoch===sessionEpoch && (!changing || next.game!==game)) applyState(next)
  })
  const source=connect(url,receive,status,pace=>{
    if (epoch===sessionEpoch) syncPace(pace)
  })
  return source
}
function watchLive(track) {
  const switching=!!liveStream && liveStream.game===state.game
  if (state.status!=='running' && !(switching && state.status==='ended')) return
  const {game,links,pace}=state
  const chosen=track || (switching && liveStream.track)
  const url=!authorized() || state.human?links.public:links[chosen] || liveAddress(state) || links.public
  if (switching && liveStream.url===url && liveStream.admin===admin && connection==='connected') return closeSheet()
  if (switching) {
    liveStream.source.close()
    pendingLive.length=0
    closeSheet(true)
    showSettings(false)
    // 降权先同步撤下旧轨的文字、倒影、音源与签名，不等公开轨到达。
    if (frame?.observer && url===links.public) {
      god=false
      liveDirectorFrames.length=0
      const {observer,...shared}=project(frame)
      replaceProjection(shared)
    }
  } else enterIdle()
  god=!!links.director && url===links.director
  syncPace(pace)
  liveStream={game,url,track:god?'director':'public',admin,source:listen(url,game,switching && !!frame)}
  controls()
}
async function reconnect() {
  if (stream) {
    enterIdle(connectionText.connecting)
    try {
      const url=new URL(stream,location.href)
      if (decodeURIComponent(url.pathname).startsWith('/api/')) throw Error('无效的观演地址')
      send=listen(stream)
    } catch { enterIdle('观演链接无效，请向导演索取本局链接') }
    return
  }
  if (!admin && !cloud) {
    enterIdle(unauthorized)
    return notice('请使用启动器提供的本机导演入口')
  }
  enterIdle(connectionText.connecting)
  const epoch=sessionEpoch
  if (!await refreshState() || epoch!==sessionEpoch) return
  if (state.status==='running' && (!cloud || state.online)) watchLive()
  else statusLine('')
}
function applyState(next) {
  const previous=state
  state={lanOrigins:previous.lanOrigins,...next}
  if (!cloud && shareOrigin!==location.origin && !state.lanOrigins?.includes(shareOrigin)) shareOrigin=location.origin
  if (liveStream && state.status==='idle' ||
      !director && !loading && previous.status==='running' && state.status==='stopped') {
    enterIdle()
    return notice('本局已终止 · 录像已归档')
  }
  if (liveStream) {
    if (state.game!==liveStream.game || !state.links[liveStream.track]) {
      enterIdle()
      if (state.status==='running' && (!cloud || state.online)) watchLive()
      return
    }
    if (state.status==='failed') {
      enterIdle(cloud && !admin?'本局直播已停止':'本局故障停局 · 请在真实对局与录像中查看详情')
    } else {
      syncPace(state.pace)
      if (panel==='profile' && previous.canTakeover!==state.canTakeover) refreshPanel()
      if (view && (previous.status!==state.status || previous.fault?.message!==state.fault?.message ||
          previous.pace.mode!==state.pace.mode || previous.pace.paused!==state.pace.paused)) {
        if (panel!=='setup') scriptStatus(view)
        controls()
      }
    }
  }
  paintSession()
  if (panel==='live' && (previous.status!==state.status || previous.game!==state.game)) archives()
}
async function refreshState() {
  if ((!admin && !cloud) || changing) return
  const version=++stateVersion,epoch=sessionEpoch
  refreshing=version
  try {
    const next=await api('state')
    if (epoch!==sessionEpoch || version!==stateVersion) return
    applyState(next)
    return true
  } catch {
    if (epoch!==sessionEpoch || version!==stateVersion) return
    if (cloud) {
      if (panel==='live') {
        $('#session').content=''
        $('#session').innerHTML=cloud.offline?.replays?.length?cloudSession({online:false},false,cloud):
          '<p>暂时无法连接家里主机，请检查网络。</p>'
      }
      if (!frame) statusLine('')
      return
    }
    if (panel==='live') $('#session').innerHTML='<p>无法连接本机裁判</p><button data-do="reconnect">重新连接</button>'
    if (!frame) statusLine('无法连接本机裁判 · 请检查服务是否正在运行')
    else notice('暂时无法连接本机裁判')
  } finally {if (refreshing===version) refreshing=undefined}
}
async function changeState(path,data) {
  if (changing) return
  const epoch=sessionEpoch
  changing=epoch
  stateVersion++
  try {
    const next=await api(path,{data:{...data,expectedGame:state.game ?? null}})
    if (epoch!==sessionEpoch) return
    applyState(next)
    return next
  } catch (error) {
    if (epoch!==sessionEpoch) return
    if (!frame && !panel) statusLine(error.message)
    if (cloud || frame) notice(error.message)
  } finally { if (changing===epoch) changing=false }
}
async function command(action,value) {
  const result=await changeState('director/control',{action,speed:value})
  if (cloud && result) notice(({pause:'已暂停',resume:'已继续',step:'已请求下一幕',auto:'已切换自动演播',
    manual:'已切换手动步进',speed:'演播倍速 '+value+'×',retry:'已从断点重试',stop:'已终止本局'})[action])
  return result
}
function confirmAction(button,label,warning) {
  if (button.dataset.confirm) return true
  button.dataset.confirm='1'
  button.textContent=label
  notice(warning,true)
  return false
}
async function launch() {
  if (!admin || changing || validate(draft).errors.length) return
  if (state.status==='running' && !confirmAction($('[data-do=launch]'),'确认换局',
      state.phase==='end'?'现在开局会中断赛后复盘，未完成的经验不会带入新局':'开新局会终止并归档当前对局')) return
  seatCount=draft.n
  enterIdle('正在开启真实对局…')
  const next=await changeState('games',{config:draft,human:assigned,blindStart:!assigned && perspective==='blind',
    pace:broadcast.pace,speed,voiceMode:broadcast.voiceMode,memory:broadcast.memory})
  if (!next) return
  if (liveStream?.game!==next.game) watchLive()
  if (cloud) notice('家里主机已开赛')
  if (next.human && liveStream) openPanel('invite')
}
async function takeover(seat) {
  if (!canJoin() || !view.alive.includes(seat)) return notice('请在未透视的幕间接管在场席位')
  const next=await changeState('takeover',{seat})
  if (next?.links.seat) openPanel('invite')
}
async function share(key,open) {
  const epoch=sessionEpoch
  const url=shareAddress(shareOrigin,state.links,key)
  if (open) return window.open(url,'_blank','noopener,noreferrer')
  try {
    await navigator.clipboard.writeText(url)
    if (epoch===sessionEpoch) notice(key==='seat'?'私屏链接已复制 · 仅交给本人':'共屏链接已复制')
  } catch { if (epoch===sessionEpoch) notice('无法复制，请允许本机浏览器访问剪贴板') }
}
async function health(active=false) {
  if (!admin || probing || checking && !active) return
  const epoch=sessionEpoch
  if (active) probing=true
  else checking=true
  const button=$('[data-do=probe]')
  if (active) {
    button.disabled=true
    button.textContent='探活中…'
  }
  try {
    const status=await api(active?'health/probe':'health',active?{data:{}}:{})
    if (epoch!==sessionEpoch) return
    if (cloud) {
      state.health=status
      notice('家里主机已完成体检')
    }
    if (active) for (const [key,value] of Object.entries(status.cli)) probes[key]=value.probe
    if (panel==='live' && (active || !probing)) $('#lamps').innerHTML=healthLamps(status,probes)
  } catch {
    if (epoch===sessionEpoch && panel==='live') $('#lamps').textContent=cloud?'体检未完成，请检查家里主机连接':'体检未完成，请检查本机裁判连接'
  } finally {
    if (active) {
      probing=false
      button.disabled=false
      button.innerHTML=icon('live')+'主动探活'
    } else checking=false
  }
}
let memoryVersion=0
async function refreshMemory() {
  const target=$('#model-memory')
  if (panel!=='live' || !target || !$('.memory-library').open) return
  const version=++memoryVersion
  try {
    const data=await api('memory')
    if (target.isConnected && version===memoryVersion) mountMemory(target,data)
  } catch (error) {
    if (target.isConnected && version===memoryVersion) target.textContent=error.message
  }
}
async function clearMemory(button) {
  const name=button.dataset.clear
  if (!confirmAction(button,'确认清空','将清空'+(name || '所有模型')+'的跨局经验，保留录像')) return
  button.disabled=true
  try {
    await api('memory'+(name?'?model='+encodeURIComponent(name):''),{method:'DELETE'})
    refreshMemory()
  } catch (error) {
    if (button.isConnected) {button.disabled=false;notice(error.message)}
  }
}
async function backfillRecording(button) {
  const epoch=sessionEpoch,original=button.innerHTML
  button.disabled=true
  button.textContent='正在复盘与配音…'
  try {
    const result=await api('replays/'+encodeURIComponent(button.dataset.backfill)+'/postgame',{data:{}})
    if (epoch!==sessionEpoch) return
    const audio=result.postgame?' · '+result.postgame.filter(item=>item.audio).length+' 段原声':''
    notice(result.warning || result.postgameCount+' 席赛后复盘已归档'+audio)
    if (panel==='live') archives()
  } catch (error) {
    if (epoch!==sessionEpoch) return
    button.disabled=false
    button.innerHTML=original
    notice(error.message)
  }
}
async function archives() {
  if (!cloud || admin) refreshMemory()
  const version=++archiveVersion
  const local=cloud?.offline
  if (local?.replays?.length) {
    if (!$('#archive').childElementCount) $('#archive').innerHTML=replayCards(local.replays,local.series,cloud)
    if (!cloud.gateway) return
  }
  try {
    const [rows,series]=await Promise.all([api('replays'),api('series').catch(()=>null)])
    if (panel!=='live' || version!==archiveVersion) return
    if (rows===local?.replays && series===local?.series) return
    $('#archive').innerHTML=replayCards(rows,series || [],cloud)
    if (!series) notice('合集读取失败，已显示全部单局录像')
  } catch {
    if (version===archiveVersion && panel==='live') $('#archive').textContent='录像读取失败，请刷新重试'
  }
}
async function scrollSeries(id) {
  // 折叠动画会改变后续章节的位置，等布局稳定再计算滚动距离。
  const section=$('#'+id)
  const motions=$('.scoring-rules').getAnimations({subtree:true})
  if (motions.length) await Promise.allSettled(motions.map(m=>m.finished))
  if (section.isConnected) section.scrollIntoView({behavior:'smooth',block:'start'})
}

async function openSeries(button) {
  const version=archiveVersion
  button.disabled=true
  try {
    const detail=await api('series/'+encodeURIComponent(button.dataset.series))
    if (panel!=='live' || version!==archiveVersion || !button.isConnected) return
    const html=seriesPanel(detail,cloud)
    openPanel('series')
    sheet.innerHTML=html
  } catch (error) {
    if (panel==='live' && button.isConnected) notice(error.message)
  } finally { button.disabled=false }
}
async function removeRecording(button) {
  if (!confirmAction(button,'确认删除','将同时删除本局两轨录像和全部原声')) return
  const epoch=sessionEpoch
  button.disabled=true
  try {
    await api('replays/'+encodeURIComponent(button.dataset.remove),{method:'DELETE'})
    if (epoch!==sessionEpoch) return
    if (director && frame.game===button.dataset.remove) {
      enterIdle()
      return openPanel('live')
    }
    await refreshState()
    if (epoch===sessionEpoch && panel==='live') archives()
  } catch (error) {
    if (epoch!==sessionEpoch) return
    button.disabled=false
    notice(error.message)
  }
}
async function playRecording(game,track,options={}) {
  if (track==='director' && !authorized()) return
  enterIdle()
  const epoch=sessionEpoch,controller=loading=new AbortController()
  const {signal}=controller
  statusLine('正在载入录像与本局原声…')
  try {
    const record=await api('replays/'+encodeURIComponent(game)+'?view='+track,{signal})
    if (epoch!==sessionEpoch || signal.aborted) return
    const replay=new ReplayDirector(record)
    replay.hasHuman=!!(record.meta?.hasHuman || record.meta?.human)
    const missing=await replay.preload(signal)
    if (epoch!==sessionEpoch || signal.aborted) return
    loading=null
    statusLine('')
    director=replay
    god=track==='director' && !replay.hasHuman
    auto=!options.paused
    paused=!!options.paused
    const initial=Number.isInteger(options.step)?director.seek(options.step):director.frame
    render(initial,true,true)
    notice(missing?missing+' 段录音缺失 · 保留字幕':cloud?.demo?'精选实录与原声已就绪 · 点击播放或拖动时间轴观演':'录像与原声已载入 · 可断网回放')
  } catch (error) {
    if (epoch===sessionEpoch && !signal.aborted) enterIdle(error.message)
  } finally {
    if (loading===controller) loading=null
  }
}
async function upgradeReplay(resume=false) {
  if (!director || !canUpgrade() || upgrading) return
  const source=director,controller=upgrading=new AbortController()
  const {signal}=controller
  const game=frame.game
  notice('正在接入本局全知回放…')
  try {
    const record=await api('replays/'+encodeURIComponent(game)+'?view=director',{signal})
    if (signal.aborted || director!==source || !canUpgrade()) return
    const replay=new ReplayDirector(record)
    if (record.meta?.hasHuman || record.meta?.human || replay.frames.some(f=>f.game!==game || f.human || f.seat)) {
      throw Error('无法切换至本局导演轨')
    }
    const next=replay.seek(correspondingIndex(source,replay))
    if (!next.observer) throw Error('本幕没有可用的导演轨')
    // 保留公开原声缓存，夜行录音在切换后预取，不让整局下载拖住当前幕。
    replay.audio=source.audio
    director=replay
    god=true
    replaceProjection(next,resume)
    notice('上帝透视 · 已接入本局全知回放')
    await replay.preload(signal)
  } catch (error) {
    if (!signal.aborted) notice(error.message)
  } finally {
    if (upgrading===controller) upgrading=null
  }
}
function samePublicVoice(next) {
  if (!clip || clip.failed || frame.seat || clip.path===frame.observer?.audio) return false
  if (clip.review) return next.phase==='end' && next.postgame?.some(item=>item.audio===clip.path)
  if (clip.judge) return judgeClip(next,nightEntry)===clip.path
  return clip.path===frame.audio && view.audio===next.audio && next.audio===clip.path
}
// 保留同一公开媒体的加载、播放、暂停和跟读进度，同步重建所有可能带有透视信息的画面。
function refreshProjection(next) {
  showSettings(false)
  closeSheet(true)
  view=next
  if (view.phase==='end') view.finale??={order:ids(view.config.n)}
  const recapOpen=$('#report').classList.contains('expanded')
  $('#summary').inert=false
  below.replaceChildren()
  surface.replaceChildren()
  surface.className=view.audio?'audio':''
  visual(view,true)
  innerVoice(view)
  setScript(view,part)
  if (recapOpen) {
    $('#report').style.animationDelay='0s'
    actions.recap()
    reviewButtons()
  }
  controls()
  if (auto && !due && voice.ended) schedule(320)
}
function replaceProjection(target,resume=false) {
  const frozen=paused && !resume
  const same=frame.day===target.day && frame.phase===target.phase && frame.speaker===target.speaker
  const next=project(target,observing(target),privateSeat)
  if (resume) auto=true
  if (same && !target.seat && (samePublicVoice(next) || !clip && !next.audio && next.line===view.line)) {
    frame=target
    refreshProjection(next)
    if (resume) resumeStage()
  } else {
    showSettings(false)
    closeSheet(true)
    render(target,!frozen && (!director || auto || !voice.paused),true)
    if (frozen && !remotePaused) pause()
  }
}
function switchView(forceGod=false) {
  if (frame.seat) privateSeat=!privateSeat
  else {
    if (stream || humanGame() || cloud && !authorized()) return
    if (liveStream) return watchLive(forceGod || !god?'director':'public')
    if (!frame.observer) return upgradeReplay()
    god=forceGod || !god
  }
  replaceProjection(frame)
  notice(frame.seat?(privateSeat?'本席私屏 · 请勿共屏':'共屏 · 仅公开信息'):god?'上帝透视':'学生盲猜')
  drainLive()
}
const actions={
  teacher:showTeacher,cancelTeacher:()=>$('#teacher-access')?.remove(),cloudSync:syncCloud,
  idle:()=>enterIdle(),reconnect,logout:()=>logout(),retryArt:mountArt,
  unlock:()=>{
    sound.unlock()
    if (!clip) return
    clip.position=0
    if (clip.review) return playVoice()
    if (paused) return notice('演播已暂停，恢复后从头播放本幕')
    part=0
    publicLine(parts[0])
    playVoice()
  },
  launch,live:()=>openPanel('live'),backLive:()=>openPanel('live'),probe:()=>health(true),reload:archives,resumeLive:watchLive,
  retry:()=>command('retry'),
  terminate:()=>{
    if (!changing && confirmAction($('[data-do=terminate]'),'确认终止','终止后仅可回放已归档的画面')) {
      enterIdle('正在终止本局…')
      command('stop')
    }
  },
  auto:toggleAuto,
  transcript:()=>toggleRoll(surface),
  thought:()=>toggleRoll(below),
  back:()=>{auto=false;advance(-1)},next:()=>{
    if (liveStream) {
      if (panel || btn('next').disabled) return
      if (pendingLive.length) {
        showLive(pendingLive.shift())
        return drainLive()
      }
      const current=clip
      if (current) current.stepping=true
      command('step').then(next=>{if (!next && current) current.stepping=false})
      return
    }
    auto=false
    advance(1)
  },
  replay:()=>{if (!panel) {showSettings(false);render(frame,true)}},
  settings:()=>{if (panel) closeSheet();showSettings(popover.hidden)},
  hall:()=>{if (!stream && panel!=='setup') openPanel(liveStream || cloud && !admin?'live':'setup')},
  voice:()=>{
    sound.muteVoice(!voice.muted)
    prefer({voiceMuted:voice.muted})
    if (voice.muted && clip?.review) clearVoice()
    if (voice.muted && clip?.judge) {
      clearVoice()
      if (auto) schedule(Math.max(320,reading()-(lake?.age || 0)*1000))
    }
    controls()
    if (voice.muted) drainLive()
    notice('人声语音 · '+(voice.muted?'关':'开'))
  },
  bgm:()=>{
    sound.muteBgm(!sound.bgmMuted)
    prefer({bgmMuted:sound.bgmMuted})
    controls()
    notice('背景音乐 · '+(sound.bgmMuted?'关':'开'))
  },
  effects:()=>{
    sound.muteEffects(!sound.effectsMuted)
    prefer({effectsMuted:sound.effectsMuted})
    controls()
    notice('动作音效 · '+(sound.effectsMuted?'关':'开'))
  },
  bright:()=>{
    const bright=stage.classList.toggle('bright-board')
    prefer({brightBoard:bright})
    controls()
    notice('强光白板增强 · '+(bright?'开':'关'))
  },
  playReplay:toggleAuto,
  pin:()=>{prefer({pinTransport:!prefs.pinTransport});updateTransport()},
  skipWait:()=>filterReplay('skipWait'),
  skipPass:()=>filterReplay('skipPass'),
  jumpEnd:()=>{
    const end=steps.findLastIndex(step=>step.mark==='终局')
    if (end<0) return
    showSettings(false)
    seekStep(end+1)
    $('#report').style.animationDelay='0s'
    actions.recap()
  },
  full:()=>document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen().catch(()=>notice('当前浏览器未开放全屏')),
  fold:()=>{showSettings(false);bar.hidden=!bar.hidden;$('#unfold').hidden=!bar.hidden;updateTransport()},
  reflection:()=>{
    if (!observing() && !canUpgrade()) return
    prefer({showReflections:!observing() || !prefs.showReflections})
    lake?.toggleReflections(prefs.showReflections)
    if (!observing()) return switchView(true)
    controls()
    notice('身份倒影 · '+(prefs.showReflections?'开':'关'))
  },
  thoughts:()=>{
    if (!observing() && !canUpgrade()) return
    if (below.matches('.expanded')) toggleRoll(below)
    prefer({showThoughts:!observing() || !prefs.showThoughts})
    if (!observing()) return switchView(true)
    if (!view.dialogue) innerVoice(view)
    controls()
    notice('导演心声 · '+(prefs.showThoughts?'开':'关'))
  },
  view:switchView,
  setup:()=>{if (!stream || !frame) openPanel(cloud && !admin?'live':'setup')},log:()=>openPanel('log'),matrix:()=>openPanel('log',1),close:()=>closeSheet(),
  own:()=>openPanel('journal'),thread:()=>openPanel('log','thread'),
  recap:()=>{
    const open=$('#report').classList.toggle('expanded')
    const button=$('#report [data-do=recap]')
    button.setAttribute('aria-expanded',open)
    button.querySelector('span').textContent=open?'收起复盘':'展开复盘'
    $('.recap').inert=!open
    if (!open && clip?.review) clearVoice()
  },
  restart:()=>{
    if (stream) return
    if (liveStream && state.status==='running') return notice('正在归档本局，请稍后回看')
    if (liveStream) return playRecording(frame.game,observing()?'director':'public')
    auto=true
    render(director.seek(0),true,true)
  },
  send:decide
}
function available(name) {
  if ((stream || publicLive()) && ['auto','next','back'].includes(name)) return false
  if (['pin','skipWait','skipPass','jumpEnd','playReplay'].includes(name)) return !!director && !panel
  return !!frame || !['auto','next','back','log','replay','view','reflection','thoughts','transcript','thought'].includes(name)
}
function invoke(name) {
  const button=btn(name)
  if (button?.disabled || button?.getAttribute('aria-disabled')==='true') return notice(button.title)
  actions[name]()
  if (['reflection','thoughts','view','voice','bgm','effects','bright','pin','skipWait','skipPass','fold'].includes(name)) sound.touch()
}
stage.addEventListener('click',e=>{
  const b=e.target.closest('button')
  if (b?.dataset.review) toggleReview(b.dataset.review)
  else if (b?.dataset.profile) openPanel('profile',+b.dataset.profile)
  else if (b?.dataset.speechMode && b.dataset.speechMode!==prefs.speechMode) changeReading({speechMode:b.dataset.speechMode})
  else if (b?.dataset.speechScale) changeReading({speechScale:b.dataset.speechScale})
  else if (b?.dataset.speed && !stream && !publicLive()) {
    if (liveStream && !view?.result) command('speed',+b.dataset.speed)
    else changeSpeed(+b.dataset.speed)
  }
  else if (b?.dataset.mark) {seekStep(+b.dataset.mark);sound.touch()}
  else if (b?.dataset.do && available(b.dataset.do)) invoke(b.dataset.do)
  else if (!b && panel && !e.target.closest('#sheet')) closeSheet()
})
if (stream) bar.classList.add('live')
if (cloud) {
  enterIdle()
  admin=await cloud.restore(lockedOut)
  drawTeacher()
  if (singleHtml()) await mountArt()
  if (cloud.gateway) {
    setInterval(()=>{
      if (panel==='live' && refreshing!==stateVersion && !document.hidden && (!liveStream || state.status!=='running')) refreshState()
    },3000)
  }
  // 会话验证期间打开的离线合集和录像不因网关超时而被清场。
  if (cloud.demo && !panel && !director && !loading) {
    const wanted=query.get('game') || cloud.offline?.featuredGame
    const track=query.get('view')==='public'?'public':(cloud.offline?.featuredTrack || 'director')
    const step=query.has('step')?Number(query.get('step')):undefined
    if (wanted) playRecording(wanted,track,{step:Number.isInteger(step)?step:undefined,paused:query.has('pause') || Number.isInteger(step)})
  } else if (admin || !panel && !director && !loading) reconnect()
} else {
  $('#idle [data-do=setup]').hidden=false
  if (admin || stream) reconnect()
  else enterIdle()
}
if (!singleHtml()) mountArt()
if (admin && !cloud) {
  setInterval(()=>{
    if (admin && (panel==='live' || liveStream && state.status==='running')) refreshState()
  },2000)
  setInterval(()=>{if (admin && panel==='live') health()},8000)
}
