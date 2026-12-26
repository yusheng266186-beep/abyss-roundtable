import {ACTIONS,SELF,GODS,JUDGE_VOICE,validate,ids,numbers,totals} from './protocol.js'
import {icon,bottles,safe,corners,spirit,wave} from './icons.js'
import {constellationGraph,voteBars,factionRings,seatRadar,finaleTimeline,finaleAwards,face,mentions} from './charts.js'
import {idlePose} from './stage.js'
import {accordion,toggle} from './controls.js'
import {scenes} from './mock-director.js'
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
const eventIcon=h=>h.shot?'枪决':h.ballot?(h.ballot.changes?.length?'改票':'亮票'):
  /遗言/.test(h.title)?'遗言':/警徽|警长|竞选/.test(h.title)?(h.line.includes('撕徽')?'撕徽':'警徽'):
  /对质|对决/.test(h.title)?'对质':h.speaker?'voice':h.gone?.length?'放逐':/夜/.test(h.title)?'轮次':'bright'

function record(f,h,line=h.line,person=h.speaker) {
  const mark=eventIcon(h),seat=person && f.config.seats[person-1]
  const label=h.shot?'枪决':h.title.split(' · ').at(-1)
  const targets=mentions([h]).map(l=>{
    const name=l.tone==='gold'?'支持':'质疑'
    return `<span class="${l.tone==='gold'?'support':'doubt'}">${icon(name)}${name} ${l.to} 号</span>`
  }).join('')
  return `<article class="entry" data-mark="${mark}"><i>${icon(h.title.includes('夜')?'轮次':'bright')}</i>
    <header>${seat?`<b class="coin">${person}</b>${icon(face(f,person) || (f.alive.includes(person)?'在场':'离场'))}${safe(seat.model)}`:''}
      <small>第 ${h.day} 轮</small><em>${icon(mark)}${safe(label)}</em>${seat?wave:''}</header>
    <p>${safe(line)}</p>${targets?'<div class="chips">'+targets+'</div>':''}</article>`
}
const thread=list=>'<div class="thread">'+list.join('')+'</div>'
export function watermark(role,id) {
  const name=role?spirit[role]:idlePose(id).asset
  return `<img class="watermark ${role?'spirit':'coat'}" alt="" src="assets/art/${name}.webp">`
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
  const thoughts=f.identities?(f.thoughts || []).filter(t=>t.id===id):[]
  return heading('卷宗',id+' 号 · 角色档案','第 '+f.day+' 轮')+`<div id="scroll">
    <div class="portrait">${watermark(role,id)}
      <div class="chops">${stamp(role || '卷宗')}<strong>${safe(seat.model)}</strong></div>
      <div class="voice-line">${icon('voice')}${safe(seat.voice)}声线 ${wave}</div>
      <div class="chips">${status}</div>
    </div>
    ${canJoin && alive?`<button class="join" data-join="${id}">${icon('真人')}接管此席亲自玩</button>`:''}
    ${role==='女巫' && f.identities && f.potions?bottles(f.potions):''}
    ${f.seat?.id===id?`<button class="join" data-do="own">${icon('密录')}本席密录 · 仅本席可见</button>`:''}
    ${seatRadar(f,id)}
    <h3>${icon('对话')}公开发言</h3>${speeches.length?thread(speeches):empty('尚未发言')}
    <h3>${icon('亮票')}历轮投票与收票</h3>${votes.length?thread(votes):empty('尚未亮票')}
    ${f.identities?'<h3>'+icon('密录')+'心声轨迹　·　仅导演</h3>'+(thoughts.map(t=>
      `<article class="secret"><small>第 ${t.day} 天 · ${ACTIONS[t.kind][0]}</small><p>${safe(t.quote)}</p></article>`).join('') || empty('未留下私记')):''}
    </div>`
}

// 私屏密录单独打开，不把身份或私记写入可共享的角色档案。
export function journal({seat}) {
  return heading('密录',seat.id+' 号 · 本席密录','仅本席可见')+`<div id="scroll">
    <div class="portrait">${watermark(seat.role,seat.id)}<h3>${icon(seat.role)}${safe(seat.role)}</h3>
    <p>${safe(seat.rights)}</p>${seat.potions?bottles(seat.potions):''}</div>
    ${seat.records.map(t=>`<article class="secret"><p>${safe(t)}</p></article>`).join('') || empty('暂无记录')}</div>`
}

function matrix(f) {
  const list=ballots(f).reverse().map(({title,ballot:b},i)=>{
    const leaders=b.leaders.length?numbers(b.leaders)+' · '+b.totals[b.leaders[0]]+'票':b.votes.length?'全弃':'无票权'
    const changed=b.changes?.length?`<em>${icon('改票')}改票 ${b.changes.length}</em>`:''
    const label=`<strong>${safe(title)}</strong><span title="${safe(leaders)}">${safe(leaders)}</span>${changed}`
    return accordion(label,voteBars(b,f),'ballot',i===0)
  })
  return `<div class="atlas">${constellationGraph(f)}<section><h3>${icon('亮票')}历轮票型</h3>
    ${list.join('') || empty('尚未揭票。所有有效选票将一次公布。')}</section></div>`
}
function museum(f) {
  const c=f.config,goal=validate(c).goal
  const card=(mark,title,text,visual='')=>`<article><header>${icon(mark)}${safe(title)}</header>${visual}<p>${safe(text)}</p></article>`
  return '<section class="museum">'+
    card(goal,goal+' · '+c.n+' 席',c.wolves+' 狼　'+c.gods.join('、')+'　'+c.villagers+' 民')+
    card('天平','胜负裁决','同批遗言和枪决结清后判胜。全灭则和，清狼则好人胜。'+(goal==='屠城'?'好人全部出局，狼人胜。':'神职或平民任一方全部出局且有狼存活，狼人胜。'))+
    card('警徽',f.badge?f.badge+' 号持徽':'无警徽','警长'+(c.sheriff?'开启':'关闭')+' · 对质'+(c.focus?'开启':'关闭')+'。连续两整轮无减员则和局。')+
    card('亮票','亮票与复投','暗投齐备后同时揭票。警长放逐票计 1.5 票。最高正票并列时，台下复投一次。仍并列则平安日。')+
    (c.gods.includes('女巫')?card('女巫','双瓶 · 自救'+c.self,'开局各一瓶，每夜限用其一。',f.identities && f.potions?bottles(f.potions):
      '<div class="chips">'+chip('解药','解药')+chip('毒药','毒药')+'</div>'):'')+
    card('voice','法官旁白',c.judgeVoice || JUDGE_VOICE,wave)+card('在场','在场 · '+f.alive.length+' 人',numbers(f.alive))+'</section>'
}
export function logPanel(f,tab=1) {
  const tabs=[[1,'星盘','关系星盘与票型'],[0,'对话','对话卷宗流'],[2,'天平','规则与道具馆']]
  return heading('log','战局卷宗',f.result?'终局复盘':f.identities?'上帝透视':'公开记录')+factionRings(f)+
    '<div class="tabs">'+tabs.map(([i,key,name])=>`<button data-tab="${i}" class="${tab===i?'selected':''}">${icon(key)}${name}</button>`).join('')+
    '</div><div id="scroll">'+(tab===1?matrix(f):tab===2?museum(f):f.history.length?thread(f.history.map(h=>record(f,h))):empty('全员落座，等待入夜。'))+'</div>'
}

const sceneMarks=['轮次','狼人','查杀','守卫','奶穿','金水','预言家','解药','毒药','bright','voice','对质','警徽','冠','警徽','撕徽',
  '密录','亮票','对质','改票','放逐','枪决','真人','星盘','bright','轮次','空轮']
export const hallTabs=[['setup','自由组局','S'],['debug','模拟剧场','D'],['scenes','高光与审计','Tab']]
export function hall() {
  return corners+`<div class="sheet-title">${stamp('setup')}<h2>剧场大厅</h2>
    <div class="tabs" role="tablist" aria-label="剧场大厅">${hallTabs.map(([key,name,shortcut])=>
      `<button id="tab-${key}" role="tab" data-hall="${key}" aria-controls="hall-body"
        title="${name}（${shortcut}）">${icon(key)}${name}</button>`).join('')}</div>${closeButton}</div>
    <div id="hall-body" role="tabpanel"></div>`
}

export function highlights(current) {
  const groups=[['夜行',0,9],['白昼',9,16],['票决',16,22],['席位',22,24],['终局',24,27]]
  return '<div id="scenes">'+groups.map(([group,from,to])=>
    `<div class="scene-group" data-group="${group}"><strong>${group}</strong>${scenes.slice(from,to).map(([name],offset)=>{
      const i=from+offset
      const short=name.replace(' · 3 号与 5 号','').replace('真人点选纠错 · 私屏','私屏纠错')
      return `<button data-scene="${i}" title="${safe(name)}" class="${current===i?'selected':''}">${icon(sceneMarks[i])}${safe(short)}</button>`
    }).join('')}</div>`).join('')+'</div>'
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
export function setupPanel(d,assigned,perspective='god') {
  const locked='真人对局默认共屏，身份倒影已为公平锁定'
  const opt=(key,v,selected,text=v)=>`<button class="${selected?'selected':''}" data-key="${key}" data-value="${v}" aria-pressed="${selected}"
    ${key==='perspective' && assigned?'aria-disabled="true" title="'+locked+'"':''}>${text}</button>`
  const skills=['逐夜查验','救治与毒杀','离场反击','守护一席']
  const see=!assigned && perspective==='god'
  return `<div class="setup-body"><div class="ruleset">
      <div class="row"><strong>人数</strong><div class="segments">${ids(8).map(i=>opt('n',i+4,d.n===i+4)).join('')}</div>
      ${stepper('wolves','狼人',d.wolves,4)}${stepper('villagers','平民',d.villagers,6)}</div>
      <div class="row"><strong>女巫自救</strong><div class="segments">${SELF.map(x=>opt('self',x,d.self===x)).join('')}</div>
      ${toggle('focus','焦点对质',d.focus,true)}${toggle('sheriff','警长',d.sheriff,true)}</div>
      <div class="row"><strong>开局视角</strong><div class="segments">${opt('perspective','god',see,'上帝透视')}${opt('perspective','blind',!see,'盲猜观战')}</div>
        <small class="view-hint">${assigned?icon('锁定')+locked:'盲猜观战支持中途点人接管'}</small></div>
      <div id="balance">${balance(d)}</div></div>
      <div class="altars">${GODS.map((x,i)=>opt('gods',x,d.gods.includes(x),watermark(x)+icon(x)+'<b>'+x+'</b><small>'+skills[i]+'</small>')).join('')}</div></div>
      <div class="cast-title"><strong>${icon('真人')}真人接管</strong><small>点选一席，再点取消 · 未选时全员由模型扮演</small>
        <small>法官 · ${safe(d.judgeVoice || JUDGE_VOICE)}</small></div>
      <div id="cast-list">${d.seats.map(({id,model,voice})=>opt('seat',id,assigned===id,
        `<em class="coin">${id}</em><span>${assigned===id?icon('真人')+'真人接管':safe(model)}</span><small>${safe(voice)}${wave}</small>`)).join('')}</div>
      <div class="row start"><span id="valid" role="status">${validText(d)}</span><button class="submit" data-do="start" ${validate(d).errors.length?'disabled':''}>开启新局 ${icon('next')}</button></div>`
}

export function report(f,stream) {
  if (!f.result) return f.phase==='reveal'?'<button data-do="matrix">'+icon('亮票')+'查看完整票型</button>':''
  const events=f.history.filter(h=>h.ballot || h.shot || h.gone?.length || /警徽|警长|对质/.test(h.title))
  return corners+`<div class="scroll-title">${stamp('勋章')}<h2>盐湖真相复盘馆</h2><small>${icon('趋势')}逐轮存活与减员</small>
    <button data-do="recap">${icon('卷宗')}逐夜与转折</button><button data-do="matrix">${icon('星盘')}关系星盘</button>
    ${stream?'':'<button data-do="restart">'+icon('replay')+'重演本局</button><button data-do="setup">开启新局 '+icon('next')+'</button>'}</div>
    <div class="recap"><section>${finaleTimeline(f)}${finaleAwards(f)}</section>
      <div class="columns"><div><h3>${icon('轮次')}逐夜行动与实际死因</h3>${thread(f.recap.map(line=>
        `<article class="entry"><i>${icon(line.includes('夜')?'轮次':'bright')}</i><p>${safe(line)}</p></article>`))}</div>
      <div><h3>${icon('亮票')}票型演变与关键转折</h3>${thread(events.map(h=>record(f,h,h.ballot?totals(h.ballot)+'　'+changes(h.ballot):h.line)))}</div></div></div>`
}
export function ceremony(f) {
  if (f.fx==='night') return '<div class="chapter">第 '+f.day+' 夜　·　暗幕</div>'
  if (!f.result) return ''
  const title={'好人胜':'晨光重返盐湖','狼人胜':'血月淹没盐湖','和局':f.quiet===2?'连续两整轮无减员':'无人幸存'}
  return '<div class="declaration"><small>第 '+f.day+' 轮　／　'+safe(title[f.result])+'</small><h2>'+safe(f.result)+'</h2></div>'
}
export const finalDelay=f=>finaleTime(f.config.n,f.result)+'s'
