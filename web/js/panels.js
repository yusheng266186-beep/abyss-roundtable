import {ACTIONS,SELF,GODS,GPT_MODELS,MODELS,JUDGE_VOICE,resolveVoiceMode,validate,ids,numbers,isSpeech} from './protocol.js'
import {icon,bottles,safe,corners,spirit,wave} from './icons.js'
import {constellationGraph,voteBars,factionRings,directorRoster,directorNights,nightCard,seatRadar,matchRatings,profileRating,finaleMvp,finaleRoster,
  finaleNights,finaleTurns,finaleTimeline,finaleAwards,face,mentions,mindBadges,
  seriesTrend,seriesPodium,seriesLeaderboard,percent,modelFull,substituteLabel} from './charts.js'
import {RATING_VERSION} from './scoring.js'
import {idlePose} from './stage.js'
import {assetUrl} from './assets.js'
import {accordion,toggle,teacherButton,teacherForm} from './controls.js'
import {finaleTime} from './sfx.js'

export {safe}
const closeButton='<button class="close" data-do="close">收起 '+icon('fold')+'</button>'
const stamp=mark=>'<i class="stamp">'+icon(mark)+'</i>'
export const heading=(mark,title,sub='')=>corners+`<div class="sheet-title">${stamp(mark)}<h2>${safe(title)}</h2>
  <small>${safe(sub)}</small>${closeButton}</div>`
const chip=(mark,text)=>`<span>${icon(mark)}${safe(text)}</span>`
const empty=text=>`<p class="empty">${icon('轮次')}${text}</p>`
const ballots=f=>f.history.filter(h=>h.ballot)
export const changes=b=>(b.changes || []).map(v=>v.id+'号改'+(v.target?'投'+v.target+'号':'弃票')).join('　')
// 只读刚刚公开的最后一轮，复票时不累计初票。
export function seatVote(f,id) {
  if (f.phase!=='reveal' || f.fx!=='reveal') return {tally:'',state:''}
  const ballot=f.ballots.at(-1)
  const vote=ballot.votes.find(v=>v.id===id),total=ballot.totals[id]
  const changed=ballot.changes?.some(v=>v.id===id)
  const label=vote?(changed?icon('改票'):'')+(vote.target?'→ '+safe(vote.target)+'号'+(vote.weight===1.5?' ×1.5':''):'弃票'):
    f.alive.includes(id)?'无票权':''
  const tally=total>0?'<span class="vote-tally'+(ballot.leaders.includes(id)?' lead':'')+'">'+safe(total)+' 票</span>':''
  return {total,tally,state:label?'<span class="state">'+label+'</span>':''}
}

const eventIcon=h=>h.shot?'枪决':h.ballot?(h.ballot.changes?.length?'改票':'亮票'):
  /遗言/.test(h.title)?'遗言':/警徽|警长|竞选/.test(h.title)?(h.line.includes('撕徽')?'撕徽':'警徽'):
  /对质|对决/.test(h.title)?'对质':h.speaker?'voice':/放逐/.test(h.title)?'放逐':/夜/.test(h.title)?'轮次':'bright'

function record(f,h,line=h.line,person=h.speaker) {
  const mark=eventIcon(h),seat=person && f.config.seats[person-1]
  const label=h.shot?'枪决':h.title.split(' · ').at(-1)
  const targets=mentions([h]).map(l=>{
    const name=l.tone==='gold'?'支持':'质疑'
    return `<span class="${l.tone==='gold'?'support':'doubt'}">${icon(name)}${name} ${l.to} 号</span>`
  }).join('')
  return `<article class="entry" data-mark="${mark}"><i>${icon(h.title.includes('夜')?'轮次':'bright')}</i>
    <header>${seat?`<b class="coin">${person}</b>${icon(face(f,person) || (f.alive.includes(person)?'在场':'离场'))}${safe(modelFull(seat.model))}`:''}
      <small>第 ${h.day} 轮</small><em>${icon(mark)}${safe(label)}</em></header>
    <p>${safe(line)}</p>${targets?'<div class="chips">'+targets+'</div>':''}</article>`
}
const thread=list=>'<div class="thread">'+list.join('')+'</div>'
export function watermark(role,id,view) {
  const name=role?spirit[role]:idlePose(id,view).asset
  const url=assetUrl('assets/art/'+name+'.webp')
  if (!url) return ''
  const remote=url.startsWith('https://')?' crossorigin="anonymous" referrerpolicy="no-referrer"':''
  return `<img class="watermark ${role?'spirit':'coat'}" alt=""${remote} src="${safe(url)}">`
}
function thoughtTrail(f,id) {
  if (!f.identities) return ''
  const thoughts=(f.thoughts || []).filter(t=>t.id===id && t.quote && ACTIONS[t.kind])
  if (!thoughts.length) return ''
  const groups={all:'全部',speech:'发言',vote:'投票与竞选',skill:'技能与夜行'}
  const category=kind=>isSpeech(kind)?'speech':['run','stay','elect','vote','revote'].includes(kind)?'vote':'skill'
  const present=new Set(thoughts.map(t=>category(t.kind)))
  const filters=thoughts.length>3 && present.size>1?
    '<div class="thought-filters" role="group" aria-label="筛选心声">'+Object.entries(groups).map(([key,name])=>
      `<button data-thought-filter="${key}" aria-pressed="${key==='all'}" ${key!=='all' && !present.has(key)?'disabled':''}>${name}</button>`
    ).join('')+'</div>':''
  return '<h3>'+icon('密录')+'心声轨迹　·　仅导演</h3>'+filters+thoughts.map(t=>
    `<article class="secret" data-thought-group="${category(t.kind)}"><div class="mind-heading">
      <small>第 ${safe(t.day)} 天 · ${ACTIONS[t.kind][0]}</small>${mindBadges(t)}</div><p>${safe(t.quote)}</p></article>`
  ).join('')
}

export function profile(f,id,canJoin) {
  const seat=f.config.seats[id-1],gone=f.history.find(h=>h.gone?.includes(id))
  const role=face(f,id),alive=f.alive.includes(id)
  const status=[
    role?chip(role,role):'',chip(alive?'在场':'离场',alive?'在场':(gone?'第 '+gone.day+' 轮':'')+'出局'),
    f.badge===id?chip('警徽','警长'):'',f.human===id?chip('真人','真人'):''
  ].join('')
  const speeches=f.history.filter(h=>h.speaker===id).map(h=>record(f,h))
  const votes=ballots(f).map(h=>{
    const b=h.ballot,v=b.votes.find(v=>v.id===id)
    const from=b.votes.filter(v=>v.target===id).map(v=>v.id+'号'+(v.weight>1?' ×1.5':''))
    const action=!v?(b.excluded.includes(id)?'无票权':'已离场'):v.target?'投 '+v.target+'号 × '+v.weight:'弃票'
    return record(f,h,(b.changes?.some(c=>c.id===id)?'改票 · ':'')+action+'　／　收到 '+(from.join('、') || '0 票'))
  })
  return heading('卷宗',id+' 号 · 角色档案','第 '+f.day+' 轮')+`<div id="scroll">
    <div class="portrait">${watermark(role,id,f)}
      <div class="chops">${stamp(role || '卷宗')}<strong>${safe(modelFull(seat.model))}</strong></div>
      <div class="voice-line">${icon('voice')}${safe(seat.voice)}声线 ${wave}</div>
      <div class="chips">${status}</div>
    </div>
    ${profileRating(f,id)}
    ${canJoin && alive?`<button class="join" data-join="${id}">${icon('真人')}接管此席亲自玩</button>`:''}
    ${role==='女巫' && f.identities && f.potions?bottles(f.potions):''}
    ${f.seat?.id===id?`<button class="join" data-do="own">${icon('密录')}本席密录 · 仅本席可见</button>`:''}
    ${seatRadar(f,id)}
    <h3>${icon('对话')}公开发言</h3>${speeches.length?thread(speeches):empty('尚未发言')}
    <h3>${icon('亮票')}历轮投票与收票</h3>${votes.length?thread(votes):empty('尚未亮票')}
    ${thoughtTrail(f,id)}
    </div>`
}

// 私屏密录单独打开，不把身份或私记写入可共享的角色档案。
export function journal(view) {
  const {seat}=view
  return heading('密录',seat.id+' 号 · 本席密录','仅本席可见')+`<div id="scroll">
    <div class="portrait">${watermark(seat.role,seat.id,view)}<h3>${icon(seat.role)}${safe(seat.role)}</h3>
    <p>${safe(seat.rights)}</p>${seat.potions?bottles(seat.potions):''}</div>
    ${seat.records.map(t=>`<article class="secret"><p>${safe(t)}</p></article>`).join('') || empty('暂无记录')}</div>`
}

function matrix(f,day) {
  const list=ballots(f).reverse().map(({title,ballot:b,day},i)=>{
    const leaders=b.leaders.length?numbers(b.leaders)+' · '+b.totals[b.leaders[0]]+'票':b.votes.length?'全弃':'无票权'
    const changed=b.changes?.length?`<em>${icon('改票')}改票 ${b.changes.length}</em>`:''
    const label=`<strong>${safe(title)}</strong><span title="${safe(leaders)}">${safe(leaders)}</span>${changed}`
    return accordion(label,voteBars(b,f,day),'ballot',i===0)
  })
  return `<div class="atlas">${constellationGraph(f,day)}<section><h3>${icon('亮票')}历轮票型</h3>
    ${list.join('') || empty('尚未揭票。所有有效选票将一次公布。')}</section></div>`
}
export function museum(f) {
  const c=f.config,goal=validate(c).goal
  const card=(mark,title,text)=>`<article>${icon(mark)}<div><header>${safe(title)}</header><p>${safe(text)}</p></div></article>`
  const rules=goal==='屠城'?'好人全部出局，狼人胜。':'有狼存活且神职或平民全灭，狼人胜。'
  const witch=c.gods.includes('女巫'),guard=c.gods.includes('守卫')
  return '<section class="museum">'+
    card(goal,goal+' · '+c.n+' 席',c.wolves+' 狼　'+c.gods.join('、')+'　'+c.villagers+' 民')+
    card('天平','胜负裁决','整批遗言、枪决等结清后，全灭判和，清狼判好人胜。'+rules+'未分胜负且连续两整轮无减员则和局。')+
    card('空轮','方案 A · 提前判狼胜','存活狼人严格多于存活好人，且猎人和仍有毒药的女巫均不在场时，狼人提前获胜。人数相等不提前判胜。')+
    card('警徽',f.badge?f.badge+' 号持徽':'警长 · '+(c.sheriff?'开启':'关闭'),c.sheriff?
      '竞选票每人一票，唯一最高正票当选，平票或全员留选无选民则无徽。警长有票权时，放逐与复投计 1.5 票。离场可交徽或撕徽，并可提前公开约定交/撕徽暗号无声传递查验结果。':'本局无警徽，所有有效选票等权。')+
    card('亮票','亮票与复投','暗投齐备后同时揭票。最高正票并列者对决，台下复投一次。全弃、再平或全员上台无选民，均为平安日。')+
    card('对质','焦点对质 · '+(c.focus?'开启':'关闭'),c.focus?'至少 4 人在场且仅有一对互邀时，两席按轮序对质。':'常规发言后不进行暗邀和对质。')+
    card('狼人','狼队密谋与刀票','多狼按队序轮流说两轮，孤狼一轮。随后同时暗投，全弃为空刀。最高正票并列才加时一轮并重投一次，仍平票由队序中首个投给并列目标的活狼裁决并移至队尾。')+
    (witch?card('女巫','双瓶 · 自救'+c.self,'解药、毒药各一瓶，每夜限用其一。只能救当夜刀口，不可自毒。无解药时看不到刀口，也不知道是否空刀。'):'')+
    (guard?card('守卫','守护','可自守，不可连续两夜守同一席，空守打断连守。守护不能抵挡毒药。'):'')+
    card('遗言','遗言建议','首夜直接死者和每天被放逐者各有一次，建议 40～70 字。枪下死者无遗言。')+
    card('守卫','同守同救 · 平安',(guard && witch?'':'本局缺少女巫或守卫，不会触发。')+'同一人同时被守卫守护和女巫解药救治时平安存活，不再触发奶穿。')+
    (c.gods.includes('猎人')?card('猎人','离场反击','刀死或被放逐可开枪，毒死不能开枪。枪下死者无遗言。'):'')+
    card('voice','不限时思考 · 法官 '+(c.judgeVoice || JUDGE_VOICE),'各席思考与行动均不限时，等本回合全部定案后再推进。')+'</section>'
}
function logTimeline(f,filter) {
  const options=[['all','全部'],['key',f.identities?'关键动作':'关键转折']]
  if (f.identities) options.push(['night','仅夜间暗战'])
  options.push(['speech','公开发言'])
  if (!options.some(([key])=>filter===key)) filter='all'
  const bar='<div class="timeline-filters" role="group" aria-label="筛选卷宗">'+options.map(([key,label])=>
    `<button data-timeline="${key}" aria-pressed="${filter===key}">${label}</button>`).join('')+'</div>'
  const nights=new Map(directorNights(f).map(n=>[n.day,n]))
  const days=[...new Set([...f.history.map(h=>h.day),...nights.keys()])].sort((a,b)=>a-b)
  const show=h=>{
    if (filter==='speech') return !!h.speaker
    if (filter==='night') return false
    if (filter==='key') {
      if (h.ballot) return !f.identities
      return !h.speaker && (h.shot || /黎明|警长|警徽|放逐/.test(h.title))
    }
    return true
  }
  const rounds=days.map(day=>{
    const rows=f.history.filter(h=>h.day===day && show(h))
    const body=rows.map(h=>record(f,h))
    const night=nights.get(day)
    if (night && filter!=='speech') {
      const start=rows.findIndex(h=>h.title.includes('暗幕'))
      body.splice(start+1,0,nightCard(f,night))
    }
    return body.length?`<section data-log-day="${day}"><h3>第 ${day} 轮</h3>${thread(body)}</section>`:''
  }).join('')
  return bar+'<div id="scroll">'+(rounds || empty(filter==='all'?'全员落座，等待入夜。':'暂无符合条件的记录。'))+'</div>'
}

export function logPanel(f,tab=f.identities?3:1,filter='all',day) {
  const tabs=[[1,'星盘','关系星盘与票型'],[0,'对话','时间线卷宗流'],[2,'天平','规则与道具馆']]
  if (f.identities) tabs.unshift([3,'轮次','逐夜暗战'])
  if (!tabs.some(([i])=>i===tab)) tab=1
  const head='<div class="log-head">'+heading('log','战局卷宗',f.result?'终局复盘':f.identities?'上帝透视':'公开记录')+
    factionRings(f)+'</div>'+directorRoster(f)+
    '<div class="tabs">'+tabs.map(([i,key,name])=>`<button data-tab="${i}" class="${tab===i?'selected':''}">${icon(key)}${name}</button>`).join('')+
    '</div>'
  if (tab===0) return head+logTimeline(f,filter)
  const body=tab===1?matrix(f,day):tab===2?museum(f):
    directorNights(f).toReversed().map(n=>nightCard(f,n,true)).join('') || empty('暂无夜间记录，行动定案后将在这里显示。')
  return head+'<div id="scroll">'+body+'</div>'
}

export const hallTabs=[['setup','自由组局'],['live','真实对局与录像']]
export function hall(cloud) {
  const tabs=cloud && !cloud.unlocked?hallTabs.filter(([key])=>key==='live'):hallTabs
  const teacher=cloud?.gateway && !cloud.spectator
  return corners+`<div class="sheet-title">${stamp('setup')}<h2>剧场大厅</h2>
    <div class="tabs" role="tablist" aria-label="剧场大厅">${tabs.map(([key,name])=>
      `<button id="tab-${key}" role="tab" data-hall="${key}" aria-controls="hall-body">${icon(key)}${name}</button>`).join('')}</div>${teacher?teacherButton(cloud.unlocked):''}${closeButton}</div>
    ${teacher && !cloud.unlocked?`<template id="teacher-prompt">${teacherForm()}</template>`:''}
    <div id="hall-body" role="tabpanel"></div>`
}

export function validText(d) {
  const {errors,goal}=validate(d)
  return errors.length?errors.join('，'):goal+'　'+d.wolves+' 狼 · '+d.gods.length+' 神 · '+d.villagers+' 民'
}
export function balance(d) {
  const counts=[d.wolves,d.gods.length,d.villagers].map(x=>Math.max(0,Math.min(12,x)))
  const sum=counts.reduce((a,b)=>a+b,0) || 1,goal=validate(d).goal
  let x=0
  return `<strong>${icon('天平')}阵营天平</strong><svg viewBox="0 0 450 16" aria-label="狼、神、民人数比例">
    ${counts.map((count,i)=>{
      const width=count/sum*450
      const segment=`<rect x="${x}" width="${Math.max(0,width-3)}" y="1" height="14" rx="4" fill="${['#ed806c','#f0cb8e','#71c5c8'][i]}"/>`
      x+=width
      return segment
    }).join('')}</svg><span>${counts.map((n,i)=>'<b>'+['狼','神','民'][i]+' '+n+'</b>').join('')}</span><em>${icon(goal)}${goal}</em>`
}
function stepper(key,label,n,max) {
  const step=(by,text,mark)=>`<button data-step="${by}" aria-label="${text}${label}" ${(by<0?n<=1:n>=max)?'disabled':''}>${icon(mark)}</button>`
  return `<strong>${label}</strong><div class="stepper" data-count="${key}" data-max="${max}">
    ${step(-1,'减少','减')}<output>${n}</output>${step(1,'增加','加')}</div>`
}
export function setupPanel(d,assigned,perspective='god',online) {
  const remote=online?.remote
  const voiceMode=resolveVoiceMode(online || {})
  const locked='真人对局默认共屏，身份倒影已为公平锁定'
  const opt=(key,v,selected,text=v)=>`<button class="${selected?'selected':''}" data-key="${key}" data-value="${v}" aria-pressed="${selected}"
    ${remote && key==='seat'?'disabled':''}
    ${key==='perspective' && assigned?'aria-disabled="true" title="'+locked+'"':''}>${text}</button>`
  const skills=['逐夜查验','救治与毒杀','离场反击','守护一席']
  const see=!assigned && perspective==='god'
  const disabled=validate(d).errors.length?'disabled':''
  const options=online?`<div class="row broadcast">
    <strong>${icon('live')}节奏模式</strong><div class="segments">${opt('pace','manual',online.pace==='manual','手动步进')}${opt('pace','auto',online.pace==='auto','自动演播')}</div>
    <strong>${icon('voice')}本地配音</strong><div class="segments">${opt('voiceMode','deferred',voiceMode==='deferred','赛后配音')}${opt('voiceMode','realtime',voiceMode==='realtime','实时配音')}${opt('voiceMode','off',voiceMode==='off','纯字幕')}</div>
    ${toggle('memory','跨局经验记忆',online.memory!==false,true)}</div>`:''
  return `<div class="setup-body"><div class="ruleset">
      <div class="row"><strong>人数</strong><div class="segments">${ids(8).map(i=>opt('n',i+4,d.n===i+4)).join('')}</div>
      ${stepper('wolves','狼人',d.wolves,4)}${stepper('villagers','平民',d.villagers,6)}</div>
      <div class="row"><strong>女巫自救</strong><div class="segments">${SELF.map(x=>opt('self',x,d.self===x)).join('')}</div>
      ${toggle('focus','焦点对质',d.focus,true)}${toggle('sheriff','警长',d.sheriff,true)}</div>
      <div class="row"><strong>开局视角</strong><div class="segments">${opt('perspective','god',see,'上帝透视')}${opt('perspective','blind',!see,'盲猜观战')}</div>
        <small class="view-hint">${remote?'远程开局仅限 AI 席位':assigned?icon('锁定')+locked:'盲猜观战支持中途点人接管'}</small></div>
      <div id="balance">${balance(d)}</div></div>
      <div class="altars">${GODS.map((x,i)=>opt('gods',x,d.gods.includes(x),watermark(x)+icon(x)+'<b>'+x+'</b><small>'+skills[i]+'</small>')).join('')}</div></div>
      <div class="cast-title"><strong>${remote?'模型阵容':icon('真人')+'真人接管'}</strong>${remote?'':opt('seat','random',assigned==='random','随机入席')}<small>${remote?'':'再点取消 · '}模型与性别分别抽签，声线和背影按性别匹配</small>
        ${d.n===GPT_MODELS.length?opt('gpt','nine',GPT_MODELS.every(name=>d.seats.some(s=>s.model===name)),'GPT 专场'):''}
        <small>法官 · ${safe(d.judgeVoice || JUDGE_VOICE)}</small></div>
      <div id="cast-list">${d.seats.map(({id,model,voice})=>`<div>${opt('seat',id,assigned===id,
        `<em class="coin">${id}</em><span>${assigned===id?icon('真人')+'真人接管':safe(modelFull(model))}</span><small>${safe(voice)}${wave}</small>`)}
        <select data-model-seat="${id}" aria-label="第 ${id} 席选择模型">
          ${MODELS.map(name=>`<option value="${safe(name)}"${name===model?' selected':''}>${safe(modelFull(name))}</option>`).join('')}
        </select></div>`).join('')}</div>
      ${options}
      ${accordion(icon('天平')+'当前板子规则速览',museum({config:d}),'rule-preview')}
      <div class="row start"><span id="valid" role="status">${validText(d)}</span>
        ${online?`<button class="submit" data-do="launch" ${disabled}>开启真实 AI 对局 ${icon('next')}</button>`:
        '<small>请用启动器提供的一次性导演入口开局</small><button data-do="reconnect">重新连接</button>'}</div>`
}

const reflectionText=text=>text?`<p class="review-reflection"><b>深度反思</b>${safe(text)}</p>`:''

export function reviewSection(f) {
  if (f.phase!=='end' || !f.postgame?.length) return ''
  const entries=f.postgame.toSorted((a,b)=>a.id-b.id)
  const play=(id,label)=>`<button data-review="${safe(id)}" aria-pressed="false">${icon('auto')}${label}</button>`
  return `<h3>${icon('voice')}全员赛后复盘与心得
    ${entries.some(item=>item.audio)?play('all','按顺序连续播报全员赛后复盘'):''}</h3>
    <div class="review-grid">${entries.map(({id,model,role,speech,reflection,lessons,audio,execution})=>
      `<article data-review-seat="${safe(id)}">
        <header class="row"><b class="coin">${safe(id)}</b><strong>${safe(modelFull(model))}</strong>
          <span class="chips">${chip(role,role)}</span>
          ${audio?play(id,'播放原声'):'<small>仅文字</small>'}</header>
        ${execution?.crossModelSubstituted?`<p class="substitute">复盘替补代打 · ${safe(execution.actualModel)}</p>`:
          substituteLabel(f,id)?`<p class="substitute">${safe(substituteLabel(f,id))}</p>`:''}
        <p>${safe(speech)}</p>
        ${reflectionText(reflection)}
        <div class="chips"><small>${execution?.crossModelSubstituted || substituteLabel(f,id)?'仅供本局复盘':'下局经验'}</small>${lessons.map(line=>`<span>${safe(line)}</span>`).join('')}</div>
      </article>`).join('')}</div>`
}

export function report(f,stream,live=false,cloud) {
  if (!f.result) return f.phase==='reveal'?'<button data-do="matrix">'+icon('亮票')+'查看完整票型</button>':''
  const ratings=matchRatings(f)
  return corners+`<div class="scroll-title">${stamp('勋章')}<h2>盐湖真相复盘馆</h2><small id="review-status">${f.postgame?.length?f.postgame.length+' 席复盘可回看':icon('趋势')+'逐轮存活与减员'}</small>
    <button data-do="matrix">${icon('星盘')}关系星盘</button>
    ${stream?'':'<button data-do="restart">'+icon('replay')+(live?'本局录像':'重演本局')+'</button>'}
    ${stream || cloud && !cloud.unlocked?'':'<button data-do="setup">开启新局 '+icon('next')+'</button>'}
    <button data-do="recap" aria-controls="recap" aria-expanded="false">${icon('fold')}<span>展开复盘</span></button></div>
    <div class="recap" id="recap" inert>
      ${finaleMvp(f,ratings)}
      <h3>${icon('卷宗')}全席身份与命运 <small>点选底牌查看角色档案</small></h3>${finaleRoster(f,ratings)}
      ${scoringRules([ratings.version],ratings.version)}
      <div id="postgame">${reviewSection(f)}</div>
      <section>${finaleTimeline(f)}${finaleAwards(f)}</section>
      <div class="columns"><div><h3>${icon('轮次')}逐夜行动与实际死因</h3>${finaleNights(f) || empty('暂无逐夜记录')}</div>
      <div><h3>${icon('亮票')}票型演变与关键转折</h3>${finaleTurns(f) || empty('暂无白天转折')}</div></div></div>`
}
export function ceremony(f) {
  if (f.fx==='night') return '<div class="chapter">第 '+f.day+' 夜　·　暗幕</div>'
  if (!f.result) return ''
  const title={'好人胜':'晨光重返盐湖','狼人胜':'血月淹没盐湖','和局':f.quiet===2?'连续两整轮无减员':'无人幸存'}
  return '<div class="declaration"><small>第 '+f.day+' 轮　／　'+safe(title[f.result])+'</small><h2>'+safe(f.result)+'</h2></div>'
}
export const finalDelay=f=>finaleTime(f.config.n,f.result)+'s'

// 联机演播台各区独立更新，体检和轮次变化不打断录像馆滚动。
export function livePanel(cloud) {
  const diagnosis=cloud && !cloud.unlocked?'':`<section class="diagnosis"><div class="row">
    <h3>${icon('审计')}系统体检</h3><small>常规检查读取${cloud?'家里主机':'本机'}状态，主动探活会实际调用模型</small>
    ${cloud?'<button class="secondary" data-do="cloudSync">同步录像与合集</button>':''}
    <button class="secondary" data-do="probe">${icon('live')}主动探活</button></div>
    <div id="lamps">${cloud?'正在读取家里主机状态…':'正在读取本机状态…'}</div></section>`
  return diagnosis+`<div class="broadcast-desk"><section><h3>${icon('live')}联机演播台</h3><div id="session"></div>
      ${!cloud || cloud.unlocked?accordion(icon('密录')+'模型跨局经验库','<div id="model-memory">展开查看个人经验</div>','memory-library'):''}</section>
    <section><h3>${icon('recording')}历史真实录像馆<button data-do="reload">${icon('replay')}刷新</button></h3>
    <div id="archive">正在读取录像…</div></section></div>`
}

const providers={codex:'OpenAI Codex',agy:'Antigravity · agy',codebuddy:'CodeBuddy','codebuddy-intl':'CodeBuddy 海外',doubao:'豆包 CLI'}
export function healthLamps({cli,tts},probes={}) {
  const lamp=(name,ok,status,detail)=>`<div class="lamp ${ok?'lit':'dim'}">
    <b><i></i>${name}</b><span>${safe(status)}</span><small>${safe(detail)}</small></div>`
  const entries=Object.entries(providers).filter(([key])=>key in (cli || {}))
  const models=entries.map(([key,name])=>{
    const {pool,authMarker,executable,probe=probes[key]}=cli[key] || {}
    const ready=executable && (pool?pool.script && pool.available>0:authMarker)
    const status=!executable?'未安装':probe!==undefined?(probe?'探活通过':'探活失败'):ready?'就绪':'待检查'
    const detail=pool?'独立槽位 '+(pool.available??'—')+' / '+(pool.slots??'—')+' · '+(pool.busy?'锁占用':'锁空闲'):
      authMarker?'已发现登录凭据':'未发现登录凭据'
    return lamp(name,executable && (probe??ready),status,detail)
  })
  const ready=tts.ok && tts.ready
  const engine=tts.model?.includes('Ming')?'Ming-3.0':'Qwen3-TTS'
  models.push(lamp(engine,ready,ready?'就绪':tts.standby?'按需加载':'字幕降级',(tts.device || engine)+' · 队列 '+(tts.queueLength??'—')))
  return models.join('')
}

export function sharePanel({links,human,lanOrigins=[]},origin) {
  if (!links.public) return ''
  const targets=[location.origin,...lanOrigins]
  const destination=lanOrigins.length?`<div class="targets"><small>链接地址</small>${targets.map((url,i)=>
    `<button data-origin="${safe(url)}" aria-pressed="${origin===url}">${i?safe(url):'本机'}</button>`).join('')}</div>`:
    '<small>仅限本机 · 跨设备请以 HOST=0.0.0.0 启动</small>'
  const row=(key,label,hint)=>`<div class="row invitation share-${key}"><div><b>${icon(key==='seat'?'锁定':'view')}${label}</b>
    <small>${hint}</small></div><button data-copy="${key}" aria-label="复制${label}">${icon('复制')}复制</button>
    <button data-open="${key}" aria-label="新窗口打开${label}">${icon('打开')}打开</button></div>`
  return destination+row('public','学生盲猜 / 教室共屏链接','仅收公开信息，可投大屏')+
    (links.seat?row('seat','真人独立设备私屏链接',human+' 号 · 仅在独立设备打开，勿投大屏'):'')
}

const gameStatus={idle:'空闲',running:'运行中',ended:'已结束',stopped:'已终止',failed:'故障停局'}
export function sessionPanel(state,watching,origin) {
  const {status,fault,day,pace,human,blindStart,recordingError}=state
  const running=status==='running'
  const mode=pace?.paused?'已暂停':pace?.mode==='auto'?'自动演播':'手动步进'
  const title=fault?.retryable?'故障待重试':running && state.phase==='end'?'正在整理赛后复盘':gameStatus[status]
  const detail=day?`第 ${day} 轮 · ${human?'真人共屏':blindStart?'盲猜观战':'导演透视'} · ${mode} ${pace.speed}×`:'可在自由组局开启真实 AI 对局'
  return `<div class="row status-line"><strong>${title}</strong><small>${detail}</small></div>
    ${fault?`<p class="danger">${safe(fault.message)}</p>`:''}
    ${recordingError?`<p class="danger">${safe(recordingError)}</p>`:''}
    <div class="row live-actions">
      ${running && fault?.retryable?'<button class="submit" data-do="retry">'+icon('replay')+'断点重试</button>':''}
      ${running?'<button class="secondary" data-do="resumeLive">'+icon('live')+(watching?'返回直播':'接回直播')+'</button>':''}
      ${running?'<button class="danger" data-do="terminate">终止本局</button>':'<button class="secondary" data-hall="setup">自由组局 '+icon('next')+'</button>'}
    </div>${sharePanel(state,origin)}`
}

function memoryReview({speech,reflection,lessons}) {
  return (speech?`<p><b>赛后发言</b>${safe(speech)}</p>`:'')+reflectionText(reflection)+
    (lessons?.length?`<p><b>心得</b>${lessons.map(safe).join('　')}</p>`:'')
}

function memoryRound(round,index,group) {
  const {date,board,days,result,self,recap=[],tableSummary=[]}=round
  const score=seat=>[Number.isFinite(seat.score)?seat.score+' 分':'',seat.grade,seat.title]
    .filter(Boolean).map(safe).join(' · ')
  const label=round.seatId?'旧局 '+round.game.slice(0,8)+' · '+round.seatId+' 号':index?(index+1)+' 局前':'上局'
  const table=tableSummary.map(item=>{
    const outcome=result==='和局'?'和':item.won?'胜':'负'
    return accordion(`<strong>${safe(modelFull(item.model))}</strong> ${safe(item.role)} · ${outcome} · ${score(item)}`,
      memoryReview(item),'memory-seat')
  }).join('')
  return `<details class="memory-round" name="rounds-${group}">
    <summary><span>${label} · ${safe(self.role)} · ${safe(result)}　${score(self)}
      <small>${safe(date?.slice(0,10) || '')}　${safe(board)} · ${safe(days)} 天</small></span>${icon('fold')}</summary>
    <div class="fold-body">
      ${self.comment?`<p><b>本席评分</b>${score(self)}　${safe(self.comment)}</p>`:''}
      ${memoryReview(self)}
      ${recap.length?accordion('逐轮战报',recap.map(line=>`<p>${safe(line)}</p>`).join(''),'memory-recap'):''}
      ${table?`<h4>全场赛后发言 · 其他 ${tableSummary.length} 席</h4>${table}`:''}
    </div></details>`
}

// 一个展开区只挂载当前页，翻页及收起立即释放之前的正文。
export function memoryPage(row,group,kind,page=0) {
  const list=row[kind] || []
  const limit=kind==='rounds'?3:24
  const start=page*limit,end=Math.min(start+limit,list.length)
  const items=list.slice(list.length-end,list.length-start).reverse()
  const content=kind==='rounds'?items.map((round,i)=>memoryRound(round,start+i,group)).join(''):
    `<ol start="${start+1}">${items.map(line=>`<li>${safe(line)}</li>`).join('')}</ol>`
  const move=(index,label)=>`<button data-memory-page="${index}">${label}</button>`
  return content+(list.length<=limit?'':`<div class="row">${start?move(page-1,'较新一页'):''}
    <small>${start+1}～${end} / ${list.length}</small>${end<list.length?move(page+1,'较早一页'):''}</div>`)
}

export function memoryPanel(data) {
  const entries=Object.entries(data)
  if (!entries.length) return empty('尚无跨局经验')
  const lazy=entries.reduce((n,[,r])=>n+(r.rounds?.length || 0),0)>3
  return `<div class="row"><small>开局按模型读取 · 完整历史对局与全部心得</small>
    <button class="danger" data-clear="">清空全部经验</button></div>`+
    entries.map(([model,row],group)=>{
      const {games,lessons=[],lastSummary,rounds=[]}=row
      const fold=(kind,label)=>`<details data-memory-group="${group}" data-kind="${kind}" name="memory-pages">
        <summary>${label}${icon('fold')}</summary><div class="fold-body"></div></details>`
      const history=rounds.length?(lazy?fold('rounds','逐局复盘 · '+rounds.length+' 席次'):memoryPage(row,group,'rounds')):
        lastSummary?`<small>上局 · ${safe(lastSummary.role)} · ${safe(lastSummary.result)} · ${safe(lastSummary.date?.slice(0,10) || '')}</small>`:''
      const label='通用心得 · '+lessons.length
      return `<article>
      <header class="row"><strong>${safe(modelFull(model))}</strong><small>累计 ${safe(games)} 局</small>
        <button class="danger" data-clear="${safe(model)}">清空</button></header>
      ${rounds.length<games?'<small>部分早期对局未保留完整复盘</small>':''}${history}
      ${lessons.length?(lessons.length>24?fold('lessons',label):
        accordion(label,memoryPage(row,group,'lessons'),'memory-lessons',!rounds.length)):''}
    </article>`
    }).join('')
}

export function mountMemory(target,data) {
  target.innerHTML=memoryPanel(data)
  const models=Object.values(data)
  for (const fold of target.querySelectorAll('[data-memory-group]')) {
    const {kind,memoryGroup}=fold.dataset
    const body=fold.querySelector('.fold-body')
    const show=page=>{body.innerHTML=memoryPage(models[memoryGroup],memoryGroup,kind,page)}
    fold.ontoggle=()=>{if (fold.open) show(0); else body.replaceChildren()}
    fold.onclick=e=>{
      const page=e.target.closest('[data-memory-page]')?.dataset.memoryPage
      if (page==null) return
      show(Number(page))
      fold.querySelector('summary').scrollIntoView({block:'nearest'})
    }
  }
}

function watchButtons(game,publicOnly,cloud) {
  const id=safe(game)
  if (cloud && !cloud.gateway && cloud.offline?.replays && !cloud.offline.replays.some(item=>item.game===game)) {
    return '<small>本局仅收录战报数据</small>'
  }
  const canDirector=!publicOnly && (!cloud || cloud.unlocked || (cloud.demo && cloud.offline?.directorGames?.includes(game)))
  return (canDirector?`<button data-watch="director" data-game="${id}">${icon('view')}全知回放</button>`:'')+
    `<button data-watch="public" data-game="${id}">${icon('auto')}公开回放</button>`
}

function recordings(rows,cloud) {
  const manage=!cloud || cloud.unlocked
  return rows.map(({game,createdAt,config:c,result,status,frames,audioCount,human,hasHuman=!!human,postgameCount=0,
    voiceStatus,voiceProgress})=>{
    const id=safe(game),running=status==='running'
    const busy=voiceStatus==='pending' || voiceStatus==='running'
    const progress=voiceProgress?.total?' '+voiceProgress.completed+'/'+voiceProgress.total:''
    const voiceLabel=({pending:'等待配音',running:'配音中'+progress,partial:'配音中断'+progress,failed:'配音失败'})[voiceStatus]
    const aiCount=c.n-(hasHuman?1:0)
    const backfill=postgameCount?'补齐缺失复盘 ('+postgameCount+'/'+aiCount+')':'补跑赛后复盘'
    const time=new Date(createdAt).toLocaleString('zh-CN',{hour12:false})
    return `<article class="recording">
      <div class="row"><strong>${time}</strong><small title="${id}">局号 ${id.slice(0,8)}</small>
        <b class="outcome ${result==='狼人胜'?'danger':''}">${safe(result || gameStatus[status])}</b></div>
      <p>${c.n} 人 · ${c.wolves} 狼 · ${safe(c.gods.join('、') || '无神职')} · ${c.villagers} 民${c.sheriff?' · 警长':''}${c.focus?' · 对质':''}${hasHuman?' · 含真人':''}</p>
      <div class="row"><small>${frames.director??frames.public} 幕 · ${voiceLabel?safe(voiceLabel):audioCount+' 段原声'}${postgameCount?' · '+postgameCount+' 席复盘':''}</small>
        ${watchButtons(game,running || hasHuman,cloud)}
        ${manage && !busy && status==='ended' && postgameCount<aiCount?`<button data-backfill="${id}">${icon('voice')}${backfill}</button>`:''}
        ${manage?`<button data-remove="${id}" class="danger" ${running || busy?'disabled':''}>删除</button>`:''}</div></article>`
  }).join('')
}

const countText=n=>['零','一','二','三','四','五','六','七','八','九','十','十一','十二'][n] ?? n
const results=({goodWins,wolfWins,draws})=>`好人 ${goodWins} 胜 · 狼人 ${wolfWins} 胜`+(draws?` · ${draws} 和`:'')

export function seriesCards(seriesList) {
  return seriesList.map(s=>`<article class="series-cover">
    <header>${icon('勋章')}${safe(s.title)}</header>
    <p>${safe(s.subtitle)}</p>
    <div>${results(s)}　<span>${s.gameCount} 局 · ${s.totalAudio} 段原声</span></div>
    <footer><span>${icon('冠')}总冠军　<strong>${safe(modelFull(s.champion.model))}</strong>　综合 ${s.champion.powerScore.toFixed(1)}　<small>原始均分 ${s.champion.rawAvgScore.toFixed(1)}</small></span>
      <button data-series="${safe(s.id)}">查看${countText(s.gameCount)}局总览与排行榜 ${icon('next')}</button></footer>
    </article>`).join('')
}

export function replayCards(rows,seriesList=[],cloud) {
  const packed=new Set(seriesList.flatMap(s=>s.gameIds))
  const included=rows.filter(row=>packed.has(row.game))
  return seriesCards(seriesList)+recordings(rows.filter(row=>!packed.has(row.game)),cloud)+
    (included.length?accordion(`已打包进合集的单局录像（${included.length} 局）`,recordings(included,cloud),'series-fold'):'') ||
    empty('尚无真实录像，开局后自动归档。')
}

function seriesOverview(o) {
  const s=o.skills
  const director=o.totalDirectorAudio ?? 0
  const audioTitle='公开原声 '+o.totalAudio+' 段，导演夜间原声 '+director+' 段，合计 '+(o.totalAudio+director)+' 段'
  const ratio=(hits,uses)=>uses?hits+'/'+uses:'—'
  const metrics=[['轮次','场次',o.games+' 局'],['天平','平均轮数',o.avgDays+' 轮'],['voice','原声',o.totalAudio+' 段'],
    ['卷宗','赛后复盘',o.totalPostgame+' 份'],['解药','解药救好人',ratio(s.witchSaves,s.saveUses)],
    ['猎人','猎人中狼',ratio(s.hunterShotWolf,s.hunterShotWolf+s.hunterShotGood)],
    ['毒药','毒中狼人',ratio(o.poisonHits,o.poisonUses)],['对质','焦点对质',s.focusPairs+' 场']]
  return `<div class="series-overview" id="series-start">
    <div class="series-balance"><div><span data-result="好人胜">${icon('破晓')}好人 ${o.goodWins} 胜</span>
      ${o.draws?`<span>${o.draws} 和</span>`:''}<span data-result="狼人胜">狼人 ${o.wolfWins} 胜 ${icon('血月')}</span></div>
      <div class="series-ratio" aria-hidden="true"><i style="flex:${o.goodWins}"></i><i style="flex:${o.draws}"></i><i style="flex:${o.wolfWins}"></i></div>
    </div>${metrics.map(([mark,label,value])=>`<div${mark==='voice'?' title="'+safe(audioTitle)+'"':''}><small>${icon(mark)}${label}</small><b>${value}</b></div>`).join('')}
  </div>`
}

function starBadge(stars) {
  if (!Number.isInteger(stars) || stars<1 || stars>5) return ''
  const label=stars>=5?'必看神局':stars===4?'高能局':stars+'星推荐'
  const filled='★'.repeat(stars),empty='☆'.repeat(5-stars)
  return `<span class="rec-stars" data-stars="${stars}" aria-label="推荐指数 ${stars} 星 · ${label}" title="推荐指数 ${stars}/5 · ${label}"><i>${filled}${empty?'<em>'+empty+'</em>':''}</i><span class="rec-stars-label">${label}</span></span>`
}

function seriesReview({overview:o,matches,meta,records}) {
  const {first,second}=o.evolution
  const half=(label,p)=>`<article><header>${label} · ${p.games} 局 <b>毒狼 ${percent(p.poisonRate)}</b></header>
    <div>${results(p)}　均 ${p.avgDays} 轮　用毒 ${p.poisonUses} 次</div></article>`
  const medal=({title,kind,value,holders})=>`<article data-record="${safe(kind)}">
    <header>${icon(kind==='champion'?'冠':'勋章')}${safe(title)}<b>${value} ${kind==='champion'||kind==='peak'?'分':'次'}</b></header>
    ${holders.map(h=>`<div>${h.matchNo?`第 ${h.matchNo} 局 · ${safe(h.role)}　`:''}${safe(modelFull(h.model))}</div>`).join('')}</article>`
  return `<section id="series-review">
    <h3>${icon('趋势')}${countText(o.games)}局总结复盘
      <small>每局 MVP 得分　<span data-result="好人胜">● 好人胜</span>　<span data-result="狼人胜">● 狼人胜</span>${o.draws?'　● 和局':''}</small></h3>
    <div class="series-comparison">${seriesTrend(matches)}
      <div class="series-evolution">${first.games?half('前半程',first)+half('后半程',second):half('全程',second)}</div>
    </div>
    <div class="series-records">${records.map(medal).join('')}</div>
    ${meta.summary?`<p class="series-summary">${safe(meta.summary)}</p>`:''}
    <div class="series-highlights">${meta.highlights?.map(h=>`<article><header><span>${safe(h.title)}</span>${starBadge(h.stars)}</header><p>${safe(h.text)}</p></article>`).join('') || ''}</div>
  </section>`
}

function seriesSchedule(matches,cloud,highlights=[]) {
  const winner=(title,seat)=>`<span><b class="series-${title.toLowerCase()}">${title}</b> ${seat?
    `${safe(modelFull(seat.model))} <small>${safe(seat.role)} · ${seat.score} 分</small>`:'—'}</span>`
  const byMatch=new Map()
  for (const h of highlights || []) {
    const hit=/^第\s*(\d+)\s*局(?:\s*[·:：—-]\s*)?(.*)$/.exec(h?.title || '')
    if (hit) byMatch.set(Number(hit[1]),{title:hit[2].trim() || h.title,text:h.text || '',stars:h.stars})
  }
  return `<section id="series-schedule"><h3>${icon('recording')}${countText(matches.length)}局赛程与回放</h3>
    ${matches.map(m=>{
      const note=byMatch.get(m.matchNo)
      return `<article class="series-match">
      <strong>第 ${m.matchNo} 局</strong><span data-result="${safe(m.result)}">${safe(m.result)}</span>
      <small>${m.days} 轮 · ${m.audioCount} 段原声</small>
      ${winner('MVP',m.mvp)}${winner('SVP',m.svp)}${watchButtons(m.gameId,false,cloud)}
      ${note?`<div class="match-highlight">${starBadge(note.stars)}<b>${safe(note.title)}</b><span>${safe(note.text)}</span></div>`:''}
      ${m.substitutes?.map(s=>`<small class="substitute">${s.id} 号 · 替补代打 · ${safe(s.actualModels.join('、'))} · 不计入模型排名</small>`).join('') || ''}
    </article>`}).join('')}</section>`
}

export function scoringRules(versions=[RATING_VERSION],seriesVersion) {
  const list=[...new Set(versions)]
  const v5Board=(seriesVersion ?? (list.length && list.every(v=>v===5)?5:4))>=5
  const sections=list.map(version=>{
    const v5=version>=5,v4=version>=4,v3=version>=3
    return `<section><h4>单局评分（v${version}${v5?' · 十二席校准版':''}）</h4>
      <p>基础 62 分，胜 +7，和 +3，存活 +2。公开有效发言加 2 分再按次数各加 1 分，最多 +5，平民另 +1。有发言轮却全过 -6。超过 88 的部分除以 2.5 后四舍五入，总分限 50～99。</p>
      <p>${v4?'每日初票与复票合并计一次最终有效票。连续弃票至少两次且全局零投狼 -3。':'初票和复票分别计分。'}好人投狼 +5，误投民 -2、神 -3，复票改投中狼另 +3，关键半票 +4。平民零投错且${v4?'至多弃票一次':'从未弃票'}，命中一次另 +2，多次另 +5。</p>
      <p>${v3?'女巫首夜救民 +2、救神 +6，次夜起 +12。守卫首夜 +16、次夜起 +12。':'女巫首夜救人 +6、次夜起 +10。守卫挡刀 +12。'}
      ${v4?'同守同救平安，首夜救民 +2、救神 +5，守卫 +12，次夜起双方各 +9。误救自刀狼 -4。':'同守同救不计保护分。'}${v5?'毒狼 +12、误毒民 -10、误毒神 -14。猎人带狼 +13、误射民 -10、误射神 -14；误毒或误射神职者取消当场败方 SVP 资格。预言家验出已出局狼 +10、活狼 +8、好人 +4，同席不重复。':'毒狼 +12、误毒 -10。猎人带狼 +13、误射 -10。预言家验出已出局狼 +10、活狼 +7、好人 +3，同席不重复。'}</p>
      <p>${v3?'狼人自刀骗药 +8。':''}${v4 && !v5?'夜刀击杀神职，在场狼每人 +3，最多 +6。':v5?'取消全狼共享夜刀杀神分。':''}狼人投好人 +${v5?2:3}，放逐神职额外 +${v5?4:6}、平民 +${v5?2:4}。对质脱身每次 +3，最多 +6。潜伏每轮 +${v5?1:2}，最多 +${v5?2:v3?4:6}，避票每次 +${v5?1:2}，最多 +${v5?2:v3?3:4}。</p>
      <p>当选警长，狼人 +${v5?5:6}，${v5?'好人 +4':(v3?'好人':'预言家')+' +3'}。交徽同阵营 +4（预言家 +5），交给敌方 -2。</p>
    </section>`
  })
  const boardRules=v5Board
    ? `<section><h4>多局综合榜（v5 校准版 · 仅本合集生效）</h4>
        <p>为压制小样本阵营偏差，好人和狼人各补 2 局本阵营全场均分（贝叶斯先验 k = 2）。<br>按各局理论阵营占比均值加权，十二人局为 2/3 好人 + 1/3 狼人。</p>
        <p>综合实力分 = 均衡加权分 + 荣誉分 + 稳定性修正。<br>荣誉分 = MVP 率 × 3.5 + SVP 率 × 1.5（打满十局，1 次 MVP +0.35 分，1 次 SVP +0.15 分）。<br>稳定性修正：全程最低分 ≥ 72（零崩盘）奖 +0.5 分；每出现 1 场 &lt; 65 大崩盘扣 0.3 分，上限扣 1.2 分。</p>
        <p>同型号换通道照常计分；跨模型代打席次不计入模型排名和跨局经验。<br>综合分相同，依次比较 MVP 次数、总胜率、单局最高分，最后按模型名升序。</p>
      </section>`
    : `<section><h4>多局综合榜</h4>
        <p>为减少抽签影响，好人和狼人各补一局，分数取全场该阵营的均分。<br>按各局理论阵营占比的平均值加权，九人局为 2/3 好人 + 1/3 狼人。</p>
        <p>综合实力分 = 加权分 + 荣誉分。荣誉分 = MVP 率 × 8 + SVP 率 × 3。<br>打满十局，一次 MVP 加 0.8 分，一次 SVP 加 0.3 分。</p>
        <p>同型号换通道照常计分。跨模型代打席次不计入模型排名和跨局经验。<br>同型号多席按席次计算，原始均分只计算有效席次的单局分数。<br>综合分相同，依次比较 MVP 次数、总胜率、单局最高分，最后按模型名升序。</p>
      </section>`
  return `<details class="scoring-rules">
    <summary>${icon('卷宗')}计分与排位规则 ${icon('fold')}</summary>
    <div>${sections.join('')}${boardRules}</div>
  </details>`
}

export function seriesPanel(detail,cloud) {
  const {meta,overview,leaderboard,matches}=detail
  const nav=[['start','总览'],['ranking','排行榜'],['review','总结复盘'],['schedule','赛程回放']]
  return `<div class="sheet-title">${stamp('冠')}<h2>${safe(meta.title)}</h2>
    <nav aria-label="合集章节">${nav.map(([id,title])=>`<button data-section="series-${id}">${title}</button>`).join('')}</nav>
    <button class="secondary" data-do="backLive">${icon('back')}返回录像馆</button>${closeButton}</div>
    <div id="scroll">${seriesOverview(overview)}
      <section><h3>${icon('冠')}荣耀三甲 <small>${leaderboard.slice(0,3).some(row=>row.lesson)?'最新跨局心得':''}</small></h3>
        ${seriesPodium(leaderboard)}</section>
      <section id="series-ranking">
        <div class="ranking-heading"><h3>${icon('星盘')}${countText(leaderboard.length)}席综合实力排行榜
          <small>阵营胜率旁为<span class="camp-count">胜局 / 出场局数</span><span class="camp-avg">该阵营原始均分</span></small></h3>
          ${scoringRules(matches.map(m=>m.ratingVersion ?? RATING_VERSION),meta.ratingVersion)}</div>
        ${seriesLeaderboard(leaderboard)}</section>
      ${seriesReview(detail)}${seriesSchedule(matches,cloud,meta.highlights)}
    </div>`
}

export function cloudSession(state,watching,cloud) {
  const {online,status,pace,day}=state
  const fault=cloud.unlocked && state.fault
  const running=online && status==='running'
  const label=cloud.demo?'在线剧场实录演示':!cloud.gateway?'离线放映':online?'家里主机在线':'家里主机当前离线'
  const control=(action,name)=>`<button class="secondary" data-remote="${action}">${name}</button>`
  const remote=running && cloud.unlocked?`<div class="row remote-pace">
    ${control(pace.paused?'resume':'pause',pace.paused?'继续':'暂停')}${control('step','下一幕')}
    ${control(pace.mode==='auto'?'manual':'auto',pace.mode==='auto'?'手动步进':'自动演播')}
    ${[.5,1,2].map(speed=>`<button data-remote="speed" data-rate="${speed}" aria-pressed="${speed===pace.speed}">${speed}×</button>`).join('')}
    ${fault?.retryable?control('retry','断点重试'):''}<button class="danger" data-do="terminate">终止本局</button></div>`:''
  return `<div class="lamp ${online || cloud.demo?'lit':'dim'}"><span><i></i>${label}</span>
    <small>${cloud.demo?'全知透视 · 身份倒影 · 关系星盘 · 原声演播与十局总榜已全面开放':running?`第 ${day || 1} 轮 · ${pace.paused?'已暂停':pace.mode==='auto'?'自动演播':'手动步进'} · ${pace.speed}×`:online?'等待新局':'可以继续观看已载入的录像'}</small></div>
    ${fault?`<p class="danger">${safe(fault.message)}</p>`:''}
    <div class="row live-actions">
    ${running?`<button class="secondary" data-do="resumeLive">${icon('live')}${watching?'返回直播':'观看直播'}</button>`:''}
    ${online && cloud.unlocked?'<button class="secondary" data-hall="setup">自由组局</button>':''}</div>${remote}`
}
