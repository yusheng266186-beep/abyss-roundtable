import {ACTIONS,around,choices,dawn,describeBallot,hasLastWords,ids,isSpeech,knifeResult,
  label,mutual,numbers,project,tally,totals,validate,verdict} from '../../web/js/protocol.js'

// 回合状态机（V2 第四节）。每次 yield 是一个可展示的完整快照，只有 turn 等待输入。
// 1—5 夜间分轨，6—8 黎明同批结清，9—12 白天发言与票决，13—14 日终结算。
// deal 固定本局所有抽签，decide 仅适配本地剧本，不向实际模型传递全知状态。
export function* match(config,{deal,decide,annotate,human,joinAt=0,preview=false,legacyClash=false}) {
  const {goal,errors}=validate(config)
  if (errors.length) throw Error(errors.join('，'))
  const {n}=config
  const {roles,game,queue}=deal
  const history=[], nights=[]
  const s={config,day:1,alive:ids(n),heal:true,poison:true,badge:0,stage:[],order:[],queue,history,checks:[]}
  const thoughts=[]
  let direction=deal.direction
  let seq=0, first, quiet=0, night=false, ballots=[],records=[],recap=[]
  const own = id=>human===id
  const remember = text=>records.push('第 '+s.day+' 轮 · '+text)
  const prefix = ()=> '第 '+s.day+(night?' 夜':' 天')
  const active = role=>s.alive.find(id=>roles[id]===role)
  const publish = (title,line,speaker,ballot,extra)=>history.push({day:s.day,title:prefix()+' · '+title,line,speaker,ballot,...extra})
  let packBrief,knifeNotice,lastGuard,gunner
  function seatBrief(role,turn,f) {
    const alive=s.alive.includes(human)
    if (role==='狼人') {
      const others=queue.filter(id=>id!==human).map(id=>id+'号（'+(s.alive.includes(id)?'在场':'出局')+'）')
      const brief=['狼同伴：'+(others.join('、') || '无')]
      if (alive) brief.push('当前裁决序：'+numbers(s.queue.filter(id=>s.alive.includes(id))))
      return brief.concat(packBrief || [])
    }
    if (role==='女巫') {
      const stock=(s.heal?'解药一瓶':'解药已用')+' · '+(s.poison?'毒药一瓶':'毒药已用')
      return night && s.heal && knifeNotice?[knifeNotice,stock]:[stock]
    }
    if (role==='预言家') return s.checks.length?s.checks.map(c=>
      '第'+c.day+'夜 '+c.target+'号 '+(c.result==='查杀'?'狼人':'好人')):['尚无查验结果']
    if (role==='守卫') {
      const previous=night?lastGuard:s.guard
      return [previous?'上夜守护：'+previous+'号（'+(night?'本夜':'下夜')+'禁守）':'上夜未守']
    }
    const kind=turn?.kind || f.kind
    const excluded=kind==='elect' || kind==='revote' || kind==='pk' || f.phase==='pk' || f.phase==='stay'
    const eligible=alive && !(excluded && s.stage.includes(human))
    const brief=[(alive?'在场':'已出局')+' · '+(s.badge===human?'持徽':'未持徽'),
      eligible?(s.badge===human && kind!=='elect'?'放逐票 1.5 票':'有投票权 · 1 票'):'无投票权']
    if (role==='猎人') brief.push(gunner===human?'本批可开枪':alive?'普通刀死或放逐后可开枪':'无开枪权')
    return brief
  }
  function frame(phase,title,line,extra={},observer,turn) {
    const f={v:2,version:2,game,seq:++seq,config,day:s.day,phase,alive:[...s.alive],badge:s.badge,
      order:s.order,direction,title,line,quiet,human:human||0,ballots:[...ballots],history:[...history],...extra}
    f.fx??=project(f).fx
    if (human) {
      const role=roles[human]
      let rights=s.alive.includes(human)?'在场':'已离场'
      if (s.badge===human) rights+=' · 持徽'
      if (role==='女巫') rights+=' · '+(s.heal?'解药一瓶':'解药已用')+' · '+(s.poison?'毒药一瓶':'毒药已用')
      if (role==='守卫') rights+=' · 上次'+(s.guard?'守护 '+s.guard+' 号':'未守护')
      if (role==='狼人' && s.alive.includes(human)) rights+=' · 狼队顺序 '+numbers(s.queue.filter(x=>s.alive.includes(x)))
      f.seat={id:human,role,rights,brief:seatBrief(role,turn,f),records:[...records],turn}
      if (role==='女巫') f.seat.potions={heal:s.heal,poison:s.poison}
    } else {
      f.observer={identities:roles,thoughts:[...thoughts],
        potions:{heal:s.heal,poison:s.poison},...observer}
      f.observer.role=project(f,true).reflectionRole
    }
    return f
  }
  const nightFrame = (observer,turn)=>frame('night',prefix()+' · 暗幕','天黑了。',{fx:'night'},observer,turn)
  const titleFor = kind=>kind==='pk'?'平票对决':prefix()+' · '+ACTIONS[kind][0]
  // 仅演示裁判持有临时答案，绝不写入未揭票的快照。
  function* ask(kind,actors) {
    const answers={}
    for (const id of actors) {
      const options=choices(kind,id,s)
      if (own(id) && seq>=joinAt) {
        const audience=['plot','knife'].includes(kind)?'仅狼队':isSpeech(kind)?'全场':'仅裁判'
        const reason=kind==='guard' && s.guard?'上夜已守 '+s.guard+' 号，本夜不可连守。':undefined
        const turn={id:game+'-'+(seq+1),kind,label:ACTIONS[kind][0],audience,choices:options,reason}
        const input=yield night?nightFrame(null,turn):frame('turn',titleFor(kind),'请'+id+'号定案。',{},null,turn)
        answers[id]=input.choice
        remember(turn.label+' · '+label(input.choice))
        if (input.note) remember('私记 · '+input.note)
      } else {
        answers[id]=decide(kind,id,s,options)
        if (own(id)) remember(ACTIONS[kind][0]+' · '+label(answers[id]))
      }
    }
    return answers
  }
  function* speak(kind,actors) {
    for (const id of actors) {
      const ans=yield* ask(kind,[id])
      const line=label(ans[id])
      const {presentation,observer}=annotate(kind,id,s,roles[id])
      const extra={speaker:id,pair:kind==='focus'?actors:undefined,...presentation}
      if (own(id) && seq>=joinAt) {
        delete extra.links
        delete extra.audio
        delete extra.cues
        delete extra.still
      } else if (observer?.quote) thoughts.push({id,day:s.day,kind,quote:observer.quote})
      if (own(id) && seq<joinAt && observer?.quote) remember('私记 · '+observer.quote)
      // 公开点名用于光弦与星盘，不构成投票或裁判事实。
      if (!extra.links) {
        extra.links=[]
        for (const hit of line.matchAll(/(保|相信|金水|怀疑|质疑|踩|查杀|问|对|不信|归票)\s*(\d{1,2})\s*号|(\d{1,2})\s*号\s*(金水|查杀)/g)) {
          const to=Number(hit[2] || hit[3])
          if (to!==id && s.alive.includes(to)) extra.links.push({from:id,to,tone:['保','相信','金水'].includes(hit[1] || hit[4])?'gold':'red'})
        }
      }
      publish(ACTIONS[kind][0],line,id,null,{links:extra.links})
      yield frame(kind,titleFor(kind),line,extra,observer)
    }
  }
  function* vote(kind) {
    const voters=kind==='vote'?s.alive:s.alive.filter(id=>!s.stage.includes(id))
    if (!voters.length) return []
    yield frame('waiting',titleFor(kind),'同时暗投。',{kind,voters,thinking:{seats:voters,label:'深度推演中'}})
    const answers=yield* ask(kind,voters)
    const b=tally(kind,s.alive,answers,s.badge)
    if (kind==='revote') b.changes=b.votes.filter(v=>ballots[0].votes.find(a=>a.id===v.id)?.target!==v.target)
    ballots.push(b)
    const line=!b.leaders.length?'无人得票。':b.leaders.length===1?b.leaders[0]+'号领先。':'票数相同。'
    publish(ACTIONS[kind][0],describeBallot(b),null,b)
    if (kind==='revote') recap.push(prefix()+' · 复票 '+totals(b))
    yield frame('reveal',titleFor(kind)+' · 揭票',line,{kind})
    return b.leaders
  }
  function* badge() {
    if (!s.badge || s.alive.includes(s.badge)) return
    const id=s.badge
    const answers=yield* ask('transfer',[id])
    s.badge=answers[id].target || 0
    const line=s.badge?id+'号交徽给'+s.badge+'号。':id+'号撕徽。'
    publish('警徽',line)
    yield frame('transfer',prefix()+' · 警徽',line,{fx:s.badge?'transfer':'tear',source:id,target:s.badge})
  }
  function* election() {
    let noVoters=false
    const run=yield* ask('run',s.alive)
    const candidates=s.order.filter(id=>run[id].action==='参选')
    const line=candidates.length?numbers(candidates)+'参选。':'无人参选。'
    publish('报名',line)
    yield frame('run',prefix()+' · 警长竞选',line,{candidates})
    yield* speak('campaign',candidates)
    if (candidates.length) {
      const stay=yield* ask('stay',candidates)
      s.stage=candidates.filter(id=>stay[id].action==='留选')
      const list=s.stage.length?numbers(s.stage)+'留选。':'全部退水。'
      publish('退水',list)
      yield frame('stay',prefix()+' · 退水',list,{candidates,stage:s.stage})
      noVoters=s.stage.length===s.alive.length
      const leaders=s.stage.length>1?yield* vote('elect'):s.stage
      s.badge=leaders.length===1?leaders[0]:0
      ballots=[]
    }
    const elected=s.badge?s.badge+'号当选。':(noVoters?'全员留选，无选民。':'')+'本局无警徽。'
    publish('警长',elected)
    yield frame('badge',prefix()+' · 警徽',elected,{target:s.badge})
  }
  function* batch(deaths,morning,noVoters=false) {
    const gone=deaths.map(d=>d.id)
    s.alive=s.alive.filter(id=>!gone.includes(id))
    const phase=morning?'dawn':'exile'
    const line=gone.length?numbers(gone)+(morning?'出局。':'被放逐。'):morning?'平安夜。':noVoters?'全员上台，无选民。平安日。':'平安日。'
    const title=morning?'黎明':'放逐'
    if (morning && gone.length) quiet=0
    gunner=s.alive.length?deaths.find(d=>roles[d.id]==='猎人' && ['刀死','放逐'].includes(d.cause))?.id:undefined
    publish(title,line,null,null,{gone})
    if (!morning && gone.length) recap.push(prefix()+' · '+line)
    if (gone.length) yield frame(phase,prefix()+' · '+title,line,{gone})
    if (gone.length && hasLastWords(phase,s.day)) {
      yield* speak('last',around(gone,deal.last.find(id=>gone.includes(id)),direction,n))
    }
    if (gunner) {
      const id=gunner
      const target=(yield* ask('shot',[id]))[id].target
      gunner=undefined
      if (target) {
        s.alive=s.alive.filter(x=>x!==target)
        quiet=0
        const text=id+'号开枪，'+target+'号出局。'
        publish('猎人',text,null,null,{gone:[target],shot:[id,target]})
        recap.push(prefix()+' · '+text)
        yield frame('shot',prefix()+' · 猎人',text,{shot:[id,target],gone:[target]})
      }
    }
    // 平安批没有遗言或枪权，可在公告中直接显示结清后的空轮数。
    if (!morning) quiet=s.alive.length===s.start?quiet+1:0
    if (!gone.length) yield frame(phase,prefix()+' · '+title,line,{gone})
    const result=verdict(roles,s.alive,goal,morning?0:quiet,{poison:s.poison,recap})
    if (result) {
      if (result==='和局' && quiet===2) recap.push('连续两整轮无减员。')
      publish('终局',result)
      yield frame('end','终局 · '+goal,result+'。',{result,roles,recap,finale:{order:ids(n),goal,nights}})
      return true
    }
    yield* badge()
    return false
  }

  if (preview) yield frame('ready',n+' 席 · '+goal,'全员落座。')
  if (human && s.queue.includes(human)) remember('狼队裁决顺序 '+numbers(s.queue))
  for (s.day=1;s.day<=2*n-2;s.day++) {
    let nightGuard
    lastGuard=s.guard
    packBrief=[]
    knifeNotice=undefined
    night=true
    ballots=[]
    s.order=[]
    s.start=s.alive.length
    s.queue=s.queue.filter(id=>s.alive.includes(id))
    publish('暗幕','入夜。')
    yield nightFrame()
    for (s.round=1;s.round<=2;s.round++) {
      const msg=yield* ask('plot',s.queue)
      const dialogue=s.queue.map(id=>({id,text:label(msg[id])}))
      const lines=dialogue.map(({id,text})=>id+'号 · '+text)
      if (s.queue.includes(human)) {
        const detail='密谋第'+s.round+'轮 · '+lines.join('　')
        remember(detail)
        packBrief.push(detail)
      }
      yield nightFrame({fx:'plot',pack:[...s.queue],title:prefix()+' · 密谋之'+(s.round===1?'一':'二'),line:s.queue.length>1?'狼队密谋。':'孤狼密谋。',pair:s.queue,
        speaker:s.queue[0],quote:dialogue[0].text,detail:lines.slice(1).join('　'),dialogue})
    }
    const knives=yield* ask('knife',s.queue)
    const decision=knifeResult(s.queue,knives)
    s.queue=decision.queue
    s.knife=decision.target
    const knife=s.knife?'刀落'+s.knife+'号。':'空刀。'
    const detail=Object.entries(knives).map(([id,c])=>id+'号'+label(c)).join('，')+'。裁决顺序 '+numbers(s.queue)
    if (s.queue.includes(human)) {
      remember(knife+detail)
      packBrief.unshift(knife+detail)
    }
    const source=decision.judge || s.queue[0]
    yield nightFrame({fx:'knife',source,target:s.knife,pack:[...s.queue],title:prefix()+' · 狼队',line:knife,detail,quote:'刀票已定。',speaker:source})
    const log=[knife,detail]
    let save,poison
    for (const [role,kind] of [['守卫','guard'],['预言家','check'],['女巫','medicine']]) {
      const id=active(role)
      if (!id || (kind==='medicine' && !s.heal && !s.poison)) continue
      if (own(id) && kind==='medicine') {
        if (s.heal) knifeNotice=s.knife?'本夜刀口：'+s.knife+'号':'本夜空刀'
        remember((s.heal?knife:'')+'余药 '+(s.heal?'解药 ':'')+(s.poison?'毒药':''))
      }
      const choice=(yield* ask(kind,[id]))[id]
      const {target,action}=choice
      let line=label(choice)
      if (kind==='guard') {
        nightGuard=target
        s.guard=target
      }
      if (kind==='check' && target) {
        s.checks.push({id,target,day:s.day,result:roles[target]==='狼人'?'查杀':'金水'})
        line+='，'+(roles[target]==='狼人'?'狼人':'好人')
        if (own(id)) remember(line)
      }
      if (action==='救') {s.heal=false; save=target}
      if (action==='毒') {s.poison=false; poison=target}
      log.push(id+'号'+line)
      const clash=legacyClash && !!save && save===nightGuard && action==='救'
      const fx=action==='救'?(clash?'clash':'save'):action==='毒'?'poison':kind==='check'?'inspect':kind
      yield nightFrame({title:prefix()+' · '+role,line:line+'。',speaker:id,source:id,target,clash,
        ...(clash?{guardian:active('守卫')}:{}),
        fx:target?fx:'pass',inspectResult:kind==='check' && target?(roles[target]==='狼人'?'查杀':'金水'):undefined})
    }
    const deaths=legacyClash && s.knife && nightGuard===s.knife && save===s.knife && poison!==s.knife
      ? [...dawn(s.alive,{knife:0,guard:nightGuard,save,poison}),{id:s.knife,cause:'奶穿死'}].sort((a,b)=>a.id-b.id)
      : dawn(s.alive,{knife:s.knife,guard:nightGuard,save,poison})
    // 仅归档已结清的夜间事实，救治与同守同救须按死因分开。
    nights.push({day:s.day,knife:s.knife,guard:nightGuard,save,poison,deaths,check:s.checks.find(c=>c.day===s.day)})
    recap.push(prefix()+' · '+log.join('　')+'　'+(deaths.map(d=>d.id+'号'+d.cause).join('，')||'平安夜'))
    night=false
    if (yield* batch(deaths,true)) return
    first=first?around(s.alive,first%n+1,1,n)[0]:deal.first.find(id=>s.alive.includes(id))
    s.order=around(s.alive,first,direction,n)
    publish('轮序',(direction===1?'顺行':'逆行')+' · '+numbers(s.order))
    if (s.day===1 && config.sheriff) yield* election()
    yield* speak('speak',s.order)
    if (config.focus && s.alive.length>=4) {
      const pair=mutual(s.alive,yield* ask('invite',s.alive))
      if (pair.length) yield* speak('focus',s.order.filter(id=>pair.includes(id)))
    }
    let leaders=yield* vote('vote')
    const noVoters=leaders.length===s.alive.length
    if (leaders.length>1) {
      s.stage=leaders
      yield* speak('pk',s.order.filter(id=>leaders.includes(id)))
      leaders=yield* vote('revote')
    }
    if (yield* batch(leaders.length===1?[{id:leaders[0],cause:'放逐'}]:[],false,noVoters)) return
    direction*=-1
  }
}
