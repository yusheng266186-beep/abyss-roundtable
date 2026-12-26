// 从仓库根目录运行 node --test web/tests/rules.mjs，无额外依赖。
import {test} from 'node:test'
import {constellationGraph,voteBars,factionRings,seatRadar,finaleRoster,finaleNights,finaleTurns,finaleTimeline,finaleAwards} from '../js/charts.js'
import {logPanel,profile,report,journal} from '../js/panels.js'
import assert from 'node:assert/strict'
import {simulations,story,annotate} from '../js/sim-scenarios.js'
import {timeline,audit} from '../js/debug-studio.js'
import {readFileSync,readdirSync} from 'node:fs'
import {pages,poseFor,cameraGoal,layout,viewport,spriteBounds} from '../js/stage.js'
import {minimum,beat,cadence,feedback} from '../js/cues.js'
import {reflections,animateSpirit,cinematicLayers} from '../js/salt-lake-gl.js'
import {paintLake} from '../js/lake-fx.js'
import {soundStage,seatPan,flipTime} from '../js/sfx.js'
import {GODS,SELF,ids,connect,preset,validate,choices,submit,knifeResult,dawn,around,tally,verdict,mutual,project,ACTIONS,match} from '../js/protocol.js'
import {locks} from '../js/controls.js'
import {Director,scenes,examples,highlight,startCustom} from '../js/mock-director.js'

test('全部预设与自定义边界',()=>{
  for (let n=5;n<=12;n++) {
    assert.deepEqual(validate(preset(n)),{errors:[],goal:n>=8?'屠边':'屠城'})
  }
  assert.deepEqual(preset().gods,['预言家','女巫'])
  for(const c of [{wolves:3},{n:4},{gods:['猎人','猎人']},{villagers:4},{self:'非法'}]) {
    assert.ok(validate({...preset(),...c}).errors.length)
  }
})

test('狼队分歧只轮转裁决者，全弃空刀',()=>{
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

test('黎明同报、禁枪和胜负优先级',()=>{
  assert.deepEqual(dawn([3,2,1],{poison:2,knife:3}),[{id:2,cause:'毒死'},{id:3,cause:'刀死'}])
  assert.deepEqual(dawn([1],{poison:1,knife:1,guard:1}),[{id:1,cause:'毒死'}])
  assert.deepEqual(dawn([1],{save:1,knife:1,guard:1}),[{id:1,cause:'奶穿死'}])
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

test('五至十二席按序取用模型与声线，法官单独标注',()=>{
  const seats=['OpenAI GPT·灵阅川','Google Gemini·灵妙音','Anthropic Claude·灵渊霆','DeepSeek·灵妩月',
    '字节豆包·灵惊鸿','通义千问·灵惜蕊','月之暗面 Kimi·灵旭扬','智谱 GLM·灵语烟','稀宇 MiniMax·灵断尘',
    '阶跃星辰 Step·灵语萱','小米 MiMo·灵思齐','Claude Sonnet·灵慈萱']
  for(let n=5;n<=12;n++) {
    const config=preset(n)
    assert.equal(config.judgeVoice,'灵决冥')
    assert.deepEqual(config.seats.map(s=>s.model+'·'+s.voice),seats.slice(0,n))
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
  assert.equal(frames.at(-1).quiet,2)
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

test('同批奶穿或中毒的猎人均无枪，复盘包含实际死因，遗言按序保留',()=>{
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
    assert.deepEqual(frames[index].gone,[1])
    assert.equal(frames[index+1].phase,'last')
    assert.match(frames.at(-1).recap[0],action==='救'?/奶穿死/:/毒死/)
    assert.equal(frames.at(-1).day,3)
    assert.equal(frames.at(-1).quiet,2)
  }
})

for (const [i,[mode,title]] of simulations.entries()) test((i+5)+' 人 · '+title+'，逐次验证输入与整局结算',()=>{
  const d=new Director(mode),n=i+5,config=examples[mode]
  assert.equal(config.n,n)
  const {goal,errors}=validate(config)
  assert.deepEqual(errors,[])
  assert.deepEqual(Object.values(d.deal.roles).sort(),[...config.gods,
    ...Array(config.wolves).fill('狼人'),...Array(config.villagers).fill('平民')].sort())
  const frames=[...match(config,{deal:d.deal,annotate:(...args)=>annotate(mode,...args),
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
  assert.equal(verdict(end.roles,end.alive,goal,end.quiet),end.result)
  assert.equal(end.result,['狼人胜','好人胜','好人胜','狼人胜','狼人胜','好人胜','和局','好人胜'][i])
  assert.deepEqual(frames.map(f=>f.seq),ids(frames.length))
  const event=key=>frames.filter(f=>project(f,true).fx===key)
  for (const day of ids(end.day)) {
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
      assert.equal(end.result,verdict(end.roles,end.alive,validate(c).goal,end.quiet))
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

test('双轨静音彼此独立，隔离审计能检出单项泄漏',()=>{
  const voice={muted:false},sound=soundStage(voice)
  for (const mute of [true,false]) {
    sound.muteEffects(mute)
    assert.equal(voice.muted,false)
    sound.muteVoice(true)
    assert.equal(sound.effectsMuted,mute)
    assert.ok(voice.muted)
    sound.muteVoice(false)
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
  globalThis.EventSource=class {constructor(url){source=this;this.url=url}}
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

test('九姿态按行动者和公开轮次分配，竞选、点名、警徽及双人对峙朝向正确',()=>{
  const seen=new Set()
  for (const [mode] of simulations) {
    for (const frame of new Director(mode).frames) {
      const view=project(frame,true)
      const actors=ids(view.config.n).filter(id=>poseFor(view,id).active)
      for (const id of actors) seen.add(poseFor(view,id).asset)
      if (view.phase==='night') {
        const pose={plot:'wolf',knife:'wolf',inspect:'seer',save:'witch',clash:'witch',poison:'witch',guard:'guard'}[view.fx]
        if (!pose) {assert.deepEqual(actors,[]);continue}
        assert.deepEqual(new Set(actors),new Set(view.pack || [view.source]))
        for (const id of actors) {
          assert.equal(poseFor(view,id).asset,'pose-'+pose)
          if (view.target && view.target!==id) assert.equal(poseFor(view,id).mirror,Number(id>view.target))
        }
      } else {
        for (const id of ids(view.config.n)) assert.deepEqual(poseFor(view,id),poseFor(project(frame),id))
        if (view.phase==='pk' || view.phase==='focus') {
          const tied=view.pair || view.ballots.at(-1).leaders
          assert.deepEqual(new Set(actors),new Set(tied))
          for (const id of tied) assert.equal(poseFor(view,id).asset,'pose-duel')
          if (tied.length===2) assert.deepEqual(actors.map(id=>poseFor(view,id).mirror),[0,1])
        }
        if (view.phase==='shot') {
          const [id,target]=view.shot
          assert.ok(!view.alive.includes(id))
          assert.deepEqual(poseFor(view,id),{asset:'pose-hunter',active:true,mirror:Number(id>target)})
        }
        if (view.phase==='last') {
          assert.ok(!view.alive.includes(view.speaker))
          assert.equal(poseFor(view,view.speaker).asset,'pose-last')
        }
        if (view.phase==='waiting' || view.phase==='reveal') assert.deepEqual(actors,[])
      }
    }
  }
  assert.deepEqual(seen,new Set(['speak-noir','speak-scarlet','duel','last','wolf','witch','seer','guard','hunter'].map(k=>'pose-'+k)))
  const f={...project(highlight(10).frame),phase:'campaign',speaker:2,links:[{from:2,to:1,cue:1}]}
  assert.deepEqual(poseFor(f,2),{asset:'pose-speak-noir',active:true,mirror:0})
  assert.equal(poseFor(f,2,1).mirror,1)
  assert.equal(poseFor({...f,badge:2},2).asset,'pose-speak-scarlet')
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
        assert.match(pose.asset,f.alive.includes(id)?/^coat-[1-8]$/:/^empty$/)
        assert.equal(pose.mirror,0)
      }
      assert.deepEqual(cameraGoal(f,layout(f.config.n),1920),{zoom:1,pan:0})
    }
  }
})

test('双靴锚点与原图比在镜像、不同倍率下不变，物理像素双轴封顶，声像随席位从左到右',()=>{
  const manifest=JSON.parse(readFileSync(new URL('../assets/art/manifest.json',import.meta.url)))
  assert.equal(manifest.length,26)
  for (const asset of manifest) for (const mirror of [0,1]) for (const height of [87,168,211.6]) {
    const {x,w,h}=spriteBounds(asset,317,height,mirror)
    assert.ok(Math.abs(x+w*(mirror?1-asset.anchorX:asset.anchorX)-317)<1e-9)
    assert.ok(Math.abs(w/h-asset.width/asset.height)<1e-9)
  }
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
  assert.equal(poseFor(first,first.speaker).asset,'pose-last')
  assert.match(poseFor(first,second.speaker).asset,/^coat-/)
  assert.equal(poseFor(second,first.speaker).asset,'empty')
  assert.equal(poseFor(second,second.speaker).asset,'pose-last')
  assert.equal(poseFor(shot,shot.shot[0]).asset,'pose-hunter')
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
  assert.match(constellationGraph(extra),/flow elect/)
  assert.match(constellationGraph(extra),/flow vote heavy/)
  assert.match(constellationGraph(extra),/flow shot/)
  assert.match(voteBars(extra.ballots[0],extra),/class="weighted"/)
  const waiting=project(highlight(16).frame)
  assert.doesNotMatch(constellationGraph(waiting),/flow vote/)
  assert.equal((logPanel(waiting).match(/<table>/g) || []).length,1)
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
      assert.ok(body.includes(end.config.seats[i].model.split(' ').at(-1)))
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
    assert.ok(locks(plot,false).reflection.includes('上帝透视（G）'))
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

const art=Object.fromEntries(JSON.parse(readFileSync(new URL('../assets/art/manifest.json',import.meta.url)))
  .map(entry=>[entry.file.split('.')[0],entry]))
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
    beginPath(){},ellipse(){},moveTo(){},lineTo(){},stroke(){}}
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
  const end=project(new Director('full').frames.at(-1))
  const win={...end,result:'狼人胜'}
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

test('音效按席位和倍速调度，撤权后切断旧声道，三种非导演夜幕只播放同一段居中环境声',t=>{
  const starts=[],pans=[],cuts=[]
  function param() {
    return {setTargetAtTime(){},setValueAtTime(){},linearRampToValueAtTime(){},exponentialRampToValueAtTime(){}}
  }
  function node() {
    return {gain:param(),frequency:param(),pan:param(),playbackRate:param(),Q:param(),connect:n=>n,
      start:at=>starts.push(at),stop(){},disconnect:()=>cuts.push(true)}
  }
  globalThis.window=globalThis
  globalThis.AudioContext=class {
    currentTime=0
    sampleRate=80
    createBuffer(){return {getChannelData:()=>new Float32Array(240)}}
    createGain=node
    createBiquadFilter=node
    createMediaElementSource=node
    createDynamicsCompressor=node
    createAnalyser=node
    createOscillator=node
    createBufferSource=node
    createStereoPanner() {
      const p=node()
      pans.push(p.pan)
      return p
    }
  }
  t.after(()=>{delete globalThis.AudioContext;delete globalThis.window})
  const sound=soundStage({muted:false})
  sound.unlock()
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
