// 从仓库根目录运行 node --test web/tests/rules.mjs，无额外依赖。
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {preset,validate,choices,submit,knifeResult,dawn,around,tally,verdict,mutual,project,ACTIONS} from '../js/protocol.js'
import {Director} from '../js/mock-director.js'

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
    for(const name of ['observer','seat','wolf','quote','detail','locked']) assert.ok(!(name in pub))
    if (f.phase==='night') assert.equal(pub.line,'天黑了。')
    if (f.phase==='waiting') assert.ok(!pub.ballots.some(b=>b.kind===f.kind))
    assert.doesNotMatch(JSON.stringify(pub.history),/刀落|私记|密谋|他全说中了/)
    if (f.phase!=='end') assert.equal(pub.roles,undefined)
  }
  assert.equal(frames.at(-1).result,'好人胜')
  assert.equal(new Director('draw').frames.at(-1).result,'和局')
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
