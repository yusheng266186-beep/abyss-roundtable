// 从仓库根目录运行 node --test web/tests/rules.mjs，无额外依赖。
import {test} from 'node:test'
import {collectDirectorNights,nightCard,mentions,constellationGraph,voteBars,factionRings,seatRadar,finaleRoster,finaleNights,finaleTurns,finaleTimeline,finaleAwards,modelShort,modelFull,modelParts} from '../js/charts.js'
import {RATING_VERSION,rateMatch} from '../js/scoring.js'
import {summarizeSeries} from '../js/series.js'
import {logPanel,profile,report,journal,seatVote,reviewSection,memoryPanel} from '../js/panels.js'
import assert from 'node:assert/strict'
import {simulations,story,annotate} from '../../tests/fixtures/sim-scenarios.js'
import {timeline} from '../../tests/fixtures/fixture-timeline.js'
import {timeline as replayTimeline,nearestStep,correspondingIndex} from '../js/replay-transport.js'
import {audit} from '../../tests/fixtures/projection-audit.js'
import {match} from '../../tests/fixtures/match.js'
import {readFileSync,readdirSync} from 'node:fs'
import {pages,captionLayout,speechScript,idlePose,seatCoat,poseFor,cameraGoal,layout,viewport,spriteBounds,publicTrail} from '../js/stage.js'
import {minimum,beat,cadence,feedback,judgeClip,extractStance,thoughtTags,formatSpeechHtml} from '../js/cues.js'
import {reflections,animateSpirit,cinematicLayers} from '../js/salt-lake-gl.js'
import {paintLake} from '../js/lake-fx.js'
import {soundStage,seatPan,flipTime,sceneForFrame} from '../js/sfx.js'
import {registerAssets} from '../js/assets.js'
import {GODS,SELF,ids,connect,preset,validate,choices,submit,knifeResult,dawn,around,tally,verdict,mutual,project,stripVoiceTags,ACTIONS,
  COATS_BY_GENDER,voiceGender,seatGender,defaultCoat,MODELS} from '../js/protocol.js'
import {locks,loadPrefs,savePrefs,teacherForm} from '../js/controls.js'
import {Director,scenes,examples,highlight,startCustom} from '../../tests/fixtures/mock-director.js'

test('全部预设与自定义边界',()=>{
  assert.deepEqual(SELF,['禁止','仅首夜','全程'])
  assert.equal(preset().self,'全程')
  for (let n=5;n<=12;n++) {
    assert.equal(preset(n).self,'全程')
    assert.deepEqual(validate(preset(n)),{errors:[],goal:n>=8?'屠边':'屠城'})
  }
  assert.deepEqual(preset().gods,['预言家','女巫'])
  for(const c of [{wolves:3},{n:4},{gods:['猎人','猎人']},{villagers:4},{self:'非法'}]) {
    assert.ok(validate({...preset(),...c}).errors.length)
  }
})

test('狼队最终刀票仍分歧只轮转裁决者，全弃空刀',()=>{
  const votes={1:{target:4},2:{target:6},3:{target:6},4:{target:4}}
  const a=knifeResult([1,2,3,4],votes)
  assert.deepEqual(a,{target:4,judge:1,queue:[2,3,4,1]})
  assert.equal(knifeResult(a.queue,votes).target,6)
  assert.deepEqual(knifeResult([2,3],{2:{},3:{}}),{target:undefined,queue:[2,3]})
})

test('名单、连守、自救、越权和每种行动的第三次兜底',()=>{
  const s={alive:[1,2,4],day:2,guard:4,knife:1,heal:true,poison:true,config:preset(),stage:[2]}
  const targets=k=>choices(k,1,s).map(c=>c.target).filter(Boolean)
  assert.deepEqual(targets('guard'),[1,2])
  assert.deepEqual(targets('check'),[2,4])
  assert.deepEqual(targets('knife'),[1,2,4])
  assert.deepEqual(targets('revote'),[2])
  assert.deepEqual(targets('medicine'),[1,2,4])
  s.config.self='仅首夜'
  assert.deepEqual(targets('medicine'),[2,4])
  s.day=1
  assert.deepEqual(targets('medicine'),[1,2,4])
  s.config.self='禁止'
  assert.deepEqual(targets('medicine'),[2,4])
  s.config.self='全程'
  s.day=4
  assert.deepEqual(targets('medicine'),[1,2,4])
  s.heal=false
  assert.deepEqual(targets('medicine'),[2,4])
  for(const kind in ACTIONS) {
    const turn={choices:choices(kind,1,s)}
    for(let n=0;n<2;n++) assert.equal(submit(turn,{},n).attempts,n+1)
    assert.deepEqual(submit(turn,{},2),{choice:{action:ACTIONS[kind][1]},fallback:true})
    const pass=turn.choices[0]
    assert.deepEqual(submit(turn,pass),{choice:pass})
  }
  assert.ok(submit({choices:choices('speak',1,s)},{action:'发言',text:'  '}).error)
  assert.ok(submit({choices:choices('vote',1,s)},{action:'投',target:2,other:4}).error)
})

test('黎明同报、同守同救平安存活、禁枪和胜负优先级',()=>{
  assert.deepEqual(dawn([3,2,1],{poison:2,knife:3}),[{id:2,cause:'毒死'},{id:3,cause:'刀死'}])
  assert.deepEqual(dawn([1],{poison:1,knife:1,guard:1}),[{id:1,cause:'毒死'}])
  assert.deepEqual(dawn([1],{save:1,knife:1,guard:1}),[])
  for (const action of [{guard:1},{save:1}]) assert.deepEqual(dawn([1],{knife:1,...action}),[])
  const roles={1:'狼人',2:'猎人',3:'平民'}
  for (const [alive,goal,result] of [[[],'屠边','和局'],[[3],'屠边','好人胜'],[[1,2],'屠城',null],[[1,2],'屠边','狼人胜']]) {
    assert.equal(verdict(roles,alive,goal,0),result)
  }
  assert.equal(verdict(roles,[1,3],'屠城',2),'和局')
})

test('轮序、唯一互邀、警长权重、台上无权与弃票分列',()=>{
  assert.deepEqual(around([1,3,5,6],5,-1,6),[5,3,1,6])
  const pairs={1:{target:2},2:{target:1},3:{target:4},4:{target:3}}
  assert.deepEqual(mutual([1,2,3,4],pairs),[])
  assert.deepEqual(mutual([1,2,3,4],{...pairs,4:{}}),[1,2])
  assert.equal(tally('vote',[1,2],pairs,1).totals[2],1.5)
  assert.equal(tally('elect',[1,2],{1:pairs[1]},1).totals[2],1)
  const revote=tally('revote',[1,2,3],{3:{}},1)
  assert.deepEqual(revote.excluded,[1,2])
  assert.equal(revote.votes[0].weight,0)
  assert.deepEqual(revote.leaders,[])
})

test('经典剧本、盲猜投影、三段录音及公开轨隔离',()=>{
  const {frames}=new Director()
  const pk=frames.find(f=>f.phase==='pk')
  assert.equal(pk.day,2)
  assert.deepEqual(pk.ballots[0].totals,{3:3,5:3})
  assert.deepEqual(pk.alive,[1,2,3,4,5,7])
  assert.equal(frames.filter(f=>f.audio).length,3)
  for (const f of frames) {
    const pub=project(f,false)
    assert.deepEqual(pub.observer,{role:null})
    for(const name of ['seat','wolf','quote','detail','locked']) assert.ok(!(name in pub))
    if (f.phase==='night') assert.equal(pub.line,'天黑了。')
    if (f.phase==='waiting') assert.ok(!pub.ballots.some(b=>b.kind===f.kind))
    assert.doesNotMatch(JSON.stringify(pub.history),/刀落|私记|密谋|他全说中了/)
    if (f.phase!=='end') assert.equal(pub.roles,undefined)
  }
  assert.equal(frames.at(-1).result,'好人胜')
  assert.equal(new Director('draw').frames.at(-1).result,'和局')
})

test('全部模型均显式展示厂商与完整型号，不再只截后缀，九席 GPT 与三席 Gemini 均互不重名',()=>{
  assert.deepEqual(MODELS.slice(0,12).map(modelShort),['OpenAI 6.3Astra','Google Gemini Neon','Google Gemini Helium','OpenAI 6.2Sol',
    '腾讯 Hy4.1-Flash','深度 DeepSeek-V4.1-Flash','月之暗面 Kimi-K3.2-Flash','通义 Qwen4-Max','稀宇 MiniMax-M4','智谱 GLM-5.4','Anthropic Claude Opus','字节 豆包'])
  const full=MODELS.map(modelFull)
  assert.equal(new Set(full).size,MODELS.length)
  for (const name of MODELS) {
    const {vendor,model}=modelParts(name)
    assert.ok(vendor && model,name)
    assert.equal(modelFull(name),vendor+' · '+model)
  }
  const short=MODELS.slice(12,21).map(modelShort)
  assert.deepEqual(short,['OpenAI GPT-6.3 Astra','OpenAI GPT-6.2 Astra','OpenAI GPT-6.2 Sol','OpenAI GPT-6.1 Terra','OpenAI GPT-6.1 Sol',
    'OpenAI GPT-6 Astra','OpenAI GPT-6 Sol','OpenAI GPT-6 Luna','OpenAI GPT-5.6 Luna'])
  assert.equal(new Set(short).size,9)
  assert.deepEqual(['Gemini Neon','Gemini Helium','Gemini Hydrogen'].map(modelFull),
    ['Google · Gemini Neon','Google · Gemini Helium','Google · Gemini Hydrogen'])
})

test('五至十二席预设的模型与声线配对完整，背影按性别轮换，法官单独标注',()=>{
  const seats=['OpenAI 6.3Astra·灵阅川','Gemini Neon·灵妙音','Gemini Helium·灵渊霆','OpenAI 6.2Sol·灵妩月',
    '混元 Hy4.1·灵惊鸿','深度 DeepSeek·灵惜蕊','月之暗面 Kimi3.2·灵旭扬','通义 Qwen4Max·灵语烟','稀宇 MiniMax·灵断尘',
    '智谱 GLM-5.4·灵语萱','Claude Opus·灵思齐','字节豆包·灵慈萱']
  for(let n=5;n<=12;n++) {
    const config=preset(n)
    assert.equal(config.judgeVoice,'灵决冥')
    assert.deepEqual(config.seats.map(s=>s.model+'·'+s.voice).sort(),seats.slice(0,n).sort())
    assert.equal(config.seats.filter(s=>s.gender==='female').length,Math.floor(n/2))
    for (const {id,voice,gender,coat} of config.seats) {
      assert.equal(gender,voiceGender(voice))
      assert.equal(coat,defaultCoat(gender,id))
      assert.equal(idlePose(id).asset,'coat-'+coat)
      assert.ok(COATS_BY_GENDER[gender].includes(coat))
    }
  }
})

test('六种倒影随真实发言、遗言、对质、夜行和枪决行动者投影，暗投不映人',()=>{
  const seen=new Set(),events=new Set()
  for (const mode of ['classic','extra','clash']) {
    const d=new Director(mode)
    for (const f of d.frames) {
      const view=project(f,true)
      const id=f.shot?.[0] || f.observer.source || f.observer.speaker || f.speaker
      const role=d.deal.roles[id] ?? null
      assert.equal(view.reflectionSeat,id ?? null)
      assert.equal(view.reflectionRole,role)
      assert.equal(view.observer.role,role)
      assert.equal(f.observer.role,role)
      if (role) {
        seen.add(role)
        events.add(f.observer.fx || f.phase)
      }
    }
  }
  assert.deepEqual(seen,new Set(['狼人','预言家','女巫','猎人','守卫','平民']))
  for (const name of ['speak','last','focus','pk','campaign','shot','plot','knife','guard','inspect','save','poison','clash'])
    assert.ok(events.has(name),name)
  const knife=highlight(2).frame
  const split=project({...knife,observer:{...knife.observer,speaker:3,source:7}},true)
  assert.equal(split.reflectionSeat,7)
  const waiting=new Director().frames.find(f=>f.phase==='waiting')
  const view=project({...waiting,observer:{role:'狼人',speaker:3,reflectionRole:'狼人'}},true)
  assert.equal(view.reflectionRole,null)
  assert.equal(view.observer.role,null)
})

test('暗投、报名、退水和普通幕保留逐夜快照，语音标签只在投影副本清洗',()=>{
  const nights=[{day:1,pending:true,plots:[{round:1,entries:[{id:3,text:'[Sigh] 密谋原话'}]}]}]
  for (const phase of ['waiting','run','stay','night','speak','end']) {
    const f={phase,nights:[{day:99}],observer:{identities:{3:'狼人'},nights,target:6}}
    const v=project(f,true)
    assert.deepEqual(v.nights,[{day:1,pending:true,plots:[{round:1,entries:[{id:3,text:'密谋原话'}]}]}])
    assert.equal(nights[0].plots[0].entries[0].text,'[Sigh] 密谋原话')
    if (['waiting','run','stay'].includes(phase)) assert.ok(!('target' in v))
    for (const other of [project(f),project({...f,observer:null},true),project(f,true,true),
      project({...f,human:3},true),project({...f,seat:{id:3}},true,true)]) {
      assert.ok(!('nights' in other))
      assert.doesNotMatch(JSON.stringify(other),/密谋原话|identities/)
    }
  }
})

test('六大身份在盲猜、真人共屏和私屏均清空倒影，混入导演字段也不越权',()=>{
  for(const role of ['狼人','预言家','女巫','猎人','守卫','平民']) {
    const secret={role,reflectionRole:role,reflectionSeat:3,identities:{3:role},wolf:true,
      quote:'私密',potions:{heal:true,poison:true},pack:[3],source:3,fx:'knife'}
    for(const phase of ['night','speak','last','focus','shot']) {
      const f={phase,speaker:3,shot:[3,4],...secret,observer:secret}
      const mixed={...f,human:1,seat:{id:1,role:'平民'}}
      for (const v of [project(f,false),project({...f,human:1},true),project(mixed,false),
        project(mixed,true),project(mixed,true,true),project(mixed,false,true)]) {
        assert.equal(v.reflectionRole,null)
        assert.equal(v.reflectionSeat,null)
        assert.deepEqual(v.observer,{role:null})
        for (const key of ['role','identities','wolf','quote','potions','pack','source']) assert.ok(!(key in v),key)
      }
    }
  }
})

test('猎人在两名首夜死者遗言后开枪，竞选、交徽和对质按序结清',()=>{
  const {frames}=new Director('extra')
  const shot=frames.findIndex(f=>f.phase==='shot')
  assert.deepEqual(frames.slice(shot-2,shot).map(f=>f.speaker),[6,9])
  assert.deepEqual(frames[shot].shot,[6,8])
  assert.ok(!frames[shot].alive.includes(8))
  assert.equal(frames.filter(f=>f.phase==='focus' && f.day===1).length,2)
  assert.equal(frames.find(f=>f.phase==='badge').badge,1)
  assert.equal(frames.find(f=>f.phase==='transfer').badge,4)
})

test('各人数真人回合不超时，不重做，私记不公开，逐次定案走到终局',()=>{
  for(let n=5;n<=12;n++) {
    const d=new Director('custom',{...preset(n),focus:true,sheriff:true},n)
    for(let step=0;step<400 && !d.frames.at(-1).result;step++) {
      const f=d.seek(d.frames.length-1)
      const turn=f.seat.turn
      assert.ok(turn && !f.observer)
      d.decide(turn.choices[0],'保密内容')
      assert.equal(f.seat.turn,undefined)
    }
    const final=d.frames.at(-1)
    assert.ok(final.result)
    assert.ok(final.day<=2*n-2)
    assert.doesNotMatch(JSON.stringify([final.recap,final.history]),/保密内容/)
  }
})

test('自定义局只在未透视的最新结算边界接手并完整继承',()=>{
  const d=new Director('custom',preset(8))
  const pos=d.frames.findIndex(f=>f.phase==='speak')
  const old=d.seek(pos)
  const seat=old.speaker
  const joined=d.takeOver(seat)
  assert.deepEqual(joined.history,old.history)
  assert.deepEqual(joined.alive,old.alive)
  assert.equal(joined.seat.id,seat)
  assert.ok(joined.seat.records.some(r=>r.includes(old.line)))
  assert.equal(d.canJoin,false)
  const other=new Director('custom',preset())
  other.seek(other.frames.findIndex(f=>f.phase==='waiting'))
  assert.equal(other.canJoin,false)
  other.exposed=true
  other.seek(other.index+1)
  assert.equal(other.canJoin,false)
})

test('全部剧本夜间仅有同一公开幕，额外字段不能泄露动效或私密音频',()=>{
  for(const mode of Object.keys(examples)) {
    const nights=new Map()
    for(const f of new Director(mode).frames) {
      assert.equal(f.version,2)
      if (f.phase!=='night') continue
      const {seq,...pub}=project({...f,...f.observer,fx:'poison',links:[{from:1,to:2}],
        nightEffect:'击杀',audio:'密谋',locked:[1],roles:{1:'狼人'},recap:['私记']},false)
      assert.equal(pub.fx,'night')
      for (const key of ['speaker','wolf','identities','thoughts','potions','quote','pack','locked',
        'source','target','clash','links','inspectResult','nightEffect','audio','roles','recap']) assert.ok(!(key in pub),key)
      if (nights.has(pub.day)) assert.deepEqual(pub,nights.get(pub.day))
      nights.set(pub.day,pub)
    }
  }
})

test('所有高光均来自裁判，奶穿、余药、查杀和改票都有结算依据',()=>{
  const frames=scenes.map(([,mode,match],i)=>{
    const f=highlight(i).frame
    assert.ok(match(f),mode)
    return project(f,true)
  })
  const effects=frames.map(f=>f.fx)
  for(const name of ['night','plot','knife','guard','clash','inspect','save','poison','dawn','speech',
    'duel','badge','transfer','tear','waiting','reveal','exile','shot','finale']) assert.ok(effects.includes(name),name)
  assert.deepEqual(frames.filter(f=>f.inspectResult).map(f=>f.inspectResult),['金水','查杀'])
  const clash=frames.find(f=>f.clash)
  assert.equal(clash.target,6)
  assert.deepEqual(clash.potions,{heal:false,poison:true})
  assert.deepEqual(new Director('clash').frames.find(f=>f.phase==='dawn').gone,[6])
  const b=frames.find(f=>f.kind==='revote').ballots.at(-1)
  assert.deepEqual(b.changes,[{id:2,target:3,weight:1}])
  assert.deepEqual(frames.filter(f=>f.result).map(f=>f.result),['好人胜','狼人胜','和局'])
  assert.equal(frames.find(f=>f.result==='和局').quiet,2)
})

test('真人私屏只继承本人资料，共屏与暗投不透露目标、纠错、余药和提交状态',()=>{
  const d=highlight(scenes.findIndex(s=>s[3]===8))
  const f=d.frame
  const choices=f.seat.turn.choices
  assert.ok(!choices.some(c=>c.target===4))
  for (let i=1;i<=2;i++) {
    assert.equal(d.decide({action:'守',target:4}).attempts,i)
    const mixed={...f,observer:{wolf:true,fx:'knife',target:6}}
    for (const god of [true,false]) {
      const shared=project(mixed,god)
      assert.ok(!shared.seat && !shared.wolf && !shared.target)
      assert.equal(shared.fx,'night')
      const own=project(mixed,god,true)
      assert.equal(own.seat.turn.attempts,i)
      assert.deepEqual(own.seat.turn.choices,choices)
      assert.equal(own.fx,'night')
      assert.ok(!own.wolf)
    }
  }
  assert.deepEqual(d.decide({action:'守',target:4}),{choice:{action:'空守'},fallback:true})
  const waiting=new Director('extra').frames.find(f=>f.phase==='waiting')
  for(const god of [true,false]) {
    const projected=project({...waiting,target:3,locked:[1],observer:{locked:[1],links:[{from:1,to:3}]}},god)
    assert.ok(!projected.locked && !projected.target && !projected.links)
  }
})

test('同守同救猎人平安存活、中毒猎人无枪，复盘包含实际结果，遗言按序保留',()=>{
  const config=preset(10)
  const roles=['猎人','守卫','女巫','预言家','狼人','狼人','狼人','平民','平民','平民']
  const all=roles.map((_,i)=>i+1)
  const deal={game:'批次',roles:Object.fromEntries(all.map(id=>[id,roles[id-1]])),
    queue:[5,6,7],first:all,last:all,direction:1}
  for (const action of ['救','毒']) {
    const frames=[...match(config,{deal,annotate:()=>({}),decide:(kind,id,s,options)=>{
      const verb={knife:'刀',medicine:action,guard:'守'}[kind]
      return s.day===1 && verb?options.find(c=>c.action===verb && c.target===1):options[0]
    }})]
    assert.equal(frames.filter(f=>f.phase==='shot').length,0)
    const index=frames.findIndex(f=>f.phase==='dawn')
    if (action==='救') {
      assert.deepEqual(frames[index].gone,[])
      assert.match(frames.at(-1).recap[0],/平安夜/)
      assert.equal(frames.at(-1).day,2)
    } else {
      assert.deepEqual(frames[index].gone,[1])
      assert.equal(frames[index+1].phase,'last')
      assert.match(frames.at(-1).recap[0],/毒死/)
      assert.equal(frames.at(-1).day,3)
    }
    assert.equal(frames.find(f=>f.result==='和局').quiet,2)
  }
})

for (const [i,[mode,title]] of simulations.entries()) test((i+5)+' 人 · '+title+'，逐次验证输入与整局结算',()=>{
  const d=new Director(mode),n=i+5,config=examples[mode]
  assert.equal(config.n,n)
  const {goal,errors}=validate(config)
  assert.deepEqual(errors,[])
  assert.deepEqual(Object.values(d.deal.roles).sort(),[...config.gods,
    ...Array(config.wolves).fill('狼人'),...Array(config.villagers).fill('平民')].sort())
  const frames=[...match(config,{deal:d.deal,legacyClash:mode==='clash',annotate:(...args)=>annotate(mode,...args),
    decide(kind,id,s,options) {
      const choice=story(kind,id,s,options,mode)
      assert.deepEqual(submit({choices:options},choice),{choice},mode+' '+kind+' '+id)
      return choice
    }})]
  assert.deepEqual(frames,d.frames)
  assert.equal(frames[0].day,1)
  assert.equal(frames[0].phase,'night')
  assert.equal(frames.at(-1).phase,'end')
  assert.equal(frames.at(-1).finale.goal,goal)
  const end=frames.at(-1)
  assert.equal(verdict(end.roles,end.alive,goal,end.quiet,end.observer.potions),end.result)
  assert.equal(end.result,['狼人胜','好人胜','好人胜','狼人胜','狼人胜','好人胜','和局','好人胜'][i])
  assert.deepEqual(frames.map(f=>f.seq),ids(frames.length))
  const event=key=>frames.filter(f=>project(f,true).fx===key)
  for (const day of ids(end.day)) {
    // 旧版演练录像每夜固定两幕，回放逐幕保留原始密谋。
    assert.equal(event('plot').filter(f=>f.day===day).length,2)
    assert.equal(event('knife').filter(f=>f.day===day).length,1)
    assert.equal(event('dawn').filter(f=>f.day===day).length,1)
  }
  for (const f of frames) {
    const pub=project(f,false)
    assert.ok(audit(f,pub).isolated)
    assert.equal(pub.roles!==undefined,f.phase==='end')
    if (f.phase==='night') assert.equal(pub.fx,'night')
  }
  const publicSteps=timeline(d,false)
  assert.equal(publicSteps.filter(m=>m.mark==='入夜').length,end.day)
  assert.ok(publicSteps.every(({index})=>!frames[index].observer.fx))
  assert.equal(timeline(d,true).length,frames.length)
  if (n===5) assert.ok(event('exile').some(f=>end.roles[f.gone[0]]==='平民'))
  if (n===6) {
    assert.deepEqual(event('knife').map(({observer:o})=>[o.source,o.target,o.pack]),[[3,2,[5,3]],[5,6,[3,5]]])
    assert.deepEqual(event('shot')[0].shot,[6,5])
    assert.equal(end.roles[5],'狼人')
  }
  if (n===7) {
    assert.equal(frames.filter(f=>f.audio).length,3)
    assert.deepEqual(event('inspect').map(f=>f.observer.inspectResult),['金水','查杀','查杀'])
    assert.ok(event('save').length && event('poison').length)
  }
  if (n===8) {
    assert.deepEqual(event('guard').map(f=>f.observer.target),[6,1,4])
    assert.equal(event('clash')[0].observer.target,6)
    assert.match(end.recap[0],/6号奶穿死/)
    assert.ok(end.alive.every(id=>end.roles[id]!=='平民'))
  }
  if (config.sheriff) {
    assert.ok(frames.find(f=>f.phase==='run').line.includes('5号'))
    assert.ok(!frames.find(f=>f.phase==='stay').line.includes('5号'))
    assert.equal(event('badge')[0].badge,1)
    assert.ok(event('reveal').some(f=>f.ballots.at(-1).votes.some(v=>v.weight===1.5)))
  }
  if (config.focus) {
    const pair=event('duel').filter(f=>f.day===1)
    assert.equal(pair.length,2)
    assert.deepEqual(pair.map(f=>f.speaker),pair[0].pair)
  }
  if (n===9) {
    assert.equal(event('transfer')[0].target,4)
    assert.deepEqual(event('shot')[0].shot,[6,8])
  }
  if (n===10) {
    assert.equal(end.roles[event('knife')[0].observer.target],'狼人')
    assert.equal(event('save')[0].observer.target,3)
    assert.equal(event('poison')[0].observer.target,3)
    assert.equal(event('tear')[0].badge,0)
  }
  if (n===11) {
    assert.deepEqual(event('exile').map(f=>f.quiet),[1,2])
    assert.deepEqual(end.alive,ids(11))
  }
  if (n===12) {
    assert.ok(event('plot').slice(0,2).every(f=>f.observer.pack.length===4))
    for (const name of ['guard','inspect','save','poison','shot']) assert.ok(event(name).length)
    assert.ok(event('reveal').find(f=>f.kind==='revote').ballots[1].changes.length)
  }
})

test('自定义随机发牌遍历全部合法神职搭配、自救档与警长对质开关',()=>{
  for (let n=5;n<=12;n++) for (let mask=1;mask<16;mask++) {
    const gods=GODS.filter((_,i)=>mask & (1<<i))
    const c={...preset(n),gods,villagers:n-Math.floor(n/3)-gods.length}
    if (validate(c).errors.length) continue
    for (const self of SELF) for (const sheriff of [false,true]) for (const focus of [false,true]) {
      const d=new Director('custom',{...c,self,sheriff,focus})
      const checked=new Set()
      let prevGuard
      for (const f of d.frames) {
        const o=f.observer
        assert.ok(audit(f,project(f,false)).isolated)
        if (o.fx==='knife') assert.ok(f.alive.includes(o.target) && !o.pack.includes(o.target))
        if (o.fx==='guard') {
          assert.notEqual(o.target,prevGuard)
          prevGuard=o.target
        }
        if (o.fx==='inspect') {
          if (f.alive.some(x=>x!==o.source && !checked.has(x))) assert.ok(!checked.has(o.target))
          checked.add(o.target)
          const speech=d.frames.find(v=>v.day===f.day && v.phase==='speak' && v.speaker===o.source)
          if (speech) assert.ok(speech.line.includes(o.target+'号'+o.inspectResult))
        }
        if (o.fx==='save' && o.source===o.target) assert.ok(self==='全程' || self==='仅首夜' && f.day===1)
        assert.doesNotMatch(f.line,/undefined|NaN/)
      }
      const end=d.frames.at(-1)
      assert.ok(end.result && end.day<=2*n-2)
      assert.equal(end.result,verdict(end.roles,end.alive,validate(c).goal,end.quiet,end.observer.potions))
    }
  }
})

test('五至十二人逐席接管，发言、选票与第三次非法兜底都能继续到终局',()=>{
  for (let n=5;n<=12;n++) for (const id of ids(n)) {
    const d=new Director('custom',{...preset(n),sheriff:true,focus:true,self:SELF[id%3]})
    d.takeOver(id)
    for (let i=0;i<400 && !d.frames.at(-1).result;i++) {
      const f=d.seek(d.frames.length-1),turn=f.seat.turn
      assert.ok(audit(f,project(f,true)).isolated)
      assert.equal(f.seat.id,id)
      if (i===0) {
        for (let k=1;k<3;k++) assert.equal(d.decide({}).attempts,k)
        assert.ok(d.decide({}).fallback)
      } else {
        const option=turn.choices[(i+id)%turn.choices.length]
        const input=option.action==='发言'?{...option,text:'我想再听听。'}:option
        assert.deepEqual(d.decide(input,'私人记录'),{choice:input})
      }
    }
    assert.ok(d.frames.at(-1).result)
    assert.doesNotMatch(JSON.stringify(project(d.frames.at(-1),false)),/私人记录/)
  }
})

test('三轨静音彼此独立，隔离审计能检出单项泄漏',()=>{
  const voice={muted:false},sound=soundStage(voice)
  for (const mute of [true,false]) {
    sound.muteEffects(mute)
    assert.equal(voice.muted,false)
    sound.muteVoice(true)
    sound.muteBgm(!mute)
    assert.equal(sound.bgmMuted,!mute)
    assert.equal(sound.effectsMuted,mute)
    assert.ok(voice.muted)
    sound.muteVoice(false)
    assert.equal(sound.bgmMuted,!mute)
    assert.equal(sound.effectsMuted,mute)
  }
  const f=highlight(2).frame,pub=project(f,false)
  for (const key of ['reflectionRole','reflectionSeat','identities','potions','thoughts','pack','target','audio','seat']) {
    assert.ok(!audit(f,{...pub,[key]:true}).isolated,key)
  }
})

test('裁判同源限制、序号丢弃、版本兼容与换局',t=>{
  let source
  globalThis.location=new URL('https://salt.test/')
  globalThis.EventSource=class {constructor(url){source=this;this.url=url} addEventListener(){}}
  t.after(()=>{delete globalThis.EventSource;delete globalThis.location})
  const seen=[]
  assert.throws(()=>connect('https://elsewhere.test/events'),/同源/)
  connect('/events',f=>seen.push([f.game,f.seq]),()=>{})
  assert.equal(source.url.href,'https://salt.test/events')
  const emit=f=>source.onmessage({data:JSON.stringify(f)})
  emit({game:'甲',version:2,seq:1})
  for (const seq of [1,0,-1,'2',2.5,undefined,5,5,3]) emit({game:'甲',v:2,seq})
  emit({game:'甲',v:3,seq:6})
  emit({game:'乙',v:2,version:2,seq:1})
  assert.deepEqual(seen,[['甲',1],['甲',5],['乙',1]])
})

const artFolder=new URL('../assets/art/',import.meta.url)
const artManifest=JSON.parse(readFileSync(new URL('manifest.json',artFolder)))
const art=Object.fromEntries(artManifest.map(entry=>[entry.file.split('.')[0],entry]))

test('男女各九种动作和四种背影严格匹配声线，女巫使用对应版本，旧录像同样适用',()=>{
  assert.deepEqual(COATS_BY_GENDER,{male:[1,3,4,7],female:[2,6,8,9]})
  const actions=[
    [{phase:'speak',speaker:1},'speak-noir','speak-noir-f'],
    [{phase:'campaign',speaker:1,badge:1},'speak-scarlet','speak-scarlet-f'],
    [{phase:'focus',speaker:2,pair:[1,2]},'duel','duel-f'],
    [{phase:'last',speaker:1},'last','last-f'],
    [{phase:'shot',shot:[1,2]},'hunter','hunter-f'],
    [{phase:'night',observer:{fx:'knife',source:1,role:'狼人'}},'wolf','wolf-f'],
    [{phase:'night',observer:{fx:'inspect',source:1,role:'预言家'}},'seer','seer-f'],
    [{phase:'night',observer:{fx:'guard',source:1,role:'守卫'}},'guard','guard-f'],
    [{phase:'night',observer:{fx:'save',source:1,role:'女巫'}},'witch-m','witch']
  ]
  for (const [gender,voice] of [['male','灵断尘'],['female','灵慈萱']]) {
    const config=preset(5)
    const frame={config,alive:ids(5),history:[],day:1,ballots:[],phase:'ready'}
    for (const coat of COATS_BY_GENDER[gender]) {
      config.seats[0]={id:1,model:'参赛者',gender,voice,coat}
      assert.equal(art['coat-'+coat].gender,gender)
      assert.equal(seatCoat(frame,1),'coat-'+coat)
      assert.deepEqual(poseFor(frame,1),{asset:'coat-'+coat,active:false,mirror:0})
      assert.ok(profile(frame,1).includes('assets/art/coat-'+coat+'.webp'))
    }
    for (const legacy of [false,true]) {
      if (legacy) config.seats[0]={id:1,model:'参赛者',voice}
      for (const [fields,male,female] of actions) {
        const raw={...frame,...fields}
        const pose=poseFor(project(raw,true),1)
        assert.equal(pose.active,true)
        assert.equal(pose.asset,'pose-'+(gender==='male'?male:female))
        assert.equal(art[pose.asset].gender,gender)
        if (raw.phase!=='night') continue
        const privateFrame={...raw,human:1,seat:{id:1,role:raw.observer.role}}
        for (const view of [project(raw),project({...raw,human:1},true),project(privateFrame,true,true)]) {
          assert.deepEqual(poseFor(view,1),idlePose(1,view))
          assert.equal(view.reflectionSeat,null)
        }
      }
    }
  }
})

test('首局旧声线按同性别座次轮换背影，缺失、兜帽或异性背影均纠正，出局不重排',()=>{
  assert.equal(voiceGender('未知声线'),'male')
  assert.equal(seatGender({voice:'灵妙音',gender:'未知'}),'female')
  assert.equal(seatGender({voice:'灵妙音',gender:'male'}),'male')
  const voices=['灵语萱','灵语烟','灵断尘','灵惊鸿','灵妙音','灵惜蕊','灵渊霆','灵阅川','灵旭扬','灵妩月']
  const config=preset(10)
  config.seats=config.seats.map(({id,model})=>({id,model,voice:voices[id-1]}))
  const view={config,alive:[3,4,6,7,10],history:[],day:2,phase:'night'}
  const expected=[2,6,1,3,8,9,4,7,1,2]
  for (const {id,voice} of config.seats) {
    const asset='coat-'+expected[id-1]
    assert.equal(idlePose(id,view).asset,asset)
    assert.equal(art[asset].gender,voiceGender(voice))
    assert.ok(profile(view,id).includes('assets/art/'+asset+'.webp'))
    assert.equal(poseFor(view,id).asset,view.alive.includes(id)?asset:'empty')
  }
  config.seats[0].coat=1
  config.seats[1].coat=5
  config.seats[6].coat=9
  assert.deepEqual(ids(10).map(id=>seatCoat(view,id)),expected.map(n=>'coat-'+n))
})

test('九姿态按行动者和公开轮次分配，竞选、点名、警徽及双人对峙朝向正确',()=>{
  const seen=new Set()
  const action=(view,id)=>poseFor(view,id).asset.replace(/-[fm]$/,'')
  for (const [mode] of simulations) {
    for (const frame of new Director(mode).frames) {
      const view=project(frame,true)
      const actors=ids(view.config.n).filter(id=>poseFor(view,id).active)
      for (const id of actors) {
        seen.add(action(view,id))
        assert.equal(art[poseFor(view,id).asset].gender,voiceGender(view.config.seats[id-1].voice))
      }
      if (view.phase==='night') {
        const pose={plot:'wolf',knife:'wolf',inspect:'seer',save:'witch',clash:'witch',poison:'witch',guard:'guard'}[view.fx]
        if (!pose) {assert.deepEqual(actors,[]);continue}
        assert.deepEqual(new Set(actors),new Set(view.pack || [view.source]))
        for (const id of actors) {
          assert.equal(action(view,id),'pose-'+pose)
          if (view.target && view.target!==id) assert.equal(poseFor(view,id).mirror,Number(id>view.target))
        }
      } else {
        for (const id of ids(view.config.n)) assert.deepEqual(poseFor(view,id),poseFor(project(frame),id))
        if (view.phase==='pk' || view.phase==='focus') {
          const tied=view.pair || view.ballots.at(-1).leaders
          assert.deepEqual(new Set(actors),new Set(tied))
          for (const id of tied) assert.equal(action(view,id),'pose-duel')
          if (tied.length===2) assert.deepEqual(actors.map(id=>poseFor(view,id).mirror),[0,1])
        }
        if (view.phase==='shot') {
          const [id,target]=view.shot
          assert.ok(!view.alive.includes(id))
          assert.equal(action(view,id),'pose-hunter')
          assert.equal(poseFor(view,id).mirror,Number(id>target))
        }
        if (view.phase==='last') {
          assert.ok(!view.alive.includes(view.speaker))
          assert.equal(action(view,view.speaker),'pose-last')
        }
        if (view.phase==='waiting' || view.phase==='reveal') assert.deepEqual(actors,[])
      }
    }
  }
  assert.deepEqual(seen,new Set(['speak-noir','speak-scarlet','duel','last','wolf','witch','seer','guard','hunter'].map(k=>'pose-'+k)))
  const f={...project(highlight(10).frame),phase:'campaign',speaker:2,links:[{from:2,to:1,cue:1}]}
  assert.deepEqual(poseFor(f,2),{asset:'pose-speak-noir-f',active:true,mirror:0})
  assert.equal(poseFor(f,2,1).mirror,1)
  assert.equal(poseFor({...f,badge:2},2).asset,'pose-speak-scarlet-f')
  assert.equal(poseFor({...f,speaker:3},3).asset,'pose-speak-scarlet')
})

test('盲猜、真人共屏与私屏整夜只站立或空衣，伪造私密字段也无法触发动作与跟焦',()=>{
  for (const i of [1,2,3,4,5,6,7,8]) {
    const frame=highlight(i).frame
    const forged={...frame,...frame.observer,reflectionSeat:frame.observer.speaker,shot:[3,4]}
    const human={...forged,human:2,seat:{id:2,role:'狼人'}}
    for (const f of [project(forged),project(human,true),project(human,true,true),project(human,false,true),
      project({...forged,human:1},true),project(forged,true,true)]) {
      assert.equal(f.fx,'night')
      for (const id of ids(f.config.n)) {
        const pose=poseFor(f,id)
        assert.equal(pose.active,false)
        assert.equal(pose.asset,f.alive.includes(id)?'coat-'+f.config.seats[id-1].coat:'empty')
        assert.equal(pose.mirror,0)
      }
      assert.deepEqual(cameraGoal(f,layout(f.config.n),1920),{zoom:1,pan:0})
    }
  }
})

test('三十六项原画与磁盘一一对应，人物标注性别，双靴锚点在镜像和不同倍率下不变',()=>{
  assert.equal(artManifest.length,36)
  assert.equal(Object.keys(art).length,36)
  assert.deepEqual(artManifest.map(a=>a.file).sort(),readdirSync(artFolder).filter(f=>f.endsWith('.webp')).sort())
  for (const {file,width,height,anchorX,category,gender} of artManifest) {
    const bytes=readFileSync(new URL(file,artFolder))
    assert.equal(bytes.toString('ascii',0,4),'RIFF')
    assert.equal(bytes.toString('ascii',8,12),'WEBP')
    assert.ok(width>0 && height>0 && anchorX>0 && anchorX<1)
    if (file==='coat-5.webp') assert.equal(gender,'neutral')
    else if (category==='idle' || category==='pose') assert.ok(['male','female'].includes(gender),file)
  }
  for (const asset of artManifest) for (const mirror of [0,1]) for (const height of [87,168,211.6]) {
    const {x,w,h}=spriteBounds(asset,317,height,mirror)
    assert.ok(Math.abs(x+w*(mirror?1-asset.anchorX:asset.anchorX)-317)<1e-9)
    assert.ok(Math.abs(w/h-asset.width/asset.height)<1e-9)
  }
})

test('物理像素双轴封顶，声像随席位从左到右',()=>{
  assert.deepEqual(viewport(1440,900,2).pixels,[2880,1800])
  assert.deepEqual(viewport(2560,1080,2).pixels,[3840,2160])
  assert.deepEqual(viewport(2160,800,2).pixels,[3840,1600])
  assert.deepEqual(viewport(1000,1600,2).pixels,[2000,2160])
  for (let n=5;n<=12;n++) {
    const pan=ids(n).map(id=>seatPan(n,id))
    assert.ok(pan.every((v,i)=>Math.abs(v)<=.72 && (!i || v>pan[i-1])))
  }
})

test('首夜同批死者逐席遗言再退场，后续夜亡和枪下死者直接落为空衣',()=>{
  const frames=new Director('extra').frames.map(f=>project(f))
  const start=frames.findIndex(f=>f.phase==='dawn')
  const [dawn,first,second,shot]=frames.slice(start,start+4)
  for (const id of dawn.gone) assert.match(poseFor(dawn,id).asset,/^coat-/)
  for (const id of dawn.gone) assert.match(poseFor({...dawn,phase:'ready',gone:undefined},id).asset,/^coat-/)
  assert.equal(poseFor(first,first.speaker).asset,'pose-last-f')
  assert.match(poseFor(first,second.speaker).asset,/^coat-/)
  assert.equal(poseFor(second,first.speaker).asset,'empty')
  assert.equal(poseFor(second,second.speaker).asset,'pose-last')
  assert.equal(poseFor(shot,shot.shot[0]).asset,'pose-hunter-f')
  assert.equal(poseFor(shot,shot.shot[1]).asset,'empty')
  assert.equal(poseFor({...dawn,day:2},first.speaker).asset,'empty')
})

const chartSecrets=/狼人|平民|女巫|猎人|守卫|预言家|(?:wolf|villager|witch|hunter|guard|seer)\.webp|factions|vials|bottle|余药|解药|毒药|心声|密谋|刀落|上夜已守|奶穿|查验|私下标记/
function charts(view) {
  return [constellationGraph(view),factionRings(view),finaleAwards(view),finaleTimeline(view),
    ...view.history.filter(h=>h.ballot).map(h=>voteBars(h.ballot,view)),
    ...ids(view.config.n).map(id=>seatRadar(view,id))].join('')
}
test('八种板子逐幕检查盲猜、真人共屏与私屏，星盘、仪表、票型、攻防与档案水印零泄密',()=>{
  for (const [mode] of simulations) for (const f of new Director(mode).frames) {
    if (f.phase==='end') continue
    const seat={id:1,role:'女巫',rights:'余药',potions:{heal:true,poison:false},records:['私下标记']}
    const blank=project({...f,human:1})
    const human={...f,human:1,seat}
    for (const view of [project(f),project(human,true),project(human,true,true)]) {
      const output=charts(view)
      assert.doesNotMatch(output,chartSecrets)
      assert.doesNotMatch(logPanel(view),chartSecrets)
      assert.equal(finaleTimeline(view)+finaleAwards(view)+finaleRoster(view)+finaleNights(view)+finaleTurns(view),'')
      const mixed={...view,result:'狼人胜',roles:f.observer.identities,recap:['第 1 夜 · 刀落3号。']}
      assert.equal(finaleRoster(mixed)+finaleNights(mixed)+finaleTurns(mixed),'')
      if (view.human) assert.equal(output,charts(blank))
      assert.equal(view.finale,undefined)
      for (const id of ids(f.config.n)) {
        const html=profile(view,id)
        // 原话可能自称身份。检查水印、状态、统计、所有图标与属性，保留公开原话。
        assert.match(html,/src="assets\/art\/coat-\d\.webp"/)
        assert.doesNotMatch(html.replace(/<p>[^<]*<\/p>/g,''),chartSecrets)
        assert.doesNotMatch(html,/私下标记|他全说中了|别让他看穿|我在等他改口/)
      }
    }
  }
})
test('真实私屏只在密录展示本席信息，视角切换不把他席身份、存药或私记写入图表',()=>{
  const guard=highlight(22).frame
  const witch=new Director('classic',examples.classic,4).frames.at(-1)
  for (const frame of [guard,witch]) {
    const own=project(frame,true,true),shared=project(frame,true)
    assert.equal(charts(own),charts(shared))
    assert.doesNotMatch(profile(own,own.seat.id),chartSecrets)
    assert.match(journal(own),new RegExp(own.seat.role))
    assert.equal(journal(own).includes('bottle'),own.seat.role==='女巫')
    assert.equal(shared.seat,undefined)
  }
  const god=project(highlight(18).frame,true)
  assert.match(profile(god,3),/wolf\.webp/)
  assert.match(profile(god,3),/他全说中了/)
  assert.match(factionRings(god),/factions.*vials/s)
  assert.match(constellationGraph(god),/data-icon="狼人"/)
  const end=project(highlight(24).frame)
  assert.match(profile(end,3),/wolf\.webp/)
  assert.doesNotMatch(profile(end,3)+report(end),/他全说中了|心声轨迹/)
  assert.doesNotMatch(factionRings(end),/factions|bottle/)
})
test('旧导演轨按当前幕回溯，黎明前不推定出局，终局和新快照优先且补回逐轮密谋',()=>{
  for (const [mode] of simulations) {
    const {frames}=new Director(mode)
    const end=frames.at(-1)
    const beforeEnd=collectDirectorNights(frames,frames.length-2)
    assert.equal(beforeEnd.length,end.finale.nights.length)
    for (const [i,n] of beforeEnd.entries()) {
      const truth=end.finale.nights[i]
      for (const key of ['day','knife','guard','save','poison','deaths']) assert.deepEqual(n[key] || 0,truth[key] || 0,key)
      assert.equal(n.pending,false)
      assert.equal(n.check?.target,truth.check?.target)
      assert.equal(n.check?.result,truth.check?.result)
      assert.equal(n.check?.actor,truth.check?.id)
      const plots=frames.filter(f=>f.day===n.day && f.observer.fx==='plot')
      assert.deepEqual(n.plots,plots.map((f,j)=>({round:j+1,entries:f.observer.dialogue})))
    }
    const complete=collectDirectorNights(frames)
    assert.deepEqual(complete.map(n=>n.plots),beforeEnd.map(n=>n.plots))
    assert.deepEqual(collectDirectorNights(frames.map(f=>({...f,observer:undefined}))),[])
    assert.deepEqual(collectDirectorNights(frames.map(f=>project(f))),[])
    assert.deepEqual(collectDirectorNights(frames.map(f=>({...f,human:2}))),[])
  }
  const {frames}=new Director('clash')
  const at=fx=>collectDirectorNights(frames,frames.findIndex(f=>f.observer.fx===fx))[0]
  assert.equal(at('plot').plots.length,1)
  assert.ok(!('knife' in at('plot')) && !('check' in at('guard')))
  assert.equal(at('clash').clash,true)
  assert.ok(at('clash').pending && !('deaths' in at('clash')))
  const plot=structuredClone(frames[1])
  plot.observer.dialogue[0].text='[Sigh] 只到本幕'
  const authoritative={day:1,knife:8,pending:false,deaths:[{id:8,cause:'刀死'}]}
  for (const f of [{phase:'end',observer:plot.observer,finale:{nights:[authoritative]}},
    {phase:'waiting',observer:{nights:[authoritative]}}]) {
    const [n]=collectDirectorNights([plot,{...f,game:plot.game}])
    assert.equal(n.knife,8)
    assert.equal(n.plots[0].entries[0].text,'只到本幕')
    assert.equal(plot.observer.dialogue[0].text,'[Sigh] 只到本幕')
  }
  assert.deepEqual(collectDirectorNights(frames,-1),[])
})

test('旧刀票只从已播落刀幕补读，兼容旧逐夜快照与终局汇总，优先使用结构化票据',()=>{
  const frame={game:'旧局',day:1,phase:'night',observer:{fx:'knife',pack:[4,2],target:1,source:2,
    detail:'2号刀1号，4号刀1号。裁决顺序 4号、2号'}}
  const votes=[{id:2,target:1},{id:4,target:1}]
  const summary={day:1,plots:[],knife:1,pending:false,deaths:[]}
  const end={game:'旧局',day:1,phase:'end',finale:{nights:[summary]}}
  const old={...frame,observer:{...frame.observer,nights:[{...summary,pending:true}]}}
  for (const f of [frame,old]) {
    const replay=[{game:f.game,phase:'night',day:1,observer:{identities:{}}},f,end]
    assert.ok(!collectDirectorNights(replay,0)[0].knifeVotes)
    assert.deepEqual(collectDirectorNights(replay,1)[0].knifeVotes,votes)
    assert.deepEqual(collectDirectorNights(replay)[0].knifeVotes,votes)
    assert.deepEqual(collectDirectorNights(replay.map(f=>({...f,seat:{id:2}}))),[])
  }
  const withVotes={...old,observer:{...old.observer,nights:[{...summary,knifeVotes:votes.toReversed()}]}}
  assert.deepEqual(collectDirectorNights([withVotes])[0].knifeVotes,votes.toReversed())
  const recover=detail=>collectDirectorNights([{...frame,observer:{...frame.observer,detail}}])[0]
  assert.deepEqual(recover('2号刀1号，4号弃票').knifeVotes,[votes[0],{id:4,target:0}])
  for (const detail of ['2号刀1号','2号刀1号，2号弃票','裁决顺序 2号、4号','4号刀13号，2号弃票'])
    assert.ok(!recover(detail).knifeVotes)
})

test('逐夜暗战与时间线同显刀票、加时结果和裁决者，未定不猜票，降权清除',()=>{
  const f=highlight(17).frame,view=project(f,true)
  const knifeFirstVotes=[{id:2,target:1},{id:4,target:9}]
  const base={day:1,pending:true,plots:[{round:3,entries:[{id:2,text:'好。'},{id:4,text:'过'}]}],knifeFirstVotes}
  assert.match(nightCard(view,base),/第 3 轮 · 密谋加时.*初票分歧.*2号刀1号 · 4号刀9号/s)
  assert.doesNotMatch(nightCard(view,base),/加时重投|裁决|狼队空刀|狼人落刀/)
  const night={...base,knifeVotes:knifeFirstVotes,knife:1,knifeDecider:2}
  for (const tab of [0,3]) {
    assert.match(logPanel({...view,nights:[night]},tab),/初票分歧.*加时重投仍平票 · 队序2号裁决.*2号刀1号 · 4号刀9号/s)
    assert.doesNotMatch(logPanel({...project(f),nights:[night]},tab),/刀票|初票分歧|队序2号裁决/)
  }
  const result=(knife,...targets)=>nightCard(view,{...base,knife,knifeVotes:targets.map((target,i)=>({id:2+i*2,target}))})
  assert.match(result(1,1,1),/加时重投统一.*2号刀1号 · 4号刀1号/)
  assert.match(result(1,1,0),/加时重投最高票落刀.*4号弃票/)
  assert.match(result(0,0,0),/狼队空刀.*加时重投全弃.*2号弃票 · 4号弃票/s)
  assert.doesNotMatch(nightCard(view,{day:1,knife:1}),/knife-notes|刀票|加时/)
})

test('卷宗四栏分轨，逐夜倒序展示已结清行动，星盘支持分轮、空守和自守',()=>{
  const {frames}=new Director('full')
  const f=frames.at(-1),view={...project(f,true),nights:collectDirectorNights(frames)}
  const html=logPanel(view)
  assert.deepEqual([...html.matchAll(/data-tab="(\d)"/g)].map(m=>+m[1]),[3,1,0,2])
  assert.deepEqual([...html.matchAll(/data-night="(\d+)"/g)].map(m=>+m[1]),[3,2,1])
  assert.equal((html.match(/<button data-profile=/g) || []).length,12)
  for (const key of ['逐夜暗战','全席身份与存活状态','狼人落刀','守卫守护','预言家查验','查杀','女巫解药','女巫毒药',
    '平安夜','白天放逐','猎人开枪','data-cause="枪决"','data-cause="放逐"','data-cause="毒死"','狼队密谋（2 轮）']) assert.ok(html.includes(key),key)
  assert.doesNotMatch(html,/wolf-plots" open/)
  const graph=logPanel(view,1,'all',1)
  for (const key of ['knife','guard','inspect','medicine']) {
    assert.ok(graph.includes('data-filter="'+key+'"'))
    assert.ok(graph.includes('flow '+key+' skill filtered'))
  }
  assert.match(graph,/<title>预言家 1号 → 3号 · 查验（查杀）<\/title>/)
  const current={...view,nights:[{day:1,pending:true,plots:[]}]}
  assert.match(logPanel(current),/进行中/)
  assert.doesNotMatch(logPanel(current),/平安夜|狼队空刀|空守/)
  const empty={...view,nights:[{day:1,pending:true,knife:0,guard:0}]}
  assert.match(logPanel(empty),/狼队空刀.*空守/s)
  const self={...view,nights:[{day:1,guard:{actor:4,target:4},pending:true}]}
  assert.match(constellationGraph(self,1),/flow guard skill filtered" data-from="4" data-to="4"/)
  const clash=new Director('clash').frames
  const card=logPanel({...project(clash.at(-1),true),nights:collectDirectorNights(clash)})
  assert.match(card,/奶穿死.*同守同救 · 奶穿/s)
  assert.match(card,/金水/)
  assert.match(logPanel(view,2),/胜负裁决/)
})

test('时间线按轮次先密谋后天亮，筛选公开发言与关键动作，公开各入口拒绝夜间数据',()=>{
  const {frames}=new Director('extra'),f=frames.at(-1)
  const nights=collectDirectorNights(frames)
  nights[0].plots[0].entries[0].text='密谋暗语<script>'
  const view={...project(f,true),nights}
  const all=logPanel(view,0)
  assert.match(all,/第 1 轮.*密谋暗语&lt;script&gt;.*狼人落刀.*黎明.*遗言.*枪决.*第 2 轮.*data-night="2"/s)
  assert.doesNotMatch(all,/<script>/)
  assert.match(all,/全部.*关键动作.*仅夜间暗战.*公开发言/s)
  assert.match(logPanel(view,0,'key'),/女巫毒药.*黎明.*枪决.*警长.*放逐/s)
  assert.doesNotMatch(logPanel(view,0,'night'),/class="entry"/)
  assert.doesNotMatch(logPanel(view,0,'speech'),/data-night=|密谋暗语|data-mark="枪决"/)
  for (const pub of [project(f),project({...f,human:2},true),project({...f,seat:{id:2}},true,true)]) {
    const mixed={...pub,nights}
    assert.equal(logPanel(mixed,3),logPanel(pub,1))
    assert.equal((logPanel(mixed).match(/data-tab=/g) || []).length,3)
    assert.match(logPanel(mixed,0,'key'),/关键转折.*黎明.*枪决.*亮票.*放逐/s)
    for (const tab of [0,1,2,3]) assert.doesNotMatch(logPanel(mixed,tab,'night'),
      /seat-strip|逐夜暗战|仅夜间暗战|密谋暗语|data-night=|data-action=|data-filter="(?:knife|guard|inspect|medicine)"/)
  }
})

test('星盘分轮保留公开点名、实枪、警长加权与复票，攻防统计不把口头支持算作投票',()=>{
  const view=project(highlight(19).frame),graph=constellationGraph(view)
  assert.equal((graph.match(/data-profile=/g) || []).length,7)
  assert.match(graph,/flow support/)
  assert.match(graph,/flow doubt/)
  assert.match(graph,/flow revote changed/)
  assert.doesNotMatch(constellationGraph(view,1),/flow revote/)
  assert.match(voteBars(view.ballots[1],view),/无票权 · 3号、5号/)
  assert.match(seatRadar(view,2),/投出正票<strong>2.*弃票 1 · 改票 1/s)
  assert.match(seatRadar(view,2),/支持 · 7号.*质疑 · 7号/s)
  const extra=project(highlight(17).frame)
  const buttons=[...constellationGraph(extra).matchAll(/data-filter="(\w+)"[^>]*>([^<]+)<\/button>/g)]
  assert.deepEqual(buttons.map(m=>m.slice(1)),[['vote','放逐'],['elect','竞选'],['heavy','×1.5'],['changed','改投'],
    ['support','支持'],['doubt','质疑'],['shot','枪决']])
  assert.match(constellationGraph(extra),/flow elect/)
  assert.match(constellationGraph(extra),/flow vote heavy/)
  assert.match(constellationGraph(extra),/flow shot/)
  assert.match(voteBars(extra.ballots[0],extra),/class="weighted"/)
  const waiting=project(highlight(16).frame)
  assert.doesNotMatch(constellationGraph(waiting),/flow vote/)
  assert.equal((logPanel(waiting).match(/<table>/g) || []).length,1)
})
const ending=mode=>project(new Director(mode).frames.at(-1))
test('八局终局评分和旧录像逐席一致，按阵营选 MVP 与 SVP，和局仅全场第一获奖',()=>{
  for (const v of [null,{}, {...ending('red'),roles:null}, {...ending('red'),result:null},
    {...ending('red'),config:{seats:[]}}]) assert.equal(rateMatch(v),null)
  for (const [mode] of simulations) {
    const view=ending(mode),before=structuredClone(view)
    const ratings=rateMatch(view),{ranking,mvp,svp,seats}=ratings
    assert.equal(ratings.version,4)
    assert.deepEqual(view,before)
    assert.deepEqual(rateMatch({...view,finale:undefined}),ratings)
    assert.deepEqual(rateMatch({...view,recap:['第1夜 · 刀落2号。2号刀死']}),ratings)
    assert.deepEqual(ranking.toSorted((a,b)=>a-b),ids(view.config.n))
    const draw=view.result==='和局'
    assert.equal(mvp,draw?ranking[0]:ranking.find(id=>seats[id].won))
    assert.equal(svp,draw?0:ranking.find(id=>!seats[id].won))
    for (const [i,id] of ranking.entries()) {
      const {score,grade,model,role,camp,won,title,tags,comment}=seats[id]
      assert.ok(Number.isInteger(score) && score>=50 && score<=99)
      assert.ok(!i || score<=seats[ranking[i-1]].score)
      assert.equal(grade,score>=90?'S':score>=82?'A+':score>=74?'A':score>=65?'B':'C')
      assert.equal(model,view.config.seats[id-1].model)
      assert.equal(role,view.roles[id])
      assert.equal(camp,role==='狼人'?'狼人':'好人')
      assert.equal(won,view.result===camp+'胜')
      assert.equal(title,id===mvp?'MVP':id===svp?'SVP':'')
      assert.ok(tags.length>=1 && tags.length<=2)
      assert.match(comment,/^[^。]+。$/)
      assert.doesNotMatch(comment,/undefined|NaN/)
    }
  }
  const upset=rateMatch({...ending('clash'),config:preset(5),roles:{1:'预言家',2:'狼人',3:'狼人',4:'平民',5:'平民'},
    history:[],alive:[1,2],finale:{nights:[{check:{target:3}}]}})
  assert.equal(upset.ranking[0],upset.svp)
  assert.equal(upset.seats[upset.mvp].camp,'狼人')
})

test('同分依次比较胜方、存活和座号，无败方不授 SVP',()=>{
  const view={config:preset(5),roles:{1:'狼人',2:'预言家',3:'平民',4:'猎人',5:'平民'},
    alive:[3,5],result:'好人胜',finale:{nights:[{day:1,knife:5,deaths:[]}]},
    history:[{day:1,title:'警长',line:'1号当选。'},{day:1,speaker:1,line:'我先说。'},
      {day:1,gone:[1]},{title:'警徽',line:'1号交徽给3号。'},
      {speaker:4,line:'遗言'},{speaker:4,line:'发言'},{ballot:tally('vote',[4,5],{4:{target:5},5:{target:0}})}]}
  const {ranking,seats}=rateMatch(view)
  assert.equal(seats[4].score,seats[5].score)
  assert.equal(seats[1].score,seats[2].score)
  assert.deepEqual(ranking,[3,5,4,2,1])
  assert.equal(rateMatch({...view,roles:{...view.roles,1:'平民'}}).svp,0)
})

test('查验、刀口、同守同救折算、误救狼、精准刀神、毒药与开枪均按 v4 核实，并兼容旧录像奶穿',()=>{
  const base={...ending('full'),history:[],finale:{nights:[]}}
  const score=(id,night,history=[])=>rateMatch({...base,history,finale:{nights:night?[{day:1,...night}]:[]}}).seats[id]
  const check=target=>score(1,{check:{id:1,target},deaths:[]})
  assert.ok(check(3).score>check(2).score && check(2).score>score(1).score)
  assert.match(check(3).comment,/3号是狼人/)
  const checks=targets=>rateMatch({...base,finale:{nights:targets.map(target=>({check:{target},deaths:[]}))}}).seats[1]
  assert.deepEqual(checks([3,3]),check(3))
  assert.match(checks([3,7]).comment,/查出2名狼人/)
  const saved={knife:2,save:2,deaths:[]},savedGod={knife:1,save:1,deaths:[]},guarded={knife:2,guard:2,deaths:[]}
  const earlyVil=score(4,saved),earlyGod=score(4,savedGod),late=score(4,{...saved,day:2})
  assert.deepEqual([earlyVil.tags[0],earlyGod.tags[0],late.tags[0]],['首夜救人','首夜救神','妙手回春'])
  assert.deepEqual([earlyVil.score-score(4).score,earlyGod.score-score(4).score,late.score-score(4).score],[2,6,12])
  const guardD1=score(10,guarded),guardD2=score(10,{...guarded,day:2})
  assert.deepEqual([guardD1.tags[0],guardD2.tags[0]],['首夜神守','守护成功'])
  assert.deepEqual([guardD1.score-score(10).score,guardD2.score-score(10).score],[16,12])
  // v4 同守同救平安存活：双方按 75% 折算得分，且不误标奶穿
  const bothD1God={knife:1,save:1,guard:1,deaths:[]},bothD2={day:2,knife:2,save:2,guard:2,deaths:[]}
  assert.deepEqual([score(4,bothD1God).score-score(4).score,score(10,bothD1God).score-score(10).score],[5,12])
  assert.deepEqual([score(4,bothD2).score-score(4).score,score(10,bothD2).score-score(10).score],[9,9])
  assert.equal(score(4,bothD1God).tags[0],'同守同救')
  // 自刀骗药：狼人 +8，误救狼人的女巫 -4
  const trick=score(3,{knife:3,save:3,deaths:[]})
  assert.equal(trick.tags[0],'自刀骗药')
  assert.equal(trick.score-score(3).score,8)
  const fooledWitch=score(4,{knife:3,save:3,deaths:[]})
  assert.equal(fooledWitch.tags[0],'误救狼人')
  assert.equal(fooledWitch.score-score(4).score,-4)
  assert.deepEqual(score(3,{knife:3,save:3,guard:3,deaths:[{id:3,cause:'奶穿死'}]}),score(3))
  assert.deepEqual(score(3,{knife:3,save:3,poison:3,deaths:[{id:3,cause:'毒死'}]}),score(3))
  const vilLead=score(2,null,[{title:'警长',line:'2号当选。'}])
  assert.equal(vilLead.tags[0],'带队夺徽')
  assert.equal(vilLead.score-score(2).score,3)
  assert.equal(check(3).score-score(1).score,10)
  assert.equal(check(2).score-score(1).score,3)
  assert.equal(check(3).tags[0],'查杀出局')
  const live=rateMatch({...base,alive:[1,3],finale:{nights:[{check:{target:3}}]}}).seats[1]
  assert.deepEqual([live.tags[0],live.score-score(1).score],['查出狼人',7])
  const lead=score(1,null,[{title:'警长',line:'1 号当选。'},{title:'警徽',line:'1号交徽给4号。'}])
  assert.deepEqual(lead.tags,['警长带队','交徽同阵营'])
  assert.equal(lead.score-score(1).score,8)
  assert.equal(score(1,null,[{title:'警徽',line:'1号交徽给4号。'}]).score-score(1).score,5)
  const legacyClash={...saved,guard:2,deaths:[{id:2,cause:'奶穿死'}]}
  for (const id of [4,10]) assert.deepEqual(score(id,legacyClash),score(id))
  assert.deepEqual(score(10,{...guarded,poison:2,deaths:[{id:2,cause:'毒死'}]}),score(10))
  const poison=id=>score(4,{poison:id,deaths:[{id,cause:'毒死'}]})
  assert.deepEqual([poison(3).score-score(4).score,poison(2).score-score(4).score],[12,-10])
  assert.ok(poison(2).tags.includes('误毒好人'))
  assert.deepEqual(score(4,{poison:3,deaths:[]}),score(4))
  const shot=id=>score(6,null,[{shot:[6,id],gone:[id]}])
  assert.ok(shot(3).tags.includes('一枪带狼'))
  assert.deepEqual([shot(3).score-score(6).score,shot(2).score-score(6).score],[13,-10])
  assert.ok(shot(2).tags.includes('误射好人'))
  // v4 狼队精准刀神团队贡献：在场狼每人 +3（上限 +6），离场后不补计
  for (const id of [3,7]) {
    const killGod=score(id,{knife:1,deaths:[{id:1,cause:'刀死'}]})
    assert.equal(killGod.score-score(id).score,3)
    assert.equal(killGod.tags[0],'精准刀神')
  }
  const deadWolf=rateMatch({...base,history:[{day:1,title:'放逐',gone:[3]}],finale:{nights:[{day:2,knife:1,deaths:[{id:1,cause:'刀死'}]}]}}).seats[3]
  assert.equal(deadWolf.score,score(3).score)
})

test('狼人按个人夺徽、对质、潜伏、精准刀神与抗推计分，出局日和复票不重复计分',()=>{
  const frame={config:preset(7),roles:{1:'预言家',2:'女巫',3:'狼人',4:'平民',5:'平民',6:'平民',7:'狼人'},
    result:'好人胜',alive:[],finale:{nights:[{day:1,knife:2,deaths:[{id:2,cause:'刀死'}]}]}}
  const seats=(...history)=>rateMatch({...frame,history}).seats
  const duel={day:1,speaker:3,title:'焦点对质',line:'我信他。'}
  const badge={day:1,title:'警长',line:'3号当选。'}
  const exile=id=>({day:1,title:'放逐',gone:[id]})
  const vote=(day,target,kind='vote')=>({day,ballot:tally(kind,[3,4,7],{3:{target},4:{target:3},7:{target:0}})})
  // 第1夜狼队刀死2号女巫，两狼各获 +3 精准刀神
  assert.equal(seats()[7].score,65)
  const lead=seats(badge,duel)
  assert.deepEqual(lead[3].tags,['精准刀神','悍跳夺徽'])
  assert.equal(lead[3].score,65+6+3+3)
  assert.equal(lead[7].score,65)
  assert.equal(seats(duel,exile(3))[3].score,68)
  assert.equal(seats({...badge,speaker:3})[3].score,68)
  const push=seats(vote(1,1),exile(1))
  assert.deepEqual(push[3].tags,['精准刀神','抗推神职'])
  assert.equal(push[3].score,65+3+6+2)
  assert.equal(push[7].score,65+2+2)
  assert.equal(seats(vote(1,5),exile(5))[3].score,65+3+4+2)
  assert.equal(seats(vote(1,1),{day:1,shot:[4,3]},vote(2,0))[3].score,68)
  assert.equal(seats(vote(1,0),exile(3),vote(2,0))[3].score,65)
  assert.equal(seats(vote(1,0),vote(1,0,'revote'))[3].score,67)
  const many=seats(...[1,2,3,4].flatMap(day=>[{...duel,day},vote(day,0)]))
  assert.equal(many[3].score,65+6+4+5)
  assert.equal(many[7].score,65+4+3)
})

test('放逐合并复票不刷双倍分、平民首日弃票保留精准奖、连续弃票扣分，口头自称与竞选票均不作实',()=>{
  const view={...ending('full'),finale:{nights:[]}}
  const seat=(...history)=>rateMatch({...view,history}).seats[2]
  const vote=(target,badge=0,kind='vote',day)=>({...(day?{day}:null),ballot:tally(kind,[2,3],{2:{target},3:{target:5}},badge)})
  assert.deepEqual(seat(vote(3,0,'elect')),seat())
  assert.deepEqual([seat(vote(1)).score-seat().score,seat(vote(5)).score-seat().score],[-3,-2])
  assert.equal(seat(vote(3)).score-seat().score,7)
  assert.equal(seat(vote(3),vote(7)).score-seat().score,15)
  // 平民允许首日弃票 1 次仍保留精准奖（投狼 1 次 +5 + 精准 +2 = +7）
  assert.equal(seat(vote(3),vote(0)).score-seat().score,7)
  // 好人连续 2 次弃票且零投狼扣 -3
  assert.equal(seat(vote(0),vote(0)).score-seat().score,-3)
  assert.ok(seat(vote(0),vote(0)).tags.includes('消极弃票'))
  assert.equal(seat(vote(3),vote(7),vote(3)).score,89)
  assert.ok(seat(vote(3),vote(7)).tags.includes('连续投狼'))
  // 同日初票 + 复票只算一次最终票分，改投中狼额外 +3（不刷 +10 双倍分）
  const revote=vote(3,0,'revote',1)
  revote.ballot.changes=[revote.ballot.votes[0]]
  assert.equal(seat(vote(5,0,'vote',1),revote).score-seat(vote(3,0,'vote',1)).score,3)
  assert.equal(seat(vote(3,0,'vote',1),vote(3,0,'revote',1)).score,seat(vote(3,0,'vote',1)).score)
  assert.ok(seat(vote(3,2)).tags.includes('关键半票'))
  assert.equal(seat(vote(3,2)).score-seat(vote(3)).score,4)
  const hand={title:'警徽',line:'2号交徽给5号。'}
  assert.equal(seat(hand).score-seat().score,4)
  assert.equal(seat({...hand,line:'2号交徽给3号。'}).score,seat().score-2)
  const speech=seat({...hand,speaker:2})
  assert.ok(!speech.tags.includes('交徽同阵营'))
  assert.equal(speech.score-seat().score,4)
  assert.equal(seat({speaker:2,line:'[Sigh] 过。'}).score-seat().score,-6)
  const wolf=rateMatch(ending('clash')).seats[7]
  assert.deepEqual(wolf.tags,['放逐好人','潜伏隐匿'])
})

test('八局命运牌阵逐席核对底牌、存活与真实死因，档案入口与身份印一一对应',()=>{
  const causes=new Set()
  for (const [mode] of simulations) {
    const end=project(new Director(mode).frames.at(-1)),html=finaleRoster(end)
    const cards=Array.from(html.matchAll(/<button [^>]+data-profile="(\d+)" data-cause="([^"]+)"[^>]*>(.*?)<\/button>/gs))
    assert.equal(cards.length,end.config.n)
    const deaths=end.finale.nights.flatMap(n=>n.deaths)
    for (const [i,[,number,cause,body]] of cards.entries()) {
      const id=i+1,role=end.roles[id]
      assert.equal(+number,id)
      assert.match(body,new RegExp('data-icon="'+role+'"'))
      const {vendor,model:modelName}=modelParts(end.config.seats[i].model)
      assert.ok(body.includes(vendor) && body.replaceAll('<wbr>','').includes(modelName))
      const gone=end.history.find(h=>h.gone?.includes(id))
      const expected=end.alive.includes(id)?'幸存':gone.shot?'枪决':
        gone.title.includes('放逐')?'放逐':deaths.find(d=>d.id===id).cause
      assert.equal(cause,expected)
      causes.add(cause)
    }
    assert.equal(html,finaleRoster({...end,finale:{order:end.finale.order}}))
  }
  assert.deepEqual(causes,new Set(['幸存','枪决','放逐','刀死','毒死','奶穿死']))
})

test('逐夜徽章逐项对应刀守验救毒与实际死因，精简快照还原同一行动链',()=>{
  for (const [mode] of simulations) {
    const end=project(new Director(mode).frames.at(-1))
    const html=finaleNights(end)
    assert.equal(html,finaleNights({...end,finale:undefined}))
    assert.doesNotMatch(html,/<p>|裁决顺序/)
    const nights=html.match(/<article .*?<\/article>/gs)
    assert.equal(nights.length,end.finale.nights.length)
    for (const [i,n] of end.finale.nights.entries()) {
      const card=nights[i]
      assert.ok(card.includes('data-night="'+n.day+'"'))
      const actions=Array.from(card.matchAll(/data-action="([^"]+)".*?<b class="coin">(\d+)<\/b>/g),m=>[m[1],+m[2]])
      const expected=[['狼人',n.knife],['守卫',n.guard],['预言家',n.check?.target],['解药',n.save],['毒药',n.poison]]
      assert.deepEqual(actions,expected.filter(([,target])=>target))
      assert.equal(card.includes('平安夜'),!n.deaths.length)
      assert.equal(card.includes('同守同救奶穿'),n.deaths.some(d=>d.cause==='奶穿死'))
      assert.equal(card.includes('查杀'),n.check?.result==='查杀')
      assert.equal(card.includes('>金水<'),n.check?.result==='金水')
      assert.equal((card.match(/class="loss"/g) || []).length,n.deaths.length)
      for (const {id,cause} of n.deaths) assert.match(card,new RegExp('class="loss".*?class="coin">'+id+'</b>.*?data-icon="'+end.roles[id]+'".*?'+cause))
    }
  }
})
test('空刀和缺失记录不推断行动、身份或死因，结构化终局优先于文本',()=>{
  const end=project(highlight(24).frame)
  const empty={...end,finale:{nights:[{day:1,deaths:[]}]},history:[]}
  assert.match(finaleNights(empty),/空刀/)
  assert.doesNotMatch(finaleNights(empty),/刀死|毒死|奶穿|查杀|data-action="守卫"/)
  assert.doesNotMatch(finaleRoster(empty),/刀死|毒死|放逐|枪决/)
  const legacy=finaleNights({...empty,finale:undefined,recap:['第 1 夜 · 6号守护记录缺失 <标签>']})
  assert.match(legacy,/data-icon="守卫".*data-icon="平民".*&lt;标签&gt;/)
  assert.doesNotMatch(legacy,/平安夜|空刀|<标签>/)
  assert.match(finaleNights({...empty,finale:undefined,recap:['首夜守护 2 号']}),/夜间记录.*data-icon="守卫".*data-icon="平民"/s)
})
test('复盘转折只标记公开票箱与裁判公告，保留改投、枪决、警徽和对质的席位身份',()=>{
  const turns=mode=>finaleTurns(project(new Director(mode).frames.at(-1)))
  assert.match(turns('full'),/复票改投.*?class="coin".*?data-icon="狼人"/s)
  assert.match(turns('extra'),/猎人开枪.*?data-icon="猎人".*?警长加冕.*?焦点对质.*?交徽.*?data-icon="女巫"/s)
  assert.match(turns('tear'),/data-icon="撕徽".*?class="coin">1</s)
  assert.equal(finaleTurns({...project(highlight(24).frame),history:[{title:'发言',speaker:3,line:'1号交徽给2号。'}]}),'')
})

test('公告按净宽选一至三行，九席与十二席清单同屏、席号和标点不拆开',()=>{
  const sample='5号、6号、7号、9号、10号、11号、12号、1号、2号参选。'
  const all=ids(12).map(id=>id+'号').join('、')+'留选。'
  const measure=text=>Array.from(text).reduce((w,c)=>w+(/\d/.test(c)?.595:1.015),0)
  for (const [width,height] of [[1920,1080],[1280,720]]) {
    const rem=100*viewport(width,height).unit
    const available=(width*.935-9*rem)/rem-.46
    const short=captionLayout('天黑了。',available,measure)
    assert.deepEqual(short,{lines:['天黑了。'],size:.86})
    const {lines,size}=captionLayout(sample,available,measure)
    assert.deepEqual(lines,['5号、6号、7号、9号、10号、','11号、12号、1号、2号参选。'])
    assert.ok(size>=.4 && size<=.62)
    assert.ok(lines.every(s=>measure(s)*size*rem<=available*rem+.01))
    for (const [space,rows] of [[available,2],[6.84,3]]) {
      const layout=captionLayout(all,space,measure)
      assert.equal(layout.lines.length,rows)
      assert.equal(layout.lines.join(''),all)
      assert.ok(layout.lines.slice(0,-1).every(s=>s.endsWith('号、')))
      assert.ok(layout.lines.every(s=>measure(s)*layout.size<=space+.001))
      assert.ok(.16+.48+.12+rows*layout.size*1.3<2.55)
    }
  }
  for (const [phase,line] of [['run',sample],['stay',all]]) {
    const f={phase,line,audio:'公告',cues:[[0,line.slice(0,6)],[2,line.slice(6)]]}
    assert.deepEqual(speechScript(f).map(s=>s.text),[line])
  }
})

test('每页至多 28 字，先断句再按词分镜，数字席号与原文完整保留',()=>{
  const sentence='我验了三号，他是狼人。今天请大家把票投给他！'
  const clause='这枚警徽请交给昨晚救人的女巫，'
  const word='这是一段没有标点也要正确分词的公开发言请相信'
  for (const line of [sentence.repeat(3),clause.repeat(4),word+'OpenAI Gemini 和 12号的查验记录',
    '湖'.repeat(27)+'12号预言家昨夜验过我。','湖'.repeat(28)+'。下一句。','🌙三号！'.repeat(18),'A'.repeat(70),'']) {
    const parts=pages(line)
    assert.equal(parts.join(''),line)
    for (const part of parts) {
      assert.ok(Array.from(part).length<=28)
      assert.doesNotMatch(part,/^[，。！？]/)
    }
  }
  assert.equal(pages(sentence.repeat(2))[0],sentence)
  assert.equal(pages(clause.repeat(3))[0],clause)
  assert.ok(pages(word+'OpenAI Gemini 和 12号的查验记录').some(x=>x.includes('OpenAI')))
  assert.ok(pages('湖'.repeat(27)+'12号预言家昨夜验过我。').some(x=>x.includes('12号')))
  assert.ok(pages('湖'.repeat(26)+'预言家昨夜验过我。').some(x=>x.includes('预言家')))
  for (const [mode] of simulations) for (const {line} of new Director(mode).frames) {
    assert.equal(pages(line).join(''),line)
    assert.ok(pages(line).every(part=>Array.from(part).length<=28))
  }
})

test('终局趋势逐批对应公告，实际救人、实毒、枪决、查杀与和局按事实颁章',()=>{
  for (const [mode] of simulations) {
    const end=project(new Director(mode).frames.at(-1)),html=finaleAwards(end)
    const nodes=end.history.filter(h=>h.gone)
    assert.equal((finaleTimeline(end).match(/<circle /g) || []).length,nodes.length+1)
    assert.equal((finaleTimeline(end).match(/开枪/g) || []).length,nodes.filter(h=>h.shot).length)
    const count=(html.match(/class="medal"/g) || []).length
    assert.ok(count>=2 && count<=4)
    assert.equal(html.includes('一枪定音'),nodes.some(h=>h.shot))
    assert.equal(html.includes('静水深流'),end.quiet===2)
    if (mode==='clash') assert.doesNotMatch(html,/妙手回春/)
    if (mode==='classic') assert.match(html,/妙手回春.*绝命毒剂.*星瞳破局/s)
    if (mode==='red') assert.match(html,/暗夜潜行/)
    if (mode==='draw') assert.match(html,/长夜守望/)
  }
  const end=project(highlight(25).frame)
  const weighted=tally('vote',[1,2,3],{1:{target:2},2:{target:3},3:{}},1)
  assert.match(finaleAwards({...end,history:[{day:1,ballot:weighted}]}),/铁血警徽/)
  assert.doesNotMatch(finaleAwards(end),/铁血警徽/)
})
test('席位名、公开原话与私记不能注入图表标签',()=>{
  const f=project(highlight(19).frame)
  f.config=structuredClone(f.config)
  f.config.seats[0].model='"><script>'
  f.history=[...f.history,{day:2,speaker:1,title:'发言',line:'<script>'}]
  assert.doesNotMatch(logPanel(f,0)+profile(f,1)+charts(f),/<script>/)
})

test('全模型组局默认上帝透视，五至十二人可开倒影，切回盲猜也不能再接管',()=>{
  for (let n=5;n<=12;n++) {
    const {director,god}=startCustom(preset(n))
    assert.equal(god,true)
    assert.equal(director.canJoin,false)
    assert.equal(locks(director.frame,god).reflection,'')
    const plot=director.seek(director.frames.findIndex(f=>f.observer.fx==='plot'))
    assert.equal(project(plot,god).reflectionRole,'狼人')
    assert.ok(locks(plot,false).reflection.includes('上帝透视'))
    director.seek(director.frames.findIndex(f=>f.phase==='speak'))
    assert.equal(director.takeOver(director.frame.speaker),undefined)
  }
})

test('选择盲猜观战只回看已到达的公开幕，最新结算边界可接管活席',()=>{
  for (let n=5;n<=12;n++) {
    const {director,god}=startCustom(preset(n),0,'blind')
    assert.equal(god,false)
    const pos=director.frames.findIndex(f=>f.phase==='speak')
    const f=director.seek(pos)
    const steps=timeline(director,god)
    assert.equal(steps.at(-1).index,pos)
    assert.equal(steps.filter(s=>s.mark==='入夜').length,1)
    assert.equal(director.canJoin,true)
    const seat=director.takeOver(f.speaker)
    assert.equal(seat.seat.id,f.speaker)
    assert.deepEqual(seat.history,f.history)
    assert.equal(director.canJoin,false)
  }
})

test('盲猜和真人开局不泄露心声、倒影或夜行，选座优先于透视偏好',()=>{
  for (const perspective of ['god','blind']) {
    const {director,god}=startCustom(preset(12),8,perspective)
    assert.equal(god,false)
    for (const f of director.frames) {
      assert.ok(audit(f,project(f,true)).isolated)
      assert.match(locks(f,true).reflection,/真人对局/)
      assert.equal(locks(f,true).view,'')
      const own=project(f,true,true)
      assert.equal(own.seat.id,8)
      assert.equal(own.reflectionRole,null)
      assert.equal(own.identities,undefined)
      assert.equal(own.quote,undefined)
    }
  }
  const {director,god}=startCustom(preset(12),0,'blind')
  for (const f of director.frames) assert.ok(audit(f,project(f,god)).isolated)
  const publicOnly=project(director.frame,false)
  delete publicOnly.observer
  assert.match(locks(publicOnly,false).view,/公开观战流/)
  assert.match(locks(publicOnly,false).reflection,/未获身份倒影权限/)
})

const spiritsFor=f=>reflections(f,layout(f.config.n),art,1920)
const shotAt=(f,age)=>feedback(f,age,layout(f.config.n),1920)

const fxManifest=JSON.parse(readFileSync(new URL('../assets/fx/manifest.json',import.meta.url)))
const allArt={...art,...Object.fromEntries(fxManifest.map(a=>[a.file.slice(0,-5),a]))}
const fxNames=fxManifest.map(a=>a.file.slice(0,-5))
function filmAt(f,age) {
  const xs=layout(f.config.n),layers=spiritsFor(f).map(l=>animateSpirit(l,age,1920))
  const v={...viewport(1920,1080),age,zoom:1,pan:0,shake:[0,0],departures:[],layers,
    heights:xs.map(()=>168),energy:.3,closing:1,finale:f.result==='狼人胜'?-1:f.result==='好人胜'?1:2}
  v.effects=cinematicLayers(f,v,xs,allArt)
  const ctx={canvas:{width:1920,height:1080},resetTransform(){},clearRect(){},setTransform(){},
    save(){},restore(){},setLineDash(){},createLinearGradient(){return {addColorStop(){}}},
    beginPath(){},ellipse(){},moveTo(){},lineTo(){},quadraticCurveTo(){},closePath(){},fill(){},stroke(){}}
  const data=paintLake(ctx,f,v,xs,{legal:[],cue:0,cueStart:0})
  assert.ok(data.every(Number.isFinite))
  return {effects:v.effects,data}
}

test('电影特效清单和磁盘一一对应，锚点、比例、混合及四格边界完整',()=>{
  const folder=new URL('../assets/fx/',import.meta.url)
  assert.equal(fxManifest.length,12)
  assert.equal(new Set(fxNames).size,12)
  assert.deepEqual(fxManifest.map(a=>a.file).sort(),readdirSync(folder).filter(f=>f.endsWith('.webp')).sort())
  for (const entry of fxManifest) {
    const {file,width,height,anchorX,anchorY,category,desc,blend}=entry
    const bytes=readFileSync(new URL(file,folder))
    assert.equal(bytes.toString('ascii',0,4),'RIFF')
    assert.equal(bytes.toString('ascii',8,12),'WEBP')
    assert.ok(category && desc && width>0 && height>0)
    assert.deepEqual([anchorX,anchorY],[.5,.5])
    assert.equal(blend,/^fx-(check-gold|check-crimson|elixir|shatter|smoke-sprite)\.webp$/.test(file)?'screen':'normal')
    if (category==='particle') {
      const {columns,rows,frameWidth,frameHeight}=entry
      assert.deepEqual([columns,rows,frameWidth*columns,frameHeight*rows],[2,2,width,height])
    }
  }
})

test('真实高光逐招命中十二张贴图，查验、冰盾和警徽按幕龄切换，本体与倒影共用参数',()=>{
  const seen=new Set(),tiles=new Set()
  for (const [index,age,expected] of [
    [1,.7,[]],[2,.35,[]],[2,.59,['claw']],[3,.51,['aegis']],[4,.92,['aegis','elixir']],
    [4,1.13,['shatter']],[5,1.14,['astrolabe']],[6,1.14,['astrolabe']],
    [5,1.4,['astrolabe','check-gold']],[6,1.23,['astrolabe','check-crimson']],
    [7,1.3,['elixir']],[8,1.23,['venom']],[13,1.3,['emblem']],[14,.73,['emblem']],
    [15,.44,['emblem']],[15,.52,['emblem-shatter']],[21,.29,[]],[21,.46,['muzzle']],
    [21,1.44,['muzzle']],[16,.86,[]],[17,.59,[]],[19,.57,[]],[20,1.3,[]],[24,1.5,[]],[25,1.6,[]],[26,1.62,[]]
  ]) {
    const view=project(highlight(index).frame,true)
    const {effects,data}=filmAt(view,age)
    const main=effects.filter(l=>l.asset.startsWith('fx-'))
    assert.deepEqual(main.map(l=>l.asset),expected.map(name=>'fx-'+name),scenes[index][0])
    for (const l of main) {
      assert.ok(l.reflect && l.progress>0 && l.smokeOut<1 && l.flow[2]>0)
      assert.equal(l.blend,allArt[l.asset].blend)
      assert.equal(l.mode,/claw|muzzle|check/.test(l.asset)?'wipe':/aegis|venom|elixir/.test(l.asset)?'rise':'radial')
      seen.add(l.asset)
    }
    assert.ok(data.length>0 && data.length%12===0,scenes[index][0])
    for (let i=6;i<data.length;i+=12) tiles.add(data[i])
    seen.add('fx-smoke-sprite')
    assert.deepEqual(filmAt(view,4.6).effects,[])
    assert.deepEqual(filmAt(view,age),{effects,data})
  }
  assert.deepEqual(tiles,new Set([0,1,2,3]))
  assert.deepEqual(seen,new Set(fxNames))
  const knife=project(highlight(2).frame,true)
  assert.ok(!filmAt(knife,.74).effects[0].mirror)
  assert.ok(filmAt({...knife,target:1},.74).effects[0].mirror)
  assert.ok(filmAt(knife,1.84).effects[0].smokeOut>0)
  assert.deepEqual(filmAt(knife,2.5).effects,[])
  assert.deepEqual(filmAt({...knife,target:undefined},.9).effects,[])
  assert.deepEqual(filmAt(project(highlight(21).frame,true),2.2).effects,[])
  const inspect=project(highlight(5).frame,true)
  assert.deepEqual(filmAt(inspect,1.1),filmAt({...inspect,inspectResult:'查杀'},1.1))
})

test('夜幕的三种受限视角不下发特效实例，切回时清空正在消散的纹理与粒子',()=>{
  for (const i of [1,2,3,4,5,6,7,8]) {
    const raw=highlight(i).frame,human={...raw,human:2,seat:{id:2,role:'平民'}}
    for (const f of [project(raw),project(human,true),project(human,true,true)]) {
      for (const age of [0,.3,.52,.68,1.05,1.18,1.48,2.05,3.11]) {
        const {effects,data}=filmAt(f,age)
        assert.deepEqual(effects,[])
        assert.equal(data.length,0)
        const {shake,flash,shade,shock}=shotAt(f,age)
        assert.deepEqual([shake,flash,shade,shock],[[0,0],0,0,-1])
      }
    }
  }
})

test('报名和留选整组定案后按轮序公开，暗选中禁止候选席与退水信息外流',()=>{
  const {frames}=new Director('extra')
  const run=frames.find(f=>f.phase==='run'),stay=frames.find(f=>f.phase==='stay')
  assert.deepEqual(run.candidates,[1,2,5])
  assert.deepEqual(stay.candidates,run.candidates)
  assert.deepEqual(stay.stage,[1,2])
  for (const f of [run,stay]) {
    const dirty={...f,locked:[2],source:1,target:5,guardian:3,observer:{...f.observer,fx:'knife',stage:[5],target:2}}
    for (const g of [false,true]) {
      const pub=project(dirty,g)
      assert.equal(pub.fx,f.phase)
      assert.deepEqual(pub.candidates,[1,2,5])
      assert.deepEqual(pub.stage,f.phase==='stay'?[1,2]:undefined)
      for (const key of ['source','target','guardian','locked','pack']) assert.ok(!(key in pub))
      assert.deepEqual(spiritsFor(pub),[])
    }
    const pending={...dirty,phase:'turn',stage:[1],human:1,seat:{id:1}}
    for (const own of [true,false]) {
      const view=project(pending,true,own)
      assert.ok(!view.stage && !view.candidates && !view.fx)
    }
  }
})

test('演播保护时长、字符重音与标点停顿',()=>{
  assert.deepEqual(minimum,{
    knife:4100,inspect:4300,save:4000,poison:4000,guard:3800,clash:4400,shot:4200,
    reveal:4600,badge:3800,transfer:3900,tear:3900,duel:4000,plot:4500,dawn:4000,
    exile:3900,night:3500,waiting:2600
  })
  const energy=cadence('对，错',3)
  assert.ok(energy(.47)>0 && energy(2.61)>0 && energy(.47)!==energy(2.61))
  assert.equal(energy(1.5),0)
  assert.equal(energy(3.1),0)
})

test('六次冲击按幕龄采样，闪帧限于 120 毫秒，空刀与无正票不命中',()=>{
  for (const [index,at] of [[2,.68],[4,1.10],[6,1.18],[15,.48],[17,.95],[21,.5]]) {
    const f=project(highlight(index).frame,true)
    const hit=shotAt(f,at)
    assert.equal(hit.flash,1)
    assert.ok(hit.shade>=.2 && hit.shade<=.45)
    assert.ok(Math.hypot(...hit.shake)>5)
    const duration=index===6?.1:.12
    assert.ok(Math.abs(shotAt(f,at+duration/2).flash-.5)<1e-6)
    assert.equal(shotAt(f,at+duration+.001).flash,0)
    assert.deepEqual(shotAt(f,at+.43).shake,[0,0])
    assert.deepEqual(shotAt(f,at-.01).shake,[0,0])
    assert.deepEqual(shotAt(f,at),hit)
  }
  const skip={...project(highlight(2).frame,true),target:undefined}
  assert.equal(shotAt(skip,.68).flash,0)
  assert.ok(spiritsFor(skip).every(l=>!l.action))
  const none={...project(highlight(17).frame),ballots:[{leaders:[]}]}
  assert.equal(shotAt(none,.95).flash,0)
  assert.equal(shotAt(project(highlight(5).frame,true),1.18).flash,0)
})

test('方向、位移、回落、奶穿双影碎盾与最后一席翻牌后的狼群',()=>{
  for (const [index,at] of [[2,.65],[3,.68],[4,1.05],[5,1.1],[7,.76],[8,.73],[21,.42]]) {
    const f=project(highlight(index).frame,true)
    const layers=spiritsFor(f)
    const l=layers.find(l=>l.id===f.reflectionSeat)
    const sample=age=>({...animateSpirit(l,age,1920)})
    const start=sample(0),hit=sample(at),rest=sample(2.81)
    assert.equal(l.mirror,Number(l.target<l.origin))
    assert.ok(hit.w>start.w && hit.y<start.y)
    assert.ok((hit.cx-start.cx)*(l.target-l.origin)>0)
    assert.equal(rest.w,start.w)
    assert.equal(rest.cx,start.cx)
    assert.deepEqual(sample(at),hit)
    if (index===2) assert.equal(hit.w,start.w*1.34)
    if (index===5) assert.equal(hit.w,start.w*1.28)
    if (index===4) {
      const shield=layers.find(l=>l.asset==='guard')
      assert.equal(shield.id,f.guardian)
      assert.equal(animateSpirit(shield,1.05,1920).alpha,1)
      assert.equal(animateSpirit(shield,1.4,1920).alpha,0)
    }
  }
  const raw={...new Director('full').frames.at(-1),result:'狼人胜'}
  const end=project(raw)
  const win=project(raw,true)
  for (const f of [end,project({...raw,human:1},true),project({...raw,seat:{id:1}},true,true)])
    assert.deepEqual(spiritsFor(f),[])
  const wolves=spiritsFor(win)
  assert.deepEqual(wolves.map(l=>l.id),end.finale.order.filter(id=>end.roles[id]==='狼人'))
  assert.equal(wolves.length,4)
  for (const l of wolves) {
    assert.equal(animateSpirit(l,flipTime(11)+.61,1920).alpha,0)
    assert.equal(animateSpirit(l,flipTime(11)+2,1920).alpha,1)
  }
  for (const f of [{...win,phase:'night'},{...win,roles:{}},end,project(highlight(26).frame)]) assert.deepEqual(spiritsFor(f),[])
})

test('所有技能伪装为夜幕，盲猜、真人共屏与本席私屏均不产生虚影、染色、镜头或额外粒子',()=>{
  // 记录实际绘制指令，覆盖透视字段误放顶层的情况。私屏按钮选择反馈不参与技能。
  const night=highlight(0).frame
  function draw(f) {
    const calls=[]
    const c={canvas:{width:1920,height:1080}}
    for (const name of ['resetTransform','clearRect','setTransform','fillRect','drawImage','beginPath','moveTo','lineTo','stroke','ellipse'])
      c[name]=(...args)=>calls.push([name,c.globalAlpha,...args])
    const v={...viewport(1920,1080),zoom:1,pan:0,time:9,age:.71,night:1,closing:0,finale:0,
      departures:[],layers:spiritsFor(f),...shotAt(f,.71)}
    assert.equal(paintLake(c,f,v,layout(f.config.n),{legal:[]}).length,0)
    assert.deepEqual(cinematicLayers(f,v,layout(f.config.n),allArt),[])
    return calls
  }
  const expected=draw(project(night))
  for (const fx of [...Object.keys(minimum),'run','stay','speech','finale']) {
    const spy={fx,role:'狼人',speaker:3,source:3,target:5,guardian:4,reflectionSeat:3,reflectionRole:'狼人',
      shot:[3,5],pack:[3,7],inspectResult:'查杀',clash:true,links:[{from:3,to:5}],candidates:[3],stage:[3],
      voters:[3],gone:[5],pair:[3,5],result:'狼人胜',finale:{order:ids(7)},roles:night.observer.identities,
      shake:[4,5],flash:1,shade:.4,layers:['wolf'],audio:'私密'}
    const raw={...night,...spy,observer:spy},human={...raw,human:2,seat:{id:2,role:'守卫'}}
    for (const view of [project(raw),project(human,true),project(human,true,true),project({...raw,human:1},true),project(raw,true,true)]) {
      assert.equal(view.fx,'night')
      assert.deepEqual(spiritsFor(view),[])
      for (const key of Object.keys(spy)) if (!['fx','reflectionRole','reflectionSeat'].includes(key)) assert.ok(!(key in view),key)
      for (const time of Object.values(beat)) {
        const {shade,flash,shock,shake,focus}=shotAt(view,time)
        assert.deepEqual([shade,flash,shock,shake,focus],[0,0,-1,[0,0],960])
      }
      assert.deepEqual(draw(view),expected)
    }
  }
})

test('舞台六景只按公开幕次选曲，组局、终局和夜行优先于动作',()=>{
  for (const f of [null,undefined,{phase:'idle'},{phase:'setup'},{phase:'end',result:'和局'},{result:'其他',fx:'shot'}])
    assert.equal(sceneForFrame(f),'idle')
  for (const [result,scene] of [['好人胜','win-good'],['狼人胜','win-wolf']]) {
    const f={phase:'end',result,fx:'reveal'}
    assert.equal(sceneForFrame(f,'setup'),'idle')
    assert.equal(sceneForFrame(f,'log'),scene)
  }
  for (const fx of ['night','plot','knife','guard','inspect','save','poison','clash','shot','reveal'])
    assert.equal(sceneForFrame({phase:'night',fx}),'night')
  for (const phase of ['run','campaign','stay','elect','vote','revote','reveal','pk','focus','shot','badge','transfer'])
    assert.equal(sceneForFrame({phase}),'tension',phase)
  for (const kind of ['elect','vote','revote']) assert.equal(sceneForFrame(project({phase:'waiting',kind})),'tension')
  for (const fx of ['run','stay','reveal','shot','badge','transfer','tear','duel'])
    assert.equal(sceneForFrame({phase:'ready',fx}),'tension',fx)
  for (const phase of ['ready','dawn','speak','last','exile','turn'])
    assert.equal(sceneForFrame({phase,observer:{fx:'shot'},line:'警长竞选'}),'day')
})

function audioRig(t,resume) {
  const starts=[],pans=[],cuts=[],gains=[],sources=[],decodes=[]
  function param() {
    return {value:1,setTargetAtTime(value,time,ramp){this.target=[value,time,ramp]},
      setValueAtTime(value,time){this.from=[value,time];this.value=value},cancelScheduledValues(){},
      linearRampToValueAtTime(value,time){this.to=[value,time];this.value=value},exponentialRampToValueAtTime(){}}
  }
  function node() {
    return {gain:param(),frequency:param(),pan:param(),connect(n){this.output=n;return n},
      start:at=>starts.push(at),stop(at){this.stopTime=at},disconnect:()=>cuts.push(true)}
  }
  globalThis.window=globalThis
  globalThis.AudioContext=class {
    state=resume?'suspended':'running'
    async resume() {await resume;this.state='running'}
    currentTime=0
    sampleRate=80
    createBuffer(){return {getChannelData:()=>new Float32Array(240)}}
    createGain() {
      const gain=node()
      gains.push(gain.gain)
      return gain
    }
    createBiquadFilter=node
    createMediaElementSource=node
    createDynamicsCompressor=node
    createAnalyser=node
    createOscillator=node
    createBufferSource() {
      const source=node()
      sources.push(source)
      return source
    }
    async decodeAudioData(data) {
      const url=new TextDecoder().decode(data)
      decodes.push(url)
      if (url==='损坏') throw Error('解码失败')
      return {url}
    }
    createStereoPanner() {
      const p=node()
      pans.push(p.pan)
      return p
    }
  }
  t.after(()=>{delete globalThis.AudioContext;delete globalThis.window})
  const voice=Object.assign(new EventTarget(),{muted:false,paused:true,ownerDocument:new EventTarget()})
  return {sound:soundStage(voice),voice,starts,pans,cuts,gains,sources,decodes}
}

test('配乐等解锁和签名后仅解码一次，迟到的旧曲不抢播，跨幕交叉淡化独立于动作总线',async t=>{
  const {sound,starts,sources,decodes}=audioRig(t)
  globalThis.__ARENA_SINGLE_HTML__={}
  t.after(()=>{delete globalThis.__ARENA_SINGLE_HTML__})
  const gate=Promise.withResolvers()
  const fetcher=t.mock.method(globalThis,'fetch',async url=>{
    if (url.endsWith('day.m4a')) await gate.promise
    return new Response(url)
  })
  const path=scene=>'assets/audio/bgm-'+scene+'.m4a'
  const url=scene=>'https://music.invalid/'+path(scene)
  await sound.setScene('idle')
  await sound.unlock()
  await sound.setScene('night')
  assert.equal(sound.scene,'night')
  assert.equal(fetcher.mock.callCount(),0)
  assert.equal(starts.length,0)
  registerAssets({'assets/art/lake.webp':'https://music.invalid/lake.webp',
    ...Object.fromEntries(['night','day','tension'].map(scene=>[path(scene),url(scene)]))})
  await Promise.all([sound.syncScene(),sound.syncScene(),sound.ambience(true)])
  assert.deepEqual(decodes,[url('night')])
  assert.equal(fetcher.mock.callCount(),1)
  assert.equal(fetcher.mock.calls[0].arguments[1].credentials,'omit')
  const [first]=sources
  assert.deepEqual(starts,[0])
  assert.equal(first.loop,true)
  assert.deepEqual(first.output.gain.from,[0,0])
  assert.deepEqual(first.output.gain.to,[1,2])
  sound.stop()
  sound.muteEffects(true)
  const delayed=sound.ambience(false)
  assert.equal(first.stopTime,undefined)
  await sound.setScene('tension')
  gate.resolve()
  await delayed
  assert.equal(sound.scene,'tension')
  assert.equal(sources.length,2)
  assert.deepEqual(first.output.gain.to,[0,2])
  assert.equal(first.stopTime,2)
  assert.deepEqual(sources[1].output.gain.to,[1,2])
  await sound.ambience(true)
  assert.equal(sources[2].buffer,first.buffer)
  assert.equal(fetcher.mock.callCount(),3)
  assert.equal(decodes.length,3)
})

test('配乐缺失、网络与解码异常可恢复，按人声播放、音量、静音和页面可见性平滑避让',async t=>{
  const resume=Promise.withResolvers()
  const {sound,voice,sources}=audioRig(t,resume.promise)
  const replies=[null,new Response(null,{status:404}),new Response('损坏'),new Response('有效')]
  const fetcher=t.mock.method(globalThis,'fetch',async()=>{
    const reply=replies.shift()
    if (!reply) throw Error('断网')
    return reply
  })
  assert.deepEqual([sound.bgmMuted,sound.bgmVolume],[false,.32])
  await sound.setScene('day')
  assert.equal(fetcher.mock.callCount(),0)
  const unlocking=sound.unlock()
  await sound.syncScene()
  assert.equal(fetcher.mock.callCount(),0)
  resume.resolve()
  await unlocking
  await sound.syncScene()
  await sound.syncScene()
  assert.equal(sources.length,0)
  await sound.syncScene()
  assert.equal(fetcher.mock.calls[0].arguments[0],'assets/audio/bgm-day.m4a')
  const music=sources[0].output.output,duck=music.output.gain
  assert.equal(music.gain.value,.32)
  const fire=type=>voice.dispatchEvent(new Event(type))
  voice.paused=false
  for (const end of ['pause','ended','emptied','waiting','error']) {
    fire('play')
    fire('playing')
    assert.deepEqual(duck.to,[.28,.35])
    fire(end)
    assert.deepEqual(duck.to,[1,1.2])
  }
  fire('playing')
  sound.setVoiceVolume(0)
  assert.deepEqual(duck.to,[1,1.2])
  sound.setVoiceVolume(.7)
  assert.deepEqual(duck.to,[.28,.35])
  sound.muteVoice(true)
  assert.deepEqual(duck.to,[1,1.2])
  sound.muteVoice(false)
  assert.deepEqual(duck.to,[.28,.35])
  voice.volume=0
  fire('volumechange')
  assert.deepEqual(duck.to,[1,1.2])
  voice.volume=1
  fire('volumechange')
  assert.deepEqual(duck.to,[.28,.35])
  await sound.muteBgm(true)
  await sound.setBgmVolume(.52)
  assert.equal(music.gain.to[0],0)
  await sound.muteBgm(false)
  assert.equal(music.gain.to[0],.52)
  for (const hidden of [true,false]) {
    voice.ownerDocument.hidden=hidden
    voice.ownerDocument.dispatchEvent(new Event('visibilitychange'))
    assert.equal(music.gain.to[0],hidden?0:.52)
  }
  assert.equal(sources.length,1)
  assert.equal(sources[0].stopTime,undefined)
})

test('音效按席位和倍速调度，撤权后切断旧声道，三种非导演夜幕只播放同一段居中动作声',t=>{
  const {sound,starts,pans,cuts,gains}=audioRig(t)
  sound.muteBgm(true)
  assert.deepEqual([sound.voiceVolume,sound.effectsVolume],[1,.68])
  sound.setVoiceVolume(.55)
  sound.setEffectsVolume(.32)
  sound.unlock()
  const [main,speech]=gains
  assert.deepEqual([main.value,speech.value],[.32,.55])
  sound.muteVoice(true)
  sound.muteEffects(true)
  sound.setEffectsVolume(.72)
  sound.setVoiceVolume(.42)
  assert.deepEqual([main.target[0],speech.target[0]],[0,0])
  assert.deepEqual([sound.voiceVolume,sound.effectsVolume],[.42,.72])
  sound.muteVoice(false)
  assert.deepEqual(speech.target,[.42,0,.018])
  assert.equal(main.target[0],0)
  sound.muteEffects(false)
  assert.deepEqual(main.target,[.72,0,.018])
  sound.setEffectsVolume(-1)
  sound.setVoiceVolume(2)
  assert.deepEqual([main.target[0],speech.target[0]],[0,1])
  sound.setEffectsVolume(.68)
  function play(f,speed=1,age=0) {
    starts.length=pans.length=cuts.length=0
    sound.play(f,speed,age)
    return {times:[...starts],pan:pans.map(p=>p.value)}
  }
  const night=play(project(highlight(0).frame))
  assert.deepEqual(night.pan,[0])
  for (const [index,onset] of [[2,.65],[4,1.05],[5,1.15],[6,1.15],[15,.48],[17,.85],[21,.32]]) {
    const raw=highlight(index).frame,f=project(raw,true)
    for (const rate of [.5,1,2]) {
      const {times,pan}=play(f,rate)
      assert.ok(times.includes(onset/rate),f.fx)
      assert.ok(pan.includes(seatPan(f.config.n,f.shot?.[1] || f.target || f.source || f.ballots.at(-1).leaders[0])))
      assert.ok(play(f,rate,.2).times.includes((onset-.2)/rate))
    }
    if (f.phase==='night') {
      const human={...raw,human:1,seat:{id:1,role:'狼人'}}
      for (const view of [project(raw),project(human,true),project(human,true,true)]) {
        assert.deepEqual(play(view),night)
        assert.equal(cuts.length,1)
      }
    }
  }
  sound.muteEffects(true)
  assert.deepEqual(play(project(highlight(6).frame,true)),{times:[],pan:[]})
})

// 固定发牌后直接驱动正式状态机。真人和模型都只能使用该席当时的合法选项。
function playCase(mode,policy,human=0,config=examples[mode]) {
  const {deal}=new Director(mode)
  const decide=(kind,id,s,options)=>{
    const choice=policy(kind,id,s.day,options)
    const answer=typeof choice==='number'?options.find(c=>c.target===choice):choice || options[0]
    assert.deepEqual(submit({choices:options},answer),{choice:answer},s.day+'轮 '+id+'号 '+kind)
    return answer
  }
  const it=match(config,{deal,human,decide,annotate:()=>({})}),frames=[]
  let input
  for (let step=it.next();!step.done;step=it.next(input)) {
    const f=step.value,turn=f.seat?.turn
    frames.push(f)
    if (turn) input={choice:decide(turn.kind,human,f,turn.choices)}
  }
  return frames
}

test('守卫首夜守4，日间被放逐，次夜4号普通刀死或被单救，绝无续守与假奶穿',()=>{
  for (const heal of [false,true]) {
    const frames=playCase('clash',(kind,id,day,options)=>{
      if (kind==='guard' || kind==='knife' && day<=2) return 4
      if (kind==='vote' && day===1 && id!==8) return 8
      if (kind==='medicine' && day===2 && heal) return options.find(c=>c.action==='救')
    },0,{...examples.clash,self:'全程'})
    const [first,second]=frames.at(-1).finale.nights
    assert.equal(first.guard,4)
    assert.deepEqual(first.deaths,[])
    assert.deepEqual(frames.find(f=>f.phase==='exile').gone,[8])
    assert.equal(second.knife,4)
    assert.equal(second.guard,undefined)
    assert.equal(second.save,heal?4:undefined)
    assert.deepEqual(second.deaths,heal?[]:[{id:4,cause:'刀死'}])
    assert.ok(!frames.some(f=>f.observer.clash || f.day>1 && f.observer.fx==='guard'))
  }
})

test('晨间不查空轮和局，第二天放逐猎人并枪决后重新累计两整轮',()=>{
  const frames=playCase('split',(kind,id,day)=>{
    if (day!==2) return
    if (kind==='vote' && id!==6) return 6
    if (kind==='shot') return 2
  })
  const phase=name=>frames.filter(f=>f.phase===name)
  assert.deepEqual(phase('dawn').map(f=>f.quiet),[0,1,0,1])
  assert.deepEqual(phase('shot').map(f=>[f.day,f.shot,f.quiet]),[[2,[6,2],0]])
  assert.deepEqual(phase('night').filter(f=>!f.observer.fx).map(f=>f.quiet),[0,1,0,1])
  assert.deepEqual(frames.slice(-2).map(f=>[f.phase,f.day,f.quiet]),[['exile',4,2],['end',4,2]])
  assert.equal(frames.at(-1).result,'和局')
  const morning=playCase('split',(kind,id,day)=>day===2?({knife:6,shot:2})[kind]:undefined)
  assert.deepEqual(morning.filter(f=>f.day===2 && ['dawn','shot','exile'].includes(f.phase)).map(f=>f.quiet),[0,0,0])
  assert.equal(morning.at(-1).day,4)
})

test('全员留选、全员登台无选民，跳过暗投、揭票及票箱，仅发布无徽与平安日',()=>{
  const frames=playCase('red',(kind,id,day,options)=>{
    if (kind==='run' || kind==='stay') return options[1]
    if (kind==='vote') return id%5+1
  },2,{...examples.red,sheriff:true})
  for (const f of frames.filter(f=>f.phase==='stay' || f.seat.turn?.kind==='pk'))
    assert.ok(f.seat.brief.includes('无投票权'))
  assert.match(frames.find(f=>f.phase==='badge').line,/全员留选.*无选民.*无警徽/)
  assert.equal(frames.filter(f=>f.phase==='pk').length,10)
  assert.equal(frames.filter(f=>f.phase==='exile' && /全员上台.*无选民.*平安日/.test(f.line)).length,2)
  assert.deepEqual(frames.filter(f=>f.phase==='reveal' || f.phase==='waiting').map(f=>f.kind),Array(4).fill('vote'))
  assert.deepEqual(frames.at(-1).history.filter(h=>h.ballot).map(h=>h.ballot.kind),['vote','vote'])
  assert.ok(frames.every(f=>f.ballots.every(b=>b.votes.length===5)))
})

test('无选民时跳过票箱，有选民全弃则保留选民与零权重弃票',()=>{
  const frames=playCase('red',(kind,id,day,options)=>{
    if (kind==='run' && id<=2 || kind==='stay') return options[1]
    if (kind==='vote' && id<=2) return 3-id
  },0,{...examples.red,sheriff:true})
  const ballots=frames.at(-1).history.flatMap(h=>h.ballot?[h.ballot]:[])
  assert.deepEqual(ballots.map(b=>b.kind),['elect','vote','revote','vote','revote'])
  for (const b of ballots.filter(b=>b.kind!=='vote')) {
    assert.deepEqual(b.excluded,[1,2])
    assert.deepEqual(b.votes,[3,4,5].map(id=>({id,target:0,weight:0})))
    assert.deepEqual(b.leaders,[])
  }
})

test('私屏按轮交付已结清的密谋、刀口、余药、验人和上夜禁守，共屏与盲猜无私讯',()=>{
  function seat(id) {
    const frames=playCase('clash',(kind,who,day,options)=>{
      if (kind==='plot') return {action:'发言',text:'私密建议'+who}
      if (kind==='knife') return [0,4,2,1][day]
      if (kind==='guard') return day===1?4:undefined
      if (kind==='check' && day<=2) return day===1?5:3
      if (kind==='medicine' && day===2) return options.find(c=>c.action==='救')
      if (kind==='vote' && day===1 && who!==7) return 7
    },id,{...examples.clash,self:'禁止'})
    for (const f of frames) {
      assert.ok(Array.isArray(project(f,false,true).seat.brief))
      for (const god of [false,true]) {
        const pub=project(f,god)
        for (const key of ['seat','brief','dialogue','detail','quote']) assert.ok(!(key in pub))
        assert.doesNotMatch(JSON.stringify(pub),/私密建议|本夜刀口|当前裁决序|上夜守护/)
      }
    }
    return (kind,day=1,index=0)=>frames.filter(f=>f.day===day && f.seat.turn?.kind===kind)[index].seat
  }
  const wolf=seat(3)
  assert.deepEqual(wolf('plot').brief,['狼同伴：7号（在场）','当前裁决序：3号、7号'])
  assert.match(wolf('plot',1,1).brief.join(''),/第1轮.*私密建议7/)
  assert.doesNotMatch(wolf('plot',1,1).brief.join(''),/第2轮|刀落/)
  assert.match(wolf('knife').brief.join(''),/第1轮.*第2轮/)
  assert.match(wolf('speak').brief.join(''),/刀落4号.*3号刀4号.*7号刀4号/)
  assert.deepEqual(wolf('plot',2).brief,['狼同伴：7号（出局）','当前裁决序：3号'])
  const witch=seat(4)
  assert.deepEqual(witch('medicine').brief,['本夜刀口：4号','解药一瓶 · 毒药一瓶'])
  assert.ok(!witch('medicine').turn.choices.some(c=>c.action==='救'))
  assert.equal(witch('medicine',2).brief[0],'本夜刀口：2号')
  assert.deepEqual(witch('medicine',3).brief,['解药已用 · 毒药一瓶'])
  const empty=playCase('clash',()=>{},4)
  assert.ok(empty.find(f=>f.seat.turn?.kind==='medicine').seat.brief.includes('本夜空刀'))
  assert.ok(!empty[0].seat.brief.join('').includes('刀'))
  const seer=seat(1)
  assert.deepEqual(seer('check',2).brief,['第1夜 5号 好人'])
  assert.deepEqual(seer('speak',2).brief,['第1夜 5号 好人','第2夜 3号 狼人'])
  const guard=seat(8)
  assert.deepEqual(guard('guard',2).brief,['上夜守护：4号（本夜禁守）'])
  assert.deepEqual(guard('guard',3).brief,['上夜未守'])
  assert.ok(guard('guard',3).turn.choices.some(c=>c.target===4))
  assert.match(seat(5)('vote').brief.join(''),/在场.*未持徽.*有投票权/)
  const hunter=playCase('split',(kind,id,day)=>kind==='knife' && day===1?6:undefined,6)
  assert.match(hunter.find(f=>f.seat.turn?.kind==='shot').seat.brief.join(''),/已出局.*无投票权.*本批可开枪/)
})

test('狼队分席按存活队序展示，暗投推演不缩减，夜幕禁止推演和分席字段',()=>{
  for (const mode of ['classic','split','full']) {
    for (const f of new Director(mode).frames) {
      if (f.phase==='night') {
        const blind=project({...f,thinking:{seats:[3],label:'私密'},dialogue:[{id:3,text:'私密'}]})
        assert.ok(!('thinking' in blind || 'dialogue' in blind))
        if (f.observer.fx!=='plot') continue
        const view=project(f,true)
        assert.deepEqual(view.dialogue.map(l=>l.id),view.pack)
        assert.ok(view.dialogue.every(l=>f.alive.includes(l.id) && l.text))
        assert.equal(view.dialogue[0].text,view.quote)
        assert.equal(view.dialogue.slice(1).map(l=>l.id+'号 · '+l.text).join('　'),view.detail)
      }
      if (f.phase==='waiting') {
        const thinking={seats:f.voters,label:'深度推演中'}
        assert.deepEqual(f.thinking,thinking)
        assert.deepEqual(project({...f,thinking:{...thinking,seats:[1],locked:[2]}}).thinking,thinking)
      }
    }
  }
  const thinking={seats:[1,3],label:'深度推演中'}
  assert.deepEqual(project({...highlight(18).frame,thinking}).thinking,thinking)
})

test('灵决冥十三条 WAV 逐一匹配真实公告，私密夜行、重复暗幕、无徽和玩家录音不播报',()=>{
  const files=JSON.parse(readFileSync('web/assets/audio/judge-manifest.json','utf8'))
  const expected=new Map()
  const check=(f,key,entry=false)=>{
    const path='assets/audio/judge-'+key+'.wav'
    assert.equal(judgeClip(f,entry),path)
    assert.equal(judgeClip({...f,audio:'原声.wav'},entry),undefined)
    expected.set(path.split('/').pop(),key)
  }
  for (const [i,key] of [[0,'night'],[9,'dawn-loss'],[13,'badge'],[14,'transfer'],[15,'tear'],[17,'reveal'],
    [20,'exile'],[21,'shot'],[24,'win-good'],[25,'win-wolf'],[26,'draw']]) check(project(highlight(i).frame),key,i===0)
  const {frames}=new Director('classic')
  check(project(frames.find(f=>f.phase==='dawn' && !f.gone.length)),'dawn-peace')
  check(project(frames.find(f=>f.phase==='exile' && !f.gone.length)),'peace-day')
  assert.deepEqual([...expected.keys()].sort(),files.map(f=>f.file).sort())
  for (const {file,voice,duration} of files) {
    assert.equal(voice,'灵决冥')
    assert.ok(duration>0)
    assert.equal(readFileSync('web/assets/audio/'+file).toString('ascii',8,12),'WAVE')
  }
  assert.equal(judgeClip({fx:'badge',badge:0}),undefined)
  assert.equal(judgeClip(project(highlight(22).frame,false,true),true),undefined)
  for (const f of frames.filter(f=>f.phase==='night')) {
    const entry=!f.observer.fx
    for (const god of [false,true]) {
      const view=project(f,god)
      assert.equal(judgeClip(view,entry),entry?'assets/audio/judge-night.wav':undefined)
      assert.equal(judgeClip(view,false),undefined)
    }
  }
})

test('公开脉络按公告标退场，不采信伪造发言，终局粒子无金雨火星',()=>{
  const f=project(highlight(18).frame)
  const {exits,text}=publicTrail([...f.history,{speaker:2,title:'放逐',gone:[1],line:'1号被毒死'}])
  assert.deepEqual([...exits],[[6,'1夜亡']])
  assert.match(text,/2天 3号\/5号平票/)
  assert.equal(publicTrail(highlight(20).frame.history).exits.get(3),'2天放逐')
  assert.equal(publicTrail(highlight(21).frame.history).exits.get(8),'1天枪决')
  for (const i of [24,25,26]) for (const age of [1.6,3.2,7.3]) {
    const {data}=filmAt(project(highlight(i).frame,true),age)
    assert.ok(data.length/12<=40)
    for (let j=0;j<data.length;j+=12) {
      assert.ok([0,3].includes(data[j+6]))
      if (data[j+6]===3) assert.ok(i!==25 && data[j+10]>=data[j+8])
    }
  }
})

test('立场只摘录当轮口述，排除引述、否认、假设和暗投，不读取导演及裁判数据',()=>{
  const f={phase:'speak',config:preset(12),speaker:8,observer:{role:'狼人',quote:'我跳女巫，归票9号。'},
    identities:{8:'狼人'},history:[{line:'我跳猎人。'}],links:[{from:8,to:2}],ballots:[{target:4}]}
  assert.deepEqual(extractStance('我跳预言家，昨夜3号查杀。我保2号，踩七号，今天归票3号。',f),
    ['跳预言家','查杀 3号','归票 3号'])
  assert.deepEqual(extractStance('我昨晚验了5号，结果是金水。',f),['金水 5号'])
  assert.deepEqual(extractStance('我是女巫。我保十一号，踩12号。',f),['跳女巫','保 11号','踩 12号'])
  assert.deepEqual(extractStance('5号金水。我保2号，保2号。归票4号。归票6号。',f),['金水 5号','保 2号','归票 6号'])
  assert.deepEqual(extractStance('他喊“我跳女巫，查杀5号”。我不保2号。你踩3号？如果我跳预言家，归票6号。',f),[])
  for (const text of ['我想再听一轮。','他说，3号查杀。','保13号。踩0号。','不是我跳预言家。']) assert.deepEqual(extractStance(text,f),[])
  for (const line of ['我不保2号。','我没有怀疑2号。','他认为，保2号。','听说2号金水。','假设他说得对，踩2号。','他喊“我保2号”。','我只是转述，2号查杀。']) {
    assert.deepEqual(extractStance(line,f),[],line)
    assert.deepEqual(mentions([{speaker:8,line,links:[{from:8,to:2,tone:'gold'}]}]),[],line)
  }
  for (const phase of ['waiting','night','turn','reveal','end'])
    assert.deepEqual(extractStance('我是预言家，查杀3号。',{...f,phase}),[])
})

test('长篇原文逐字回拼，导演折卷、思绪标签及密谋在三种非透视投影中均无残留',()=>{
  const long=highlight(scenes.findIndex(([name])=>name.includes('长篇深度推理'))).frame
  assert.ok(long.line.length>=250 && long.observer.quote.length>=200)
  assert.deepEqual(extractStance(long.line,long),['保 9号','踩 7号','归票 1号'])
  for (const line of [long.line,long.observer.quote,'🌙十二号说：“保 5号！”\n第二段 GPT 和 Claude。\t'.repeat(14),
    '逐席核票'.repeat(100),'A'.repeat(350)+'。这些话也不能少。']) {
    const list=pages(line)
    assert.equal(list.join(''),line)
    assert.ok(list.every(part=>part && Array.from(part).length<=28))
  }
  assert.deepEqual(thoughtTags({quote:'怕倒钩，先看票型。'}),['防倒钩','盘票型'])
  const plot=new Director('full').frames.find(f=>f.observer.dialogue)
  for (const f of [long,plot]) {
    const directed=project(f,true)
    assert.equal(directed.quote,f.observer.quote)
    if (f===long) assert.deepEqual(thoughtTags(directed),long.observer.tags)
    else assert.deepEqual(directed.dialogue,f.observer.dialogue)
    const h={...f,human:2,seat:{id:2,role:'平民',records:[]}}
    for (const v of [project(f),project(h,true),project(h,true,true),project(f,true,true)]) {
      assert.equal(v.reflectionRole,null)
      for (const key of ['quote','tags','thoughts','dialogue','detail','identities']) assert.ok(!(key in v))
      for (const secret of [f.observer.quote,...f.observer.tags || [],...f.observer.dialogue?.map(l=>l.text) || []])
        assert.ok(!JSON.stringify(v).includes(secret))
      assert.equal(v.line,f===long?long.line:'天黑了。')
    }
  }
})

test('经典三段原声独立于长篇台词，七、九、十二人局双轨推理与每狼两轮密谋篇幅',()=>{
  const clips=new Director().frames.filter(f=>f.audio)
  assert.deepEqual(clips.map(f=>[f.speaker,f.phase,f.audio,f.cues.map(c=>c[0])]),[
    [4,'speak','tests/fixtures/demo-lingkai.wav',[0,2.1,5.1,7.1,10.2]],
    [5,'speak','tests/fixtures/demo-lingxiaorou.wav',[0,3.3,6.4]],
    [3,'pk','tests/fixtures/demo-wolf-sly.wav',[0,2,4.2,6.5,8.2,10.9]]])
  for (const f of clips) assert.equal((f.still || '')+f.cues.map(c=>c[1]).join(''),f.line)
  for (const mode of ['classic','extra','full']) {
    const {frames}=new Director(mode)
    const speeches=frames.filter(f=>f.speaker && !f.audio && (mode==='classic' || f.line.length>=130))
    assert.ok(speeches.length>=4)
    for (const {line,observer} of speeches) assert.ok(line.length>=130 && observer.quote.length>=100)
    for (const {observer} of frames) for (const {text} of observer.dialogue || [])
      assert.ok(text.length>=50 && text.length<=90,text)
  }
  for (const n of [5,7,9,12]) {
    for (const f of new Director('custom',{...preset(n),sheriff:true,focus:true}).frames)
      if (f.speaker) assert.ok(f.line.length>=60 && f.line.length<=130,f.line)
  }
})

test('整批结清才按严格人数优势裁决，活猎人或持毒活女巫保留反杀机会',()=>{
  const roles={1:'狼人',2:'狼人',3:'狼人',4:'守卫',5:'猎人',6:'女巫',7:'平民',8:'预言家'}
  const check=(alive,poison=false,quiet=0,goal='屠城')=>verdict(roles,alive,goal,quiet,{poison})
  assert.equal(check([1,2,4]),'狼人胜')
  assert.equal(check([1,2,4],true,2),'狼人胜')
  assert.equal(check([1,2,5]),null)
  assert.equal(check([1,2,5],false,0,'屠边'),'狼人胜')
  assert.equal(check([1,2,3,6,7],true,0,'屠边'),null)
  assert.equal(check([1,2,3,6,7],false,0,'屠边'),'狼人胜')
  assert.equal(check([1,2,3,4,7,8]),null)
  assert.equal(check([1,2,4,7]),null)
  assert.equal(check([1,2,5],false,2),'和局')
})

test('语音控制标签只留给朗读引擎，投影与展示界面彻底剥离十四种英文标签且不破坏中文方括号',()=>{
  const allTags=['[Breathing]','[Cough]','[Sigh]','[Laughter]','[Uhm]','[Surprise-ah]','[Surprise-oh]',
    '[Dissatisfaction-hnn]','[Confirmation-en]','[Question-ei]','[Question-ah]','[Question-en]','[Question-oh]','[Question-huh]']
  assert.equal(stripVoiceTags(allTags.join(' ')+' [第1轮] 正常中文，[uhm] 不漏字。'),'[第1轮] 正常中文，不漏字。')
  assert.equal(submit({choices:[{action:'过'},{action:'发言'}]},{action:'发言',text:'[Uhm] [Sigh]'}).error,'发言不能为空')
  const base=highlight(18).frame
  const raw={...base,line:'[Confirmation-en] 8号先别慌，[Sigh] 我们看票型。',
    history:[...base.history,{day:1,title:'第 1 天 · 发言',speaker:4,line:'[Uhm] 我怀疑7号。'}],
    observer:{...base.observer,quote:'[Question-ei] 我得藏好身份。',detail:'4号 · [Uhm] 刀8　5号 · [Confirmation-en] 同意',
      thoughts:[{id:4,day:1,kind:'speak',quote:'[Breathing] 别露出破绽。'}]}}
  const view=project(raw,true)
  assert.equal(view.line,'8号先别慌，我们看票型。')
  assert.equal(view.history.at(-1).line,'我怀疑7号。')
  assert.equal(view.quote,'我得藏好身份。')
  assert.equal(view.detail,'4号 · 刀8　5号 · 同意')
  assert.equal(view.thoughts[0].quote,'别露出破绽。')
  assert.ok(raw.line.includes('[Confirmation-en]'))
  const plot={...highlight(0).frame,observer:{...highlight(0).frame.observer,fx:'plot',
    dialogue:[{id:3,text:'[Uhm] 今晚刀8号。'},{id:7,text:'[Confirmation-en] 同意刀8。'}]}}
  assert.deepEqual(project(plot,true).dialogue,[{id:3,text:'今晚刀8号。'},{id:7,text:'同意刀8。'}])
  const own=project({...base,human:2,seat:{id:2,role:'平民',rights:'在场',
    brief:['[Uhm] 同伴密谋'],records:['第 1 轮 · 发言 · [Sigh] 我是好人']}},true,true)
  assert.deepEqual(own.seat.brief,['同伴密谋'])
  assert.deepEqual(own.seat.records,['第 1 轮 · 发言 · 我是好人'])
  const end=project({...highlight(24).frame,postgame:[{id:1,model:'智谱 GLM-5.4',role:'平民',
    speech:'[Sigh] 这局我判断错了。',lessons:['[Uhm] 投票前先看证据']}]},true)
  assert.equal(end.postgame[0].speech,'这局我判断错了。')
  assert.deepEqual(end.postgame[0].lessons,['投票前先看证据'])
  assert.ok(!('reflection' in end.postgame[0]))
  for (const reflection of [undefined,null,'',' [Sigh] ']) {
    const clean=project({...end,postgame:[{...end.postgame[0],reflection}]})
    assert.ok(!('reflection' in clean.postgame[0]))
  }
})

test('复盘馆按需展示反思，记忆库倒序展开三局及其他席位，所有动态文字安全转义',()=>{
  const old={id:1,role:'狼人',model:'甲"<图>',speech:'公开<甲>',lessons:['心得<甲>']}
  const other={...old,id:2,model:'乙<图>',speech:'公开<乙>',reflection:'[Sigh] 反思<乙>',lessons:['心得<乙>']}
  const frame=project({phase:'end',postgame:[old,other]})
  assert.equal(frame.postgame[1].reflection,'反思<乙>')
  assert.equal(reviewSection({...frame,phase:'night'}),'')
  const review=reviewSection(frame)
  assert.equal(review.match(/深度反思/g).length,1)
  assert.match(review,/反思&lt;乙&gt;/)
  assert.doesNotMatch(review,/<图>|<甲>|<乙>|\[Sigh\]|undefined/)
  const legacy={games:2,lessons:['旧心得<甲>'],lastSummary:{date:'2026-01-01',role:'狼人',result:'狼人胜'}}
  assert.match(memoryPanel({甲:legacy}),/上局 · 狼人 · 狼人胜 · 2026-01-01[\s\S]*旧心得&lt;甲&gt;/)
  const rounds=[1,2,3].map(i=>({game:'g'+i,date:'2026-12-0'+i,board:'5席 · 1狼1神3民',result:'狼人胜',days:2,
    self:{...old,reflection:'反思<甲>',comment:'评语<甲>',score:95,grade:'S',title:'MVP'},
    recap:['夜报<甲>'],tableSummary:[{...frame.postgame[1],score:72,won:false,title:'SVP'}]}))
  const html=memoryPanel({[old.model]:{...legacy,games:3,rounds}})
  assert.equal(html.match(/<details class="memory-round" name="rounds-0"/g).length,3)
  assert.match(html,/上局 · 狼人 · 狼人胜.*95 分 · S · MVP[\s\S]*2026-12-03[\s\S]*2026-12-02[\s\S]*2026-12-01/)
  for (const label of ['5席 · 1狼1神3民','本席评分','全场赛后发言','72 分 · SVP','逐轮战报',
    '反思&lt;甲&gt;','反思&lt;乙&gt;','公开&lt;乙&gt;','夜报&lt;甲&gt;','评语&lt;甲&gt;','心得&lt;乙&gt;','甲&quot;&lt;图&gt;']) {
    assert.ok(html.includes(label),label)
  }
  assert.doesNotMatch(html,/<图>|<甲>|<乙>|undefined/)
})

test('通俗查验、怀疑、保护与归票只记录本人的肯定表态',()=>{
  for (const [label,lines] of [
    ['查杀 4号',['我昨晚查了4号，他是狼人','4号是狼人','我查验了四号，结果是狼人']],
    ['金水 2号',['我查了2号，他是好人','2号是好人','我昨晚验了2号，她是好人']],
    ['踩 7号',['我觉得7号是在假冒预言家','怀疑7号','7号像狼','先看7号像帮狼说话','7号像是在暗中帮狼人说话']],
    ['保 2号',['我相信2号','保2号','2号大概率是好人']],
    ['归票 4号',['建议先出4号','今天投4号','优先投4号','大家投4号']]
  ]) for (const text of lines) assert.deepEqual(extractStance(text+'。'),[label],text)
  for (const text of ['我不怀疑7号。','我没有查4号，他是狼人。','我不觉得，7号像狼。','7号不是狼人。',
    '我只是转述，2号是好人。','他说“建议先出4号”。','1号刚才建议，今天投4号。','假如我是狼，大家投4号。',
    '如果7号像狼，我相信2号。','7号像狼？','我相信12号。','我认为他怀疑7号。']) {
    assert.deepEqual(extractStance(text,{phase:'speak',config:preset(9)}),[],text)
  }
  assert.deepEqual(extractStance('他说7号像狼。我查了2号，他是好人。今天投4号。'),['金水 2号','归票 4号'])
  assert.deepEqual(extractStance('大家投4号。',{phase:'waiting'}),[])
})

test('座号胶囊只匹配独立的 1 至 12 号，先转义整段原文',()=>{
  const text='0号 01号 1号、9号 10号11号12号 13号 112号 <img src="x" onerror=alert(1)> & \'</em>'
  const html=formatSpeechHtml(text)
  assert.deepEqual([...html.matchAll(/<em class="seat-ref">(\d+号)<\/em>/g)].map(m=>m[1]),['1号','9号','10号','11号','12号'])
  assert.doesNotMatch(html,/<img|<script|<\/em>$/)
  assert.match(html,/&lt;img src=&quot;x&quot; onerror=alert\(1\)&gt; &amp; &#39;&lt;\/em&gt;/)
  assert.equal(formatSpeechHtml('没有座号。'),'没有座号。')
})

test('观演偏好按字段持久化，丢弃未知键和非法枚举，存储不可用时回退',t=>{
  const descriptor=Object.getOwnPropertyDescriptor(globalThis,'localStorage')
  const data=new Map()
  const storage={getItem:key=>data.get(key) ?? null,setItem:(key,value)=>data.set(key,value)}
  Object.defineProperty(globalThis,'localStorage',{value:storage,configurable:true})
  t.after(()=>{
    if (descriptor) Object.defineProperty(globalThis,'localStorage',descriptor)
    else delete globalThis.localStorage
  })
  const defaults={voiceMuted:false,bgmMuted:false,effectsMuted:false,voiceVolume:1,bgmVolume:.32,effectsVolume:.68,showReflections:true,
    showThoughts:true,brightBoard:false,speechMode:'card',speechScale:'normal',pinTransport:true,skipWait:true,skipPass:false}
  const key='arena.prefs.v1'
  assert.deepEqual(loadPrefs(),defaults)
  const old={effectsMuted:true,effectsVolume:.22,voiceMuted:true,voiceVolume:.64}
  data.set(key,JSON.stringify(old))
  assert.deepEqual(loadPrefs(),{...defaults,...old})
  savePrefs({bgmMuted:true,bgmVolume:.4})
  assert.deepEqual(loadPrefs(),{...defaults,...old,bgmMuted:true,bgmVolume:.4})
  const patch={voiceMuted:true,bgmMuted:false,effectsMuted:true,voiceVolume:.42,bgmVolume:.26,effectsVolume:.15,showReflections:false,
    showThoughts:false,brightBoard:true,speechMode:'roll',speechScale:'large',pinTransport:false,skipWait:false,skipPass:true}
  savePrefs({...patch,admin:true,observer:{},game:'不应写入'})
  assert.deepEqual(JSON.parse(data.get(key)),patch)
  savePrefs({voiceVolume:-3,bgmVolume:2,effectsVolume:2,speechScale:'board',speechMode:'错误值',skipPass:'否'})
  assert.deepEqual(loadPrefs(),{...patch,voiceVolume:0,bgmVolume:1,effectsVolume:1,speechScale:'board'})
  data.set(key,'{"speechMode":"错误值","speechScale":null,"skipWait":123,"voiceVolume":"0.5"}')
  assert.deepEqual(loadPrefs(),defaults)
  data.set(key,'{')
  assert.deepEqual(loadPrefs(),defaults)
  Object.defineProperty(globalThis,'localStorage',{get(){throw Error('拒绝访问')}})
  assert.deepEqual(loadPrefs(),defaults)
  assert.doesNotThrow(()=>savePrefs({speechMode:'roll'}))
})

test('身份倒影和心声偏好不授予透视权限，私屏只允许切换本席',()=>{
  const director=highlight(1).frame
  for (const [frame,god,stream] of [[director,false],[director,true,true],[{...director,human:6},true],
    [{...director,human:6,seat:{id:6}},true],[{...director,observer:undefined},true]]) {
    const reason=locks(frame,god,stream)
    assert.ok(reason.reflection && reason.thoughts)
    if (frame.seat) assert.equal(reason.view,'')
    else if (god) assert.ok(reason.view)
  }
  assert.deepEqual(locks(director,true),{view:'',reflection:'',thoughts:''})
})

test('老师解锁栏不展示地址，缩放白板保留晶体、倍速和固定开关',()=>{
  const form=teacherForm('https://gateway.invalid')
  assert.match(form,/id="teacher-code"/)
  assert.doesNotMatch(form,/gateway|https?:\/\//)
  const css=readFileSync(new URL('../salt-lake.css',import.meta.url),'utf8')
  const desktop=css.replace(/@media \(max-width:640px\)\s*\{(?:[^{}]|\{[^{}]*\})*\}/g,'')
  assert.doesNotMatch(desktop,/(?:\.marks|#dock [^{}]*(?:\.segments|data-do=pin))[^{}]*\{[^{}]*display:\s*none/)
  const colors=['毒药','奶穿','揭票'].map(event=>css.match(new RegExp(
    '\\.marks \\[data-event='+event+'\\]\\s*\\{--crystal:(#[a-f0-9]+)'))?.[1])
  assert.ok(colors.every(Boolean))
  assert.equal(new Set(colors).size,3)
})

test('授权导演可从公开轨或盲猜直开三项开关，独立观众和真人局不获透视',()=>{
  const full=highlight(1).frame
  for (const frame of [full,{...full,observer:undefined}]) {
    for (const god of [false,true]) {
      assert.deepEqual(locks(frame,god,false,true),{view:'',reflection:'',thoughts:''})
      for (const restricted of [locks(frame,god,true,true),locks({...frame,human:1},god,false,true)]) {
        assert.ok(restricted.view && restricted.reflection && restricted.thoughts)
      }
      const seat=locks({...frame,seat:{id:1}},god,false,true)
      assert.ok(seat.reflection && seat.thoughts)
    }
  }
  const publicOnly=locks({...full,observer:undefined},false,false,false)
  assert.ok(publicOnly.view && publicOnly.reflection && publicOnly.thoughts)
  const source={index:1,frame:{seq:12,day:2,phase:'speak',speaker:3}}
  const frames=[{seq:1,day:1,phase:'night'},{seq:2,day:1,phase:'dawn'},
    {...source.frame,seq:7},{...source.frame,seq:12,speaker:2},{...source.frame,seq:13}]
  assert.equal(correspondingIndex(source,{frames}),4)
})

test('回放过滤兼容原签名，保留首幕、遗言、关键事件与终局，重算最近合法幕次',()=>{
  const phases=['ready','ready','waiting','speak','campaign','focus','pk','last','speak','speak','speak','end']
  const d={frames:phases.map(phase=>({day:1,phase,line:'过'}))}
  d.frames[8].line='过。我还有提醒。'
  d.frames[9].gone=[2]
  d.frames[10].shot=[1,3]
  const list=options=>replayTimeline(d,true,false,options).map(s=>s.index)
  assert.deepEqual(replayTimeline(d,true),replayTimeline(d,true,false,{skipWait:false,skipPass:false}))
  assert.deepEqual(list(),phases.map((_,i)=>i))
  assert.deepEqual(list({skipWait:true}),[0,3,4,5,6,7,8,9,10,11])
  assert.deepEqual(list({skipPass:true}),[0,1,2,7,8,9,10,11])
  const both=replayTimeline(d,true,false,{skipWait:true,skipPass:true})
  assert.deepEqual(both.map(s=>s.index),[0,7,8,9,10,11])
  assert.equal(both[nearestStep(both,2)].index,0)
  assert.equal(both[nearestStep(both,6)].index,7)
  assert.equal(both[nearestStep(both,9)].index,9)
  const seat={frames:[{phase:'turn',seat:{turn:{}}}]}
  assert.deepEqual(replayTimeline(seat,false,true,{skipWait:true}),[{index:0}])
})

test('时间轴只给导演标记密谋和技能，盲猜和真人整夜只有入夜',()=>{
  const d=new Director('full')
  const skills=['密谋','落刀','守护','查验','解药','毒药','奶穿']
  const list=replayTimeline(d,true)
  const marks=list.map(s=>s.mark)
  for (const mark of [...skills.slice(0,-1),'入夜','黎明','揭票','放逐','开枪','终局']) assert.ok(marks.includes(mark),mark)
  assert.ok(replayTimeline(new Director('clash'),true).some(s=>s.mark==='奶穿'))
  for (const steps of [replayTimeline(d,false),replayTimeline({frames:d.frames.map(f=>({...f,human:1}))},true)]) {
    assert.ok(steps.every(s=>!skills.includes(s.mark)))
    assert.ok(steps.filter(s=>d.frames[s.index].phase==='night').every(s=>s.mark==='入夜'))
  }
})

test('竞选、初票和复票的昼夜渐变光丝、开放箭尖、弃票环与领先标记贯穿揭票，暗投不采样票箱',()=>{
  const xs=layout(7)
  function paint(f,age,night=0) {
    const paths=[],tips=[],rings=[],dots=[]
    let shape,dash=[]
    const c={canvas:{width:1920,height:1080},resetTransform(){},clearRect(){},setTransform(){},
      save(){},restore(){},setLineDash(value){dash=value},
      createLinearGradient(...axis){return {axis,stops:[],addColorStop(...stop){this.stops.push(stop)}}},
      beginPath(){shape=[]},moveTo(...p){shape.push(p)},lineTo(...p){shape.push(p)},
      quadraticCurveTo(...p){shape.push(p)},ellipse(...p){shape.push(p)},
      stroke(){
        const {lineWidth:width,strokeStyle:ink,globalAlpha:alpha}=this
        if (shape.length===1) return rings.push({x:shape[0][0],radius:shape[0][2],width,alpha})
        assert.equal(this.lineCap,'round')
        assert.equal(this.lineJoin,'round')
        if (shape.length===2) paths.push({curve:shape.flat(),width,ink,dash})
        else tips.push({shape,width,ink,dash})
      },
      closePath(){assert.fail('箭尖必须开放')},fill(){assert.fail('揭票不填充实心图形')},
      set shadowColor(value){assert.fail('揭票不设置阴影')},set shadowBlur(value){assert.fail('揭票不设置模糊')}}
    const v={...viewport(1920,1080),age,night,zoom:1,pan:0,shake:[0,0],departures:[],layers:[],heights:xs.map(()=>168)}
    const data=paintLake(c,f,v,xs,{legal:[]})
    // 避开落票瞬间的水面特效，逐条核对弧上的星尘实例。
    for (let i=0;i<data.length;i+=12) {
      assert.equal(data[i+6],3)
      assert.ok(Math.abs(data[i+11]-.48)<1e-6)
      dots.push(data.slice(i,i+4))
    }
    return {paths,tips,rings,dots}
  }
  for (const kind of ['elect','vote','revote']) {
    const alive=ids(7)
    const b=tally(kind,alive,{1:{target:4},2:{target:4},3:{target:4},5:{target:6},7:{}},2)
    if (kind==='revote') b.changes=[{id:3,target:4}]
    const f={phase:'reveal',fx:'reveal',kind,alive,ballots:[{totals:{4:99}},b]}
    const first=paint(f,.04)
    for (const [film,night] of [[first,false],[paint(f,4,1),true],[paint(f,60),false]]) {
      assert.equal(film.paths.length,4)
      assert.equal(film.tips.length,4)
      assert.equal(film.dots.length,4)
      assert.deepEqual(film.rings,[{x:xs[6],radius:54,width:1,alpha:.36}])
      assert.equal(new Set(film.paths.slice(0,3).map(path=>path.curve[4])).size,3)
      for (const [i,{curve:[x,y,cx,cy,tx,ty],width,ink,dash}] of film.paths.entries()) {
        const {id,target,weight}=b.votes[i],crown=weight===1.5,changed=kind==='revote' && id===3
        const rgb=changed?(night?'244,128,104':'206,78,56'):crown?(night?'246,212,134':'208,152,62'):
          (night?'218,240,250':'38,86,108')
        assert.equal(width,crown?1.9:changed?1.5:1.2)
        assert.deepEqual(dash,changed?[5,4]:[])
        assert.deepEqual(ink.axis,[x,y,tx,ty])
        assert.deepEqual(ink.stops,[[0,'rgba('+rgb+',0.10)'],[1,'rgba('+rgb+',0.78)']])
        assert.ok(Math.abs(xs[id-1]-x)<25 && Math.abs(xs[target-1]-tx)<60)
        assert.ok(ty<552-168-62 && cy<Math.min(y,ty))
        const tip=film.tips[i]
        assert.equal(tip.width,width)
        assert.equal(tip.ink,ink.stops[1][1])
        assert.deepEqual(tip.dash,[])
        assert.equal(tip.shape.length,3)
        assert.deepEqual(tip.shape[1],[tx,ty])
        const angle=Math.atan2(ty-cy,tx-cx),length=crown?10.5:8.5
        for (const side of [-1,1]) {
          const [ax,ay]=tip.shape[1+side],wing=angle+side*Math.PI/15
          assert.ok(Math.hypot(tx-ax-length*Math.cos(wing),ty-ay-length*Math.sin(wing))<1e-6)
        }
        const [px,py,w,h]=film.dots[i],t=(px-x)/(tx-x)
        assert.ok(w>=12 && w<=15 && w===h && t>=0 && t<=1)
        assert.ok(Math.abs(py-(y*(1-t)**2+2*cy*t*(1-t)+ty*t*t))<.001)
      }
    }
    assert.notDeepEqual(first.dots,paint(f,9).dots)
    assert.equal(seatVote(f,4).tally,'<span class="vote-tally lead">'+(kind==='elect'?3:3.5)+' 票</span>')
    assert.equal(seatVote(f,6).tally,'<span class="vote-tally">1 票</span>')
    assert.equal(seatVote(f,7).tally,'')
    assert.match(seatVote(f,7).state,/弃票/)
    for (const hidden of [{phase:'waiting',fx:'waiting'},{phase:'waiting',fx:'reveal'},{phase:'reveal',fx:'waiting'}]) {
      const blind={...hidden,get ballots(){assert.fail('暗投访问票箱')}}
      assert.deepEqual(paint(blind,5),{paths:[],tips:[],rings:[],dots:[]})
      for (const id of alive) assert.deepEqual(seatVote(blind,id),{tally:'',state:''})
    }
  }
})

test('生产界面仅提供触屏操作，没有快捷键提示、键盘事件分发或按键样式',()=>{
  for (const path of ['index.html','salt-lake.css',...readdirSync('web/js').filter(s=>s.endsWith('.js')).map(s=>'js/'+s)]) {
    const source=readFileSync('web/'+path,'utf8')
    assert.doesNotMatch(source,/\bkbd\b|\bshortcuts\b|快捷键|（(?:空格|[A-Z←→])）|keydown|keyup|keypress|\.shiftKey/i,path)
  }
})

test('系列赛按局次还原新旧评分、实际救毒与开枪，互邀双方只算一场，奇数局归入后半程',()=>{
  const config=preset(9)
  const roles={1:'女巫',2:'狼人',3:'猎人',4:'预言家',5:'狼人',6:'狼人',7:'平民',8:'平民',9:'平民'}
  const meta={audioCount:4,createdAt:'2026-12-01T00:00:00Z',endedAt:'2026-12-01T00:01:30Z'}
  const match=(matchNo,result,day,nights,history)=>({matchNo,gameId:String(matchNo),meta,
    endFrame:{phase:'end',config,result,roles,day,history,finale:{nights},alive:[],postgame:[{id:1}]}})
  const first=match(1,'狼人胜',4,[
    {day:1,knife:1,save:1,deaths:[],check:{target:2,result:'查杀'}},
    {day:2,poison:4,deaths:[{id:4,cause:'毒死'}]}
  ],[{day:1,title:'第 1 天 · 焦点对质',speaker:2},{day:1,title:'第 1 天 · 焦点对质',speaker:5},
    {day:2,title:'第 2 天 · 平票对决',speaker:5},{day:3,shot:[3,8]}])
  const second=match(2,'好人胜',3,[
    {day:1,knife:9,guard:9,save:9,deaths:[{id:9,cause:'奶穿死'}],check:{target:7,result:'金水'}},
    {day:2,poison:2,deaths:[{id:2,cause:'毒死'}]}
  ],[{day:2,shot:[3,5]}])
  const third=match(3,'和局',2,[{day:2,knife:6,save:6,deaths:[]}],[])
  first.endFrame.finale.ratings=rateMatch(first.endFrame)
  const {mvp,seats}=first.endFrame.finale.ratings
  seats[mvp].comment='归档短评'
  second.endFrame.finale.ratings={...first.endFrame.finale.ratings,version:1}
  const input=[third,first,second],copy=structuredClone(input)
  const {overview:o,leaderboard,matches,records}=summarizeSeries({},input)
  assert.deepEqual(input,copy)
  assert.deepEqual(matches.map(m=>m.gameId),['1','2','3'])
  assert.equal(matches[0].mvpComment,'归档短评')
  assert.equal(matches[1].mvp.id,rateMatch(second.endFrame).mvp)
  assert.equal(matches[2].svp,null)
  assert.deepEqual([o.games,o.goodWins,o.wolfWins,o.draws,o.avgDays,o.totalAudio,o.totalPostgame,o.totalDurationMin],
    [3,1,1,1,3,12,3,4.5])
  assert.deepEqual(o.skills,{witchSaves:1,saveUses:3,firstNightSaves:1,witchPoisonWolf:1,witchPoisonGood:1,
    hunterShotWolf:1,hunterShotGood:1,seerKills:1,seerGood:1,focusPairs:1})
  assert.deepEqual(o.evolution.first,{games:1,goodWins:0,wolfWins:1,draws:0,avgDays:4,poisonHits:0,poisonUses:1,poisonRate:0})
  assert.deepEqual(o.evolution.second,{games:2,goodWins:1,wolfWins:0,draws:1,avgDays:2.5,poisonHits:1,poisonUses:1,poisonRate:1})
  assert.equal(leaderboard.find(s=>s.model===config.seats[0].model).wolfRate,null)
  assert.equal(records[0].holders[0].model,leaderboard[0].model)
  const draw=summarizeSeries({},[{...third,meta:{}}])
  assert.equal(draw.overview.evolution.first.avgDays,null)
  assert.equal(draw.overview.poisonRate,null)
  assert.equal('totalDurationMin' in draw.overview,false)
  assert.equal(draw.records.some(r=>r.kind==='svp'),false)
})

test('系列赛清空活跃记忆后按局次与模型找回最近的公开心得，换座与缺席不串人',()=>{
  const config=preset(5),[a,b,c]=config.seats.map(s=>s.model)
  const create=(matchNo,postgame)=>({matchNo,gameId:'g'+matchNo,meta:{},endFrame:{phase:'end',day:2,config,
    roles:{1:'狼人',2:'预言家',3:'平民',4:'平民',5:'平民'},result:'狼人胜',postgame}})
  const first=create(1,[{id:1,model:a,lessons:['首局甲']},{id:2,model:b,lessons:['首局乙']}])
  const last=create(2,[{id:2,model:a,lessons:['末局第一条','[Uhm] 末局最后一条']}])
  const lessons=memory=>Object.fromEntries(summarizeSeries({},[last,first],{memory}).leaderboard.map(r=>[r.model,r.lesson]))
  const archived=lessons({})
  assert.deepEqual([archived[a],archived[b],archived[c]],['末局最后一条','首局乙',''])
  assert.equal(lessons({[a]:{lessons:[]}})[a],archived[a])
  assert.equal(lessons({[a]:{lessons:['更早','最新']}})[a],'最新')
})

test('系列赛同分先比 MVP、胜率、最高分，最后按模型名，跨座聚合分阵营胜率和并列纪录',()=>{
  // C、A、B、F 的综合分相同。F 的最高分超过 C，但胜率低于 C。
  const models=['Z','C','B','A','D','F','E']
  const scores=[[98,62],[82,78],[81,79],[79,81],[62,98],[69,90],[86,81]]
  const create=i=>{
    const entries=models.map((model,j)=>{
      const id=i?7-j:j+1
      const wolf=(i?[0,5]:[4,6]).includes(j)
      return [id,{id,model,role:wolf?'狼人':'平民',won:!wolf,score:scores[j][i],grade:'A',
        tags:[i?'投中狼人':'连续投狼','公开发言'],comment:'本局事实'}]
    })
    return {gameId:String(i),matchNo:i+1,meta:{},endFrame:{config:preset(7),result:'好人胜',day:2,roles:{},history:[],
      finale:{nights:[],ratings:{version:RATING_VERSION,mvp:i?3:1,svp:i?2:7,seats:Object.fromEntries(entries)}}}}
  }
  const {leaderboard,records}=summarizeSeries({},[create(0),create(1)],{
    efforts:{E:'max'},memory:{E:{lessons:['早期','最近一次']}}})
  assert.deepEqual(leaderboard.map(r=>r.model),['D','Z','E','C','A','B','F'])
  assert.deepEqual(leaderboard.map(r=>r.powerScore),[88.1,88.1,82.9,79.2,79.2,79.2,79.2])
  const row=leaderboard[2]
  assert.deepEqual([row.rank,row.effort,row.games,row.wins,row.winRate,row.avgScore,row.rawAvgScore,row.grade,row.mvp,row.svp],
    [3,'max',2,1,.5,82.9,83.5,'A+',0,1])
  assert.deepEqual([row.goodGames,row.goodWins,row.goodRate,row.wolfGames,row.wolfWins,row.wolfRate],[1,1,1,1,0,0])
  assert.deepEqual([row.scores,row.maxScore,row.minScore,row.lesson],[[86,81],86,81,'最近一次'])
  assert.deepEqual(row.topTags,['公开发言','连续投狼','投中狼人'])
  assert.deepEqual(records.map(r=>[r.kind,r.value]),[['champion',88.1],['mvp',1],['peak',98],['svp',1]])
  assert.deepEqual(records[1].holders,[{model:'D'},{model:'Z'}])
  assert.deepEqual(records[2].holders,[{model:'Z',matchNo:1,role:'平民'},{model:'D',matchNo:2,role:'平民'}])
})

test('九次好人签的原始均分虽高，双阵营表现更好的模型加权后领先，赛程翻倍不增加荣誉分',()=>{
  const config=preset(9)
  const games=Array.from({length:10},(_,i)=>{
    const wolves=[4,i===0?1:5,i<4?2:6]
    const seats={}
    for (const {id,model} of config.seats) {
      const wolf=wolves.includes(id)
      const score=wolf?({1:60,2:80,4:90}[id] ?? 72):({1:89,2:90,3:99}[id] ?? 85)
      seats[id]={id,model,score,role:wolf?'狼人':'平民',won:!wolf}
    }
    return {matchNo:i+1,gameId:String(i),meta:{},endFrame:{config,day:2,result:'好人胜',roles:{},
      finale:{ratings:{version:RATING_VERSION,mvp:3,svp:4,seats}}}}
  })
  const board=records=>summarizeSeries({},records).leaderboard
  const rows=board(games)
  const [lucky,both,mvp,svp]=config.seats.map(s=>rows.find(r=>r.model===s.model))
  assert.deepEqual([lucky.goodGames,lucky.rawAvgScore,both.rawAvgScore],[9,86.1,86])
  assert.ok(lucky.rawAvgScore>both.rawAvgScore && both.rank<lucky.rank)
  assert.deepEqual([both.goodAvg,both.wolfAvg,both.honorBonus],[90,80,0])
  assert.deepEqual([mvp.wolfAvg,mvp.honorBonus,svp.goodAvg,svp.honorBonus],[null,8,null,3])
  const doubled=board([...games,...games.map(g=>({...g,matchNo:g.matchNo+10,gameId:'repeat-'+g.gameId}))])
  for (const row of rows) {
    assert.equal(row.avgScore,row.powerScore)
    assert.equal(doubled.find(r=>r.model===row.model).honorBonus,row.honorBonus)
  }
})

test('混合板子按局平均理论狼比，零场阵营用全场该阵营均分，并在加荣誉后才舍入',()=>{
  const games=[5,9,9].map((n,i)=>{
    const config=preset(n),seats={}
    for (const {id,model} of config.seats) {
      const wolf=id>n-config.wolves
      seats[id]={id,model,role:wolf?'狼人':'平民',score:wolf?67:90,won:!wolf}
    }
    return {matchNo:i+1,gameId:String(i),meta:{},endFrame:{config,day:2,result:'好人胜',roles:{},
      finale:{ratings:{version:RATING_VERSION,mvp:i?2:1,svp:n,seats}}}}
  })
  const {leaderboard}=summarizeSeries({},games)
  const row=leaderboard.find(r=>r.model===preset(5).seats[0].model)
  // 90 − 23 × (1/5 + 1/3 + 1/3) / 3 = 83.355…，加 8/3 得 86.022…，提前舍入则会误得 86.1。
  assert.deepEqual([row.balancedScore,row.rawAvgScore,row.honorBonus,row.powerScore,row.grade],[83.4,90,8/3,86,'A+'])
})
