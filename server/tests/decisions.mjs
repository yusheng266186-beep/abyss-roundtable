import test from 'node:test'
import assert from 'node:assert/strict'
import { decisionMatch } from '../../tests/fixtures/decision-match.js'
import { GameEngine } from '../game-engine.js'
import { DirectorPace } from '../director-pace.js'
import { auditMatch } from '../match-audit.js'
import { compilePrompts, compileSessionPrompts } from '../prompts.js'
import { buildSeatContext } from '../memory-barrier.js'
import { publicFrame } from '../../cloud/scf-gateway/contract.js'
import { ACTIONS, project } from '../../web/js/protocol.js'
import { nightCard, voteBars, decisionItem } from '../../web/js/charts.js'
import { profile, logPanel } from '../../web/js/panels.js'

const { director, public: audience, engine, seer, guard, witch, hunter, a, b, w, x, y, z } = await decisionMatch()
const end = director.at(-1)
const first = (kind, day = 1) => director.find(f => f.day === day && f.observer.decisionKind === kind)
const privateText = /私措|隐秘取舍|"thoughts"|"decisionNotes"|"decisionKind"|"quote"|"reasons"|"detail"|"monologue"/
function isolated(data) {
  assert.doesNotMatch(JSON.stringify(data), privateText)
  assert.ok(!data.identities && !data.tags && !data.action && !data.nights)
}

test('非发言轮在持久与单次提示中引导简明依据，原答卷字段和关警长规则不变', () => {
  for (const sheriff of [true,false]) {
    const game = new GameEngine({ config: { n: 12, sheriff }, memory: false })
    const ctx = buildSeatContext(game.s, 1, { id: '投票', kind: 'vote' })
    for (const compile of [compilePrompts,compileSessionPrompts]) {
      const { systemPrompt, jsonSchema } = compile(ctx)
      assert.match(systemPrompt, /25～80字.*抉择依据.*狼同伴也看不到.*英文语音标签/)
      assert.deepEqual(jsonSchema.required, ['choice','monologue','tags','voice_emotion'])
      if (sheriff) assert.match(systemPrompt, /警长报名.*退水.*竞选投票.*交徽或撕徽/)
      else assert.doesNotMatch(systemPrompt, /警长|警徽|退水|交徽|撕徽/)
    }
  }
})

test('十二席四天逐幕核对全部行动、公开发言与跳过，无兜底，无重复或遗漏', () => {
  const expected = engine.s.decisions.filter(d => !['plot','invite'].includes(d.kind))
  assert.equal(end.phase, 'end')
  assert.equal(end.day, 4)
  assert.ok(expected.every(d => !d.gateFallback))
  const { thoughts } = end.observer
  const key = ({ day, kind, id }) => [day, kind, id].join('/')
  assert.deepEqual(thoughts.map(key).sort(), expected.map(key).sort())
  assert.equal(new Set(thoughts.map(t => t.quote)).size, thoughts.length)
  for (const t of thoughts) {
    const round = t.kind === 'knife' ? (t.round === 2 ? '重投' : '初票') : ''
    assert.ok(t.quote.startsWith('私措' + t.day + '-' + t.kind + round + '-' + t.id + '。'))
    assert.deepEqual(t.tags, ['核对','隐秘取舍'])
  }
  const actions = kind => thoughts.filter(t => t.kind === kind).map(t => t.action)
  assert.deepEqual(actions('check'), ['验 '+w+' 号 · 狼人','验 '+b+' 号 · 好人','不验','不验'])
  assert.deepEqual(actions('guard'), ['守 '+witch+' 号','空守','空守','空守'])
  assert.deepEqual(actions('medicine'), ['救 '+a+' 号','不用药','毒 '+x+' 号'])
  assert.deepEqual(actions('shot'), ['开枪带走 '+w+' 号'])
  assert.deepEqual(actions('transfer'), ['交徽给 '+a+' 号','撕徽'])
  for (const kind of ['campaign','speak','focus','pk','last']) assert.ok(actions(kind).includes(ACTIONS[kind][0]))
  assert.equal(thoughts.find(t => t.kind === 'speak' && t.id === z).action,'过')
  assert.deepEqual(new Set(actions('run')),new Set(['参选','不参选']))
  assert.deepEqual(new Set(actions('stay')),new Set(['留选','退水']))
  assert.ok(actions('knife').includes('弃刀') && actions('vote').includes('弃票'))
  let count = 0
  for (const frame of director) {
    const o = frame.observer
    assert.doesNotMatch(JSON.stringify(o), /\[(Sigh|Uhm)\]/)
    assert.deepEqual(o.thoughts, thoughts.slice(0,o.thoughts.length))
    const added = o.thoughts.slice(count)
    count = o.thoughts.length
    if (o.decisionKind) {
      assert.deepEqual(added.map(t => t.quote),o.decisionNotes.map(t => t.quote))
      for (const [i,note] of o.decisionNotes.entries()) {
        assert.equal(note.role,engine.s.roles[note.id])
        assert.equal(note.kind,o.decisionKind)
        assert.equal(note.action,added[i].action)
        assert.equal(note.target || 0,added[i].target || 0)
        assert.deepEqual(note.tags,added[i].tags)
      }
    } else if (o.action) {
      assert.equal(added.length,1)
      assert.equal(o.quote,added[0].quote)
      assert.deepEqual(o.tags,added[0].tags)
      assert.equal(o.action,added[0].action)
      const { id, kind, target } = added[0]
      if (frame.phase === 'night') assert.deepEqual(o.nights.at(-1).reasons[kind],
        { id, action:o.action, quote:o.quote, tags:o.tags, ...(target && {target}) })
    } else assert.equal(added.length,0)
  }
})

test('整组揭示按票箱权重与资格对齐，初刀分歧和重投到最终落刀才一并出现', () => {
  for (const f of director.filter(f => f.phase === 'reveal')) {
    const { decisionKind, decisionNotes } = f.observer
    assert.equal(decisionKind,f.kind)
    assert.deepEqual(decisionNotes.map(({id,target,weight}) => ({id,target,weight})),f.ballots.at(-1).votes)
  }
  assert.equal(first('vote',2).observer.decisionNotes.find(t => t.id === a).weight,1.5)
  assert.equal(first('run').observer.decisionNotes.length,12)
  assert.equal(first('stay').observer.decisionNotes.length,3)
  for (const kind of ['run','stay','elect','vote','revote','knife']) {
    const f = first(kind)
    assert.deepEqual(project(f,true).decisionNotes,f.observer.decisionNotes)
    for (const earlier of director.slice(0,director.indexOf(f))) {
      assert.ok(!earlier.observer.thoughts.some(t => t.kind === kind))
    }
  }
  const extra = director.find(f => f.observer.title?.includes('密谋加时')).observer
  assert.equal(extra.nights[0].knifeFirstVotes.length,4)
  assert.ok(!extra.decisionNotes && !extra.nights[0].reasons)
  const knife = first('knife').observer, night = knife.nights[0]
  assert.equal(knife.quote,'刀票已定。')
  assert.match(knife.detail,/加时重投.*裁决顺序/)
  assert.deepEqual(night.reasons.knife,knife.decisionNotes)
  assert.deepEqual(knife.decisionNotes.map(({id,target,round}) => ({id,target,round})),
    [...night.knifeFirstVotes.map(v => ({...v,round:1})),...night.knifeVotes.map(v => ({...v,round:2}))])
  assert.ok(!night.reasons.guard && !night.reasons.check && !night.reasons.medicine)
})

test('最后一席尚未定案时，已锁票的模型依据不写入流水、他席上下文或等待帧', async () => {
  const release=Promise.withResolvers(), last=Promise.withResolvers()
  const game=new GameEngine({config:{n:5},memory:false,voice:false,persistentSession:false,
    pace:new DirectorPace({mode:'auto',measure:()=>0}),
    invoke:async id=>{
      if (id===5) {
        last.resolve()
        await release.promise
      }
      return {data:{choice:{action:'弃票'},monologue:'私措'+id}}
    }})
  game.routed=false // 四路并发，第五席开始时至少已有一席交卷。
  const ballot=game.vote('vote')
  await last.promise
  assert.ok(game.s.decisions.length>0 && game.s.decisions.length<5)
  assert.deepEqual(game.thoughts,[])
  assert.doesNotMatch(JSON.stringify(buildSeatContext(game.s,5,{id:'未锁票',kind:'vote'})),/私措/)
  const waiting=game.hub.channels.director.latest
  assert.equal(waiting.phase,'waiting')
  assert.equal(game.hub.channels.public.latest.phase,'waiting')
  assert.doesNotMatch(JSON.stringify(waiting),/私措|decisionNotes|quote/)
  release.resolve()
  await ballot
  assert.deepEqual(game.hub.channels.director.latest.observer.decisionNotes.map(n=>n.quote),
    ['私措1','私措2','私措3','私措4','私措5'])
  assert.deepEqual(waiting.observer.thoughts,[])
  isolated(game.hub.channels.public.latest)
})

test('每幕检查实际公开轨、盲猜、共屏、私屏、云端、等待幕和终局，双轨剥离后相符', async () => {
  for (const f of audience) {
    isolated(f)
    assert.ok(!f.observer)
  }
  for (const f of director) {
    const seat = engine.seatView(seer,f)
    for (const view of [project(f),project({...f,human:seer},true),project(f,true,true),
      project({...f,seat,human:seer},true,true),publicFrame(f)]) isolated(view)
    if (f.phase === 'waiting') {
      const pending = project(f,true)
      assert.ok(!f.observer.nights.some(n => n.reasons))
      assert.ok(!pending.decisionNotes && !pending.quote && !pending.tags && !pending.detail && !pending.action)
      assert.ok(!pending.thoughts.some(t => t.day === f.day && t.kind === f.kind))
      assert.ok(!pending.nights.some(n => n.reasons))
      assert.deepEqual(pending.thoughts,f.observer.thoughts)
    }
    if (f.phase === 'end') assert.ok(f.finale.nights.every(n => !n.reasons))
  }
  isolated(engine.s.decisions)
  isolated(engine.finaleNights)
  const meta = { game:end.game,status:'ended',config:end.config,result:end.result,
    frames:{director:director.length,public:audience.length} }
  const audit = await auditMatch({
    loadReplay: (_,track) => ({meta,frames:track === 'director'?director:audience}),
    loadDecisions: () => engine.s.decisions
  },end.game)
  assert.equal(audit.checks.tracksConsistent,true)
})

test('混入顶层、历史、票箱或终局夜报的心声都不穿透公开白名单，清洗不改原帧', () => {
  const dropped = { quote:'私措',tags:['隐秘取舍'],thoughts:end.observer.thoughts,decisionNotes:first('run').observer.decisionNotes }
  const raw = { ...end,...dropped,history:[{line:'原话',...dropped,ballot:dropped}],ballots:[dropped],
    finale:{...end.finale,nights:end.observer.nights.map(({reasons,day}) => ({day,reasons}))} }
  for (const f of [project(raw),publicFrame(raw),project({...raw,human:2},true),
    project({...raw,seat:{id:2,...dropped}},true,true)]) isolated(f)
  assert.ok(raw.finale.nights[0].reasons)
  assert.deepEqual(project(raw).finale.ratings,end.finale.ratings)
  const bad = { id:w,action:'[Sigh] 刀 '+a+' 号',quote:'[Uhm] 私措',tags:['[Sigh] 核对'],round:1 }
  const o = { ...first('knife').observer,decisionNotes:[bad,{},null,{id:13,quote:'越界'},{id:w,quote:'[Uhm]'}],
    nights:[{day:1,reasons:{knife:[bad]}}] }
  const clean = project({...first('knife'),observer:o},true)
  assert.deepEqual(clean.decisionNotes,[{id:w,action:'刀 '+a+' 号',quote:'私措',tags:['核对'],round:1}])
  assert.deepEqual(clean.nights[0].reasons.knife,clean.decisionNotes)
  assert.match(bad.quote,/Uhm/)
  const waiting = project({...first('vote'),phase:'waiting',observer:{...first('vote').observer,...dropped}},true)
  assert.ok(!waiting.decisionNotes && !waiting.quote && !waiting.thoughts.some(t => t.kind==='vote' && t.day===1))
})

test('放弃开枪只记导演轨迹，不新增公开枪决，空白依据不补写，真人接管不继承模型原文', async () => {
  const game = new GameEngine({config:{n:12},seed:'盐湖决策',voice:false,memory:false,persistentSession:false,
    pace:new DirectorPace({mode:'auto',measure:()=>0}),
    invoke:async () => ({data:{choice:{action:'放弃本枪'},monologue:'[Sigh] 私措 放弃'}}) })
  game.s.day=2
  game.s.start=12
  await game.batch([{id:hunter,cause:'刀死'}],true)
  assert.equal(game.thoughts[0].action,'放弃开枪')
  assert.equal(game.frame('ready','已定','已定').observer.thoughts[0].quote,'私措 放弃')
  assert.equal(game.hub.channels.public.latest.phase,'dawn')
  game.addThought(seer,'check',{choice:{action:'不验'},monologue:' [Sigh] '})
  assert.equal(game.thoughts.length,1)
  game.record(seer,'check',{action:'验',target:w},'私措 接管前')
  assert.equal(game.s.private_monologue[seer][0].text,'私措 接管前')
  game.hub.atBoundary=()=>true
  assert.ok(game.hub.takeover(seer))
  const privateFrame=game.hub.channels.seat.latest
  isolated(privateFrame)
  assert.match(privateFrame.seat.records.join(''),/狼人/)
  // 同一项客观查验，不论模型是否附带心声，私屏应逐字一致。
  const silent=new GameEngine({config:{n:12},seed:'盐湖决策',memory:false})
  silent.s.day=2
  silent.record(seer,'check',{action:'验',target:w},'')
  assert.deepEqual(privateFrame.seat.records,silent.seatView(seer,{}).records)
})

test('夜报、票型、档案只读全知视图，跨天同类票不串席，兼容旧版与转义长文', () => {
  const view=project(end,true),n=view.nights[0],night=nightCard(view,n,true)
  assert.match(night,/夜间决策依据 · 仅导演.*初票 · 刀.*加时重投 · 刀.*空?守 .*验 .*救 .*狼队密谋/s)
  const {reasons,...older}=n
  assert.match(nightCard(view,older),/私措1-check/)
  for (const {ballot,day} of view.history.filter(h=>h.ballot)) {
    const text=voteBars(ballot,view)
    assert.match(text,/投票依据 · 仅导演/)
    assert.equal((text.match(/class="decision-item"/g)||[]).length,ballot.votes.length)
    for (const v of ballot.votes) assert.ok(text.includes('私措'+day+'-'+ballot.kind+'-'+v.id+'。'))
    if (day===2) assert.doesNotMatch(text,/私措1-vote|私措2-revote/)
  }
  const archive=profile(view,guard)
  assert.match(archive,/心声轨迹.*全部.*发言.*投票与竞选.*技能与夜行.*mind-action.*隐秘取舍/s)
  assert.match(profile(view,hunter),/开枪带走.*交徽给/s)
  const malicious=decisionItem(view,{id:guard,action:'<img>',quote:'<script>',tags:['<svg>']})
  assert.match(malicious,/&lt;script&gt;/)
  assert.doesNotMatch(malicious,/<script>|<img>|<svg>/)
  for (const f of [project(end),project({...end,human:guard},true),project(end,true,true)]) {
    const mixed={...f,thoughts:view.thoughts,nights:view.nights}
    assert.doesNotMatch(profile(mixed,guard)+nightCard(mixed,n)+voteBars(view.history.find(h=>h.ballot).ballot,mixed)+
      logPanel(mixed,1)+logPanel(mixed,3),/私措|仅导演|mind-action|thought-filters|投票依据|夜间决策依据/)
  }
  const legacy={...view,thoughts:[1,2,3,4].map(day=>({day,kind:'speak',id:guard,quote:'旧心声'})),nights:[older]}
  assert.match(profile(legacy,guard),/旧心声/)
  assert.doesNotMatch(profile(legacy,guard)+logPanel(legacy,1)+logPanel(legacy,3),/thought-filters|mind-action|夜间决策依据|投票依据/)
  assert.doesNotMatch(profile({...legacy,thoughts:[]},guard),/心声轨迹/)
})
