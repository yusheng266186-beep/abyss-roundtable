import {ACTIONS,SELF,GODS,JUDGE_VOICE,validate,ids,numbers,totals} from './protocol.js'
import {icon,bottles} from './icons.js'
import {scenes} from './mock-director.js'
import {finaleTime} from './sfx.js'

export const safe=text=>String(text).replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]))
export const closeButton='<button class="close" data-do="close">收起 '+icon('fold')+'</button>'
const item=(title,text,seal)=>'<small>'+icon(seal)+safe(title)+'</small><p>'+safe(text)+'</p>'
const recordSeal=h=>h.shot?'猎人':h.ballot?.changes?.length?'改票':h.title.includes('遗言')?'遗言':
  /警徽|警长/.test(h.title)?(h.line.includes('撕徽')?'撕徽':'警徽'):''
const records=list=>list.map(h=>item(h.title+(h.speaker?'　'+h.speaker+' 号':''),h.line,recordSeal(h))).join('')
const stock=p=>'<small>'+icon('女巫')+'女巫 · 余药</small><p>'+bottles(p)+'</p>'
export const changes=b=>(b.changes || []).map(v=>v.id+'号改'+(v.target?'投'+v.target+'号':'弃票')).join('　')
const voteName=v=>!v?'无票权':v.target?'投 '+v.target+'号 × '+v.weight:'弃票'
const ballots=f=>f.history.filter(h=>h.ballot)

export function profile(f,id,canJoin) {
  const seat=f.config.seats[id-1],gone=f.history.find(h=>h.gone?.includes(id))
  const role=f.roles?.[id] || f.identities?.[id] || (f.seat?.id===id?f.seat.role:'') ||
    (f.history.some(h=>h.shot?.[0]===id)?'猎人':'')
  const status=[role,f.alive.includes(id)?'在场':(gone?'第 '+gone.day+' 轮':'')+'出局',f.badge===id?'警长':'',f.human===id?'真人':''].filter(Boolean)
  const own=f.seat?.id===id
  const ownInfo=own?'<h3>仅本席可见</h3>'+item(f.seat.rights,f.seat.records.join('\n') || '暂无记录'):''
  const privateLog=(f.thoughts || []).filter(t=>t.id===id)
  const votes=ballots(f).map(({title,ballot:b})=>{
    const from=b.votes.filter(v=>v.target===id).map(v=>v.id+'号'+(v.weight>1?'（1.5）':''))
    const vote=b.votes.find(v=>v.id===id)
    return item(title,voteName(vote)+'　／　收到 '+(from.join('、') || '0 票'),
      b.changes?.some(v=>v.id===id)?'改票':vote && !vote.target?'弃票':'')
  }).join('')
  return closeButton+'<h2>'+id+' 号　'+safe(seat.model)+'</h2><div class="meta">'+safe(seat.voice)+'声线　·　'+
    status.map(s=>icon(s==='警长'?'警徽':s)+safe(s)).join(' · ')+'</div>'+
    (canJoin && f.alive.includes(id)?'<button class="join" data-join="'+id+'">'+icon('真人')+'接管此席亲自玩</button>':'')+
    (role==='女巫' && f.potions?stock(f.potions):'')+ownInfo+
    '<h3>公开发言</h3>'+(records(f.history.filter(h=>h.speaker===id)) || '尚未发言')+
    '<h3>历轮投票与收票</h3>'+(votes || '尚未亮票')+
    (f.identities?'<h3>心声轨迹　·　仅导演</h3>'+(privateLog.map(t=>item('第 '+t.day+' 天 · '+ACTIONS[t.kind][0],t.quote)).join('') || '未留下私记'):'')
}

function matrix(f) {
  return ballots(f).map(({title,ballot:b})=>{
    const row=(tag,values,seals=[])=>'<tr><th>'+tag+'</th>'+values.map((v,i)=>'<td>'+icon(seals[i])+safe(v)+'</td>').join('')+'</tr>'
    const list=ids(f.config.n)
    const votes=list.map(id=>b.votes.find(v=>v.id===id))
    return '<h3>'+safe(title)+'</h3><table>'+row('席位',list,list.map(id=>f.roles?.[id] || f.identities?.[id]))+
      row('去向',votes.map((v,i)=>v?v.target || '弃':b.excluded.includes(i+1)?'无权':'离场'),
        votes.map(v=>v && (!v.target?'弃票':b.changes?.some(c=>c.id===v.id)?'改票':'')))+
      row('权重',votes.map(v=>v?.weight??'—'),votes.map(v=>v?.weight>1?'警徽':''))+row('得票',list.map(id=>b.totals[id]||0))+
      '</table><div class="meta">'+safe(totals(b)+'　'+changes(b))+'</div>'
  }).join('') || '<p>尚未揭票。所有有效选票将一次公布。</p>'
}
export function logPanel(f,tab) {
  const c=f.config
  const rules=item('本局 · '+validate(c).goal,c.n+' 席　'+c.wolves+' 狼　'+c.gods.join('、')+'　'+c.villagers+' 民')+
    item('开局约定','自救'+c.self+'　警长'+(c.sheriff?'开启':'关闭')+'　对质'+(c.focus?'开启':'关闭'))+
    item('轮序 · 第 '+f.day+' 轮',f.order.length?(f.direction===1?'顺行':'逆行')+'　'+numbers(f.order):'尚未公布')+
    item('在场 · '+f.alive.length+' 人',numbers(f.alive))+
    item('警徽与空轮',(f.badge?f.badge+' 号持徽':'无警徽')+'　连续 '+(f.quiet || 0)+' 整轮无减员，满两轮和局','警徽')+
    (c.gods.includes('女巫')?f.potions?stock(f.potions):item('女巫',f.seat?.role==='女巫'?f.seat.rights:'开局解药、毒药各一瓶。余药保密。'):'')+
    item('法官旁白',c.judgeVoice || JUDGE_VOICE,'mute')+
    item('裁决','暗投齐备后同时揭票。警长放逐票计 1.5 票。最高正票并列时，台下复投一次。仍并列则平安日。')+
    item('判胜','同批遗言和枪决结清后判胜。全灭则和，清狼则好人胜。'+(validate(c).goal==='屠城'?'好人全部出局，狼人胜。':'神职或平民任一方全部出局且有狼存活，狼人胜。'))+
    (f.seat?item('仅本席 · '+f.seat.id+' 号 '+f.seat.role,f.seat.rights+'\n'+f.seat.records.join('\n')):'')
  return closeButton+'<h2>战局与票型</h2><div class="tabs">'+
    ['实时对话流','历轮票型矩阵','规则与道具'].map((name,i)=>'<button data-tab="'+i+'" class="'+(tab===i?'selected':'')+'">'+name+'</button>').join('')+
    '</div><div id="scroll">'+(tab===1?matrix(f):tab===2?rules:records(f.history) || '<p>全员落座，等待入夜。</p>')+'</div>'
}
export function highlights(current) {
  return closeButton+'<h2>高光场景</h2><span class="sub">独立演练 · 切换场景将离开本局</span><div id="scenes">'+
    scenes.map(([name],i)=>'<button data-scene="'+i+'" class="'+(current===i?'selected':'')+'"><em>'+String(i+1).padStart(2,'0')+'</em>'+name+'</button>').join('')+'</div>'
}
export function validText(d) {
  const {errors,goal}=validate(d)
  return errors.length?errors.join('，'):goal+'　'+d.wolves+' 狼 · '+d.gods.length+' 神 · '+d.villagers+' 民'
}
export function setupPanel(d,assigned) {
  const opt=(key,v,selected,text=v)=>'<button class="'+(selected?'selected':'')+'" data-key="'+key+'" data-value="'+v+'">'+text+'</button>'
  return closeButton+'<h2>组局选座</h2><span class="sub">点选一席接管，再点取消。真人开局默认共屏，请在独立设备切入本席私屏。　法官旁白 · '+safe(d.judgeVoice || JUDGE_VOICE)+'</span>'+
    '<div class="row"><strong>席数</strong>'+ids(8).map(i=>opt('n',i+4,d.n===i+4)).join('')+
    '<strong>狼人</strong><input aria-label="狼人" type="number" data-count="wolves" min="1" max="4" value="'+d.wolves+'">'+
    '<strong>平民</strong><input aria-label="平民" type="number" data-count="villagers" min="1" max="6" value="'+d.villagers+'">'+
    '<strong>神职</strong>'+GODS.map(x=>opt('gods',x,d.gods.includes(x),icon(x)+x)).join('')+'</div>'+
    '<div class="row"><strong>女巫自救</strong>'+SELF.map(x=>opt('self',x,d.self===x)).join('')+
    '<strong>可选规则</strong>'+opt('focus',1,d.focus,'焦点对质')+opt('sheriff',1,d.sheriff,'警长')+'</div>'+
    '<div id="cast-list">'+d.seats.map(({id,model,voice})=>opt('seat',id,assigned===id,
      '<em>'+id+'</em>'+(assigned===id?icon('真人')+'真人接管':safe(model))+'<small>'+safe(voice)+'</small>')).join('')+'</div>'+
    '<div class="row"><span id="valid">'+validText(d)+'</span><button class="submit" data-do="start" '+(validate(d).errors.length?'disabled':'')+'>开启新局 '+icon('next')+'</button></div>'
}

export function report(f,stream) {
  if (!f.result) return f.phase==='reveal'?'<button data-do="matrix">'+icon('log')+'查看完整票型</button>':''
  const events=f.history.filter(h=>h.ballot || h.shot || h.gone?.length || /警徽|警长|对质/.test(h.title))
  return '<div class="scroll-title"><h2>'+icon('log')+'盐湖真相 · 全盘复盘画卷</h2>'+
    (stream?'':'<button data-do="restart">'+icon('replay')+'重演本局</button><button data-do="setup">开启新局 '+icon('next')+'</button>')+'</div>'+
    '<div class="columns"><div><h3>逐夜行动与实际死因</h3>'+f.recap.map(line=>'<p>'+safe(line)+'</p>').join('')+
    '</div><div><h3>票型演变与关键转折</h3>'+events.map(h=>item(h.title,h.ballot?totals(h.ballot)+'　'+changes(h.ballot):h.line,recordSeal(h))).join('')+
    '<button data-do="matrix">'+icon('log')+'查看全部投票明细</button></div></div>'
}
export function ceremony(f) {
  if (f.fx==='night') return '<div class="chapter">第 '+f.day+' 夜　·　暗幕</div>'
  if (!f.result) return ''
  const title={'好人胜':'晨光重返盐湖','狼人胜':'血月淹没盐湖','和局':f.quiet===2?'连续两整轮无减员':'无人幸存'}
  return '<div class="declaration"><small>第 '+f.day+' 轮　／　'+safe(title[f.result])+'</small><h2>'+safe(f.result)+'</h2></div>'
}
export const finalDelay=f=>finaleTime(f.config.n)+'s'
