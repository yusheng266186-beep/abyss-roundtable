import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash, createHmac, randomUUID } from 'node:crypto'
import { Readable } from 'node:stream'
import { execFileSync } from 'node:child_process'
import { copyFile, mkdir, mkdtemp, readFile, readdir, rm, stat, symlink, writeFile } from 'node:fs/promises'
import { setTimeout as wait } from 'node:timers/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createContext, Script } from 'node:vm'
import { createCosClient, createMemoryCos } from '../../cloud/cos-v5.js'
import { base32Decode, generateTotpSecret, currentTotp, totpCode, totpUri, matchingTotpCounter,
  TOTP_STEP_MS, TOTP_VALIDITY_MS, TOTP_REPLAY_TTL_MS } from '../../cloud/totp.js'
import { settings } from '../../scripts/cloud-env.mjs'
import { createCloudGateway } from '../../cloud/scf-gateway/index.js'
import { createReplayStore } from '../recorder.js'
import { createSeriesStore } from '../series-store.js'
import { defaultModel } from '../tts-client.js'
import { parseOptions, planRevoice, runRevoiceBatch } from '../../scripts/revoice-all-cloud.mjs'
import { publicFrame, publicMeta, staticAssetKey } from '../../cloud/scf-gateway/contract.js'
import { createCloudBridge, syncCatalogToCloud, syncStaticAssetsToCloud, transcodeAudioToM4a } from '../cloud-bridge.js'
import { GameEngine } from '../game-engine.js'
import { DirectorPace } from '../director-pace.js'
import { createApp } from '../index.js'
import { GPT_MODELS, preset, project } from '../../web/js/protocol.js'
import { createCloudTransport, detectCloud } from '../../web/js/cloud-transport.js'
import { assetUrl, registerAssets } from '../../web/js/assets.js'
import { judgeClip } from '../../web/js/cues.js'
import { mappedAudio, ReplayDirector } from '../../web/js/replay-director.js'
import { replayAudio, correspondingIndex } from '../../web/js/replay-transport.js'
import { hall, livePanel, cloudSession, setupPanel, replayCards, seriesPanel, watermark, healthLamps } from '../../web/js/panels.js'
import { deploy, gatewayZip, tc3 } from '../../scripts/deploy-cloud.mjs'
import { packWhiteboard } from '../../scripts/pack-whiteboard.mjs'
import { packSingleHtml } from '../../scripts/pack-single-html.mjs'

const origin = 'http://127.0.0.1:4831'
const gatewayUrl = 'https://gateway.invalid'
const standardSecret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'

test('夜行只在全组定案后追加至导演快照，黎明批量结清，双轨和网关隔离密谋',async()=>{
  const director=[],pub=[]
  const game=new GameEngine({config:preset(12),seed:'逐夜快照',voice:false,memory:false,
    pace:new DirectorPace({mode:'auto',measure:()=>0}),
    onFrame:(track,f)=>(track==='director'?director:pub).push(f),
    invoke:async id=>{
      const {day,phase,round}=game.s
      const choice={
        plot:{action:'发言',text:'[Sigh] 暗语'+round+'轮'+id+'号'},
        knife:day===3?{action:'弃票'}:{action:'刀',target:day===1?a:b},
        guard:day===1?{action:'守',target:a}:{action:'空守'},
        check:{action:'验',target:day===1?wolf:b},
        medicine:day===1?{action:'救',target:a}:{action:'毒',target:c},
        last:{action:'过'}
      }[phase]
      return {data:{choice}}
    }})
  const byRole=role=>game.config.seats.filter(s=>game.s.roles[s.id]===role).map(s=>s.id)
  const [a,b,c]=byRole('平民'),[wolf]=byRole('狼人'),[seer]=byRole('预言家')
  for (let day=1;day<=3;day++) {
    game.s.day=day
    await game.playNight()
  }
  const first=director.filter(f=>f.day===1 && (f.phase==='night' || f.phase==='dawn'))
  assert.deepEqual(first.map(f=>f.observer.fx || f.phase),['night','plot','plot','knife','guard','inspect','save','dawn'])
  const [start,one,two,knife,guard,check,save,dawn]=first.map(f=>f.observer.nights[0])
  assert.deepEqual(start,{day:1,pending:true,plots:[]})
  assert.deepEqual(one.plots,[{round:1,entries:game.deal.queue.map(id=>({id,text:'暗语1轮'+id+'号'}))}])
  assert.deepEqual(two.plots.map(p=>p.round),[1,2])
  assert.ok(!('knife' in two) && !('guard' in knife) && !('check' in guard) && !('save' in check))
  assert.equal(knife.knife,a)
  assert.deepEqual(knife.knifeVotes,game.deal.queue.map(id=>({id,target:a})))
  assert.ok(!('knifeVotes' in two || 'knifeFirstVotes' in knife || 'knifeDecider' in knife))
  assert.equal(guard.guard,a)
  assert.deepEqual(check.check,{actor:seer,target:wolf,result:'查杀'})
  assert.equal(save.save,a)
  assert.ok(!save.clash)
  assert.ok(save.pending && !('deaths' in save))
  assert.deepEqual(dawn,{...save,pending:false,deaths:[]})
  const poison=director.find(f=>f.observer.fx==='poison').observer.nights[1]
  assert.equal(poison.check.result,'金水')
  assert.equal(poison.guard,0)
  assert.equal(poison.poison,c)
  assert.ok(poison.pending && !('deaths' in poison))
  const nights=director.at(-1).observer.nights
  assert.deepEqual(nights[0],dawn)
  assert.deepEqual(nights[1].deaths,[{id:b,cause:'刀死'},{id:c,cause:'毒死'}].sort((x,y)=>x.id-y.id))
  assert.equal(nights[2].knife,0)
  assert.deepEqual(nights[2].knifeVotes,game.deal.queue.map(id=>({id,target:0})))
  assert.deepEqual(nights[2].deaths,[])
  assert.doesNotMatch(JSON.stringify(pub),/暗语|"observer"|"nights"|"plots"/)
  for (const f of director) {
    assert.ok(!('nights' in f))
    assert.doesNotMatch(JSON.stringify(f.history),/暗语|"nights"|"plots"/)
    const shared=publicFrame({...f,nights})
    assert.ok(!('observer' in shared) && !('nights' in shared))
    for (const v of [shared,project(f),project({...f,human:1},true),project(f,true,true)]) {
      assert.doesNotMatch(JSON.stringify(v),/暗语|"nights"|"plots"|"identities"/)
    }
  }
  assert.ok(!('nights' in new GameEngine({human:1}).nightFrame().observer))
})

test('单救先记录解药再由黎明确认平安，终局公开夜报不继承导演密谋',async()=>{
  const director=[]
  const game=new GameEngine({config:preset(7),seed:'女巫单救',voice:false,memory:false,postgame:false,
    pace:new DirectorPace({mode:'auto',measure:()=>0}),
    onFrame:(track,f)=>{if (track==='director') director.push(f)},
    invoke:async()=>{
      const {phase,day}=game.s
      const turn=day===1 && {plot:{action:'发言',text:'只在狼队可见'},knife:{action:'刀',target:1},medicine:{action:'救',target:1}}
      const pass={plot:'过',knife:'弃票',medicine:'不用药',check:'不验',speak:'过',vote:'弃票'}
      return {data:{choice:turn?.[phase] || {action:pass[phase]}}}
    }})
  await game.run()
  const save=director.find(f=>f.observer.fx==='save').observer.nights[0]
  assert.equal(save.save,1)
  assert.ok(!save.clash)
  assert.ok(save.pending && !('deaths' in save))
  const end=director.at(-1)
  assert.deepEqual(end.observer.nights[0],{...save,pending:false,deaths:[]})
  const pub=publicFrame(end)
  assert.equal(pub.finale.nights[0].save,1)
  assert.ok(!('nights' in pub) && !('observer' in pub))
  assert.doesNotMatch(JSON.stringify(pub),/只在狼队可见|"plots"|"knifeSource"|knifeVotes|knifeFirstVotes|knifeDecider/)
})

async function temporary(t) {
  const dir = await mkdtemp(join(tmpdir(), 'salt-relay-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  return dir
}

function relay(options = {}) {
  const cos = options.cos || createMemoryCos()
  const keys = { teacherTotpSecret: options.teacherTotpSecret ?? options.env?.TEACHER_TOTP_SECRET ?? generateTotpSecret(),
    sessionSecret: options.sessionSecret ?? randomUUID() }
  const gateway = createCloudGateway({ cos, sessionSecret:keys.sessionSecret,
    teacherTotpSecret:options.env ? undefined : keys.teacherTotpSecret, ...options })
  async function request(url, { body, method = body ? 'POST' : 'GET', headers = {} } = {}) {
    const input = Object.assign(Readable.from(body ? [body] : []), { method, url, headers:
      Object.fromEntries(new Headers({ origin, 'Content-Type':'application/json', ...headers })) })
    const response = { headers:{}, setHeader(k,v) { this.headers[k.toLowerCase()] = v },
      writeHead(code) { this.status = code }, end(data) { this.data = data && JSON.parse(data) } }
    await gateway(input, response)
    return response
  }
  const send = (path, data, token) => request(path, { body: data && JSON.stringify(data),
    headers: token ? { Authorization: 'Bearer ' + token } : {} })
  const login = async () => (await send('/teacher/unlock', { code: currentTotp(keys.teacherTotpSecret, options.now?.()).code })).data
  return { cos, keys, request, send, login }
}

test('Base32 密钥、绑定链接和 RFC 6238 附录 B 的 SHA1 向量截取六位，保留前导零',()=>{
  const bytes=Buffer.from('12345678901234567890')
  assert.deepEqual(base32Decode('gezd gnbv-gy3tqojq GEZDGNBVGY3TQOJQ'),bytes)
  assert.equal(base32Decode(standardSecret.slice(0,16)).length,10)
  for (const secret of [null,'',standardSecret.slice(0,15),standardSecret+'1',standardSecret+'=']) {
    assert.throws(()=>base32Decode(secret),/密钥/)
  }
  for (const [sec,code] of [[59,'287082'],[1111111109,'081804'],[1111111111,'050471'],
    [1234567890,'005924'],[2000000000,'279037'],[20000000000,'353130']]) {
    const counter=Math.floor(sec/30)
    assert.equal(totpCode(counter,bytes),code)
    assert.equal(currentTotp(standardSecret,sec*1000).code,code)
    assert.equal(matchingTotpCounter(code,standardSecret,sec*1000),counter)
  }
  const secret=generateTotpSecret()
  assert.match(secret,/^[A-Z2-7]{32}$/)
  assert.equal(base32Decode(secret).length,20)
  const uri=new URL(totpUri(secret.toLowerCase()))
  assert.equal(decodeURIComponent(uri.pathname),'/盐湖之下:教师端')
  assert.deepEqual(Object.fromEntries(uri.searchParams),{secret,issuer:'盐湖之下',digits:'6',period:'30',algorithm:'SHA1'})
  assert.equal(decodeURIComponent(new URL(totpUri(secret,{issuer:'教室',account:'甲'})).pathname),'/教室:甲')
})

test('动态码从本步起点精确计时，99.9 秒有效，100 秒及未来步拒绝',()=>{
  assert.deepEqual([TOTP_STEP_MS,TOTP_VALIDITY_MS,TOTP_REPLAY_TTL_MS],[30000,100000,130000])
  assert.deepEqual(currentTotp(standardSecret,30000),{code:'287082',counter:1,remainingSec:100})
  assert.equal(currentTotp(standardSecret,59999).remainingSec,71)
  const match=(code,ms)=>matchingTotpCounter(code,standardSecret,ms)
  assert.equal(match('755224',0),0)
  assert.equal(match('287082',129900),1)
  assert.equal(match('287082',129999),1)
  assert.equal(match('287082',130000),null)
  assert.equal(match('359152',30000),null)
  assert.equal(match('359152',59999),null)
  for (const value of ['28708','2870820','28708x',287082,null]) assert.equal(match(value,30000),null)
})

test('本地工具默认仅显示动态码与剩余时间，显式绑定才输出密钥',async t=>{
  const dir=await temporary(t)
  for (const file of ['package.json','cloud/cos-v5.js','cloud/totp.js','scripts/cloud-env.mjs','scripts/totp-code.mjs']) {
    await mkdir(join(dir,file,'..'),{recursive:true})
    await copyFile(new URL('../../'+file,import.meta.url),join(dir,file))
  }
  const run=(...args)=>execFileSync(process.execPath,['scripts/totp-code.mjs',...args],{cwd:dir,env:{},encoding:'utf8'}).trim()
  await writeFile(join(dir,'.env.cloud.local'),'TEACHER_TOTP_SECRET='+standardSecret)
  const output=run()
  assert.match(output,/\d{6}.*\d+ 秒.*仅可使用一次/)
  assert.ok(!output.includes(standardSecret))
  assert.equal(run('--uri'),totpUri(standardSecret))
})

test('COS V5 按原始路径、规范头和秒级期限签名，预签名直链逐段转义', async () => {
  const secretKey = randomUUID(), secretId = randomUUID(), requests = []
  const cos = createCosClient({ secretKey, secretId, bucket:'salt',region:'ap-test', now:()=>1700000000000,
    async fetch(url,options) { requests.push({url,...options});return new Response(null,{status:200}) } })
  const name = "a/幕 !*'.json"
  await cos.putObject(name, '[]', {contentType:'application/json',cacheControl:'private'})
  function verify(params, method, headers, duration) {
    const time = '1700000000;' + (1700000000 + duration)
    const key = createHmac('sha1',secretKey).update(time).digest('hex')
    const hash = createHash('sha1').update(method + '\n/' + name + '\n\n' + headers + '\n').digest('hex')
    const signature = createHmac('sha1',key).update('sha1\n' + time + '\n' + hash + '\n').digest('hex')
    assert.equal(params.get('q-signature'),signature)
    assert.equal(params.get('q-sign-algorithm'),'sha1')
    assert.equal(params.get('q-sign-time'),time)
    assert.equal(params.get('q-ak'),secretId)
  }
  const auth = new URLSearchParams(requests[0].headers.Authorization)
  assert.equal(auth.get('q-header-list'),'cache-control;content-type;host')
  verify(auth,'put','cache-control=private&content-type=application%2Fjson&host=salt.cos.ap-test.myqcloud.com',600)
  const link = new URL(cos.presignGet(name,60))
  assert.equal(link.pathname,'/a/%E5%B9%95%20%21%2A%27.json')
  assert.ok(!link.href.includes(secretKey))
  verify(link.searchParams,'get','host=salt.cos.ap-test.myqcloud.com',60)
  await cos.putJson(name,{counter:1},{ifNoneMatch:'*'})
  const headers=requests[1].headers
  assert.equal(headers['If-None-Match'],'*')
  assert.equal(headers['x-cos-forbid-overwrite'],'true')
  assert.equal(new URLSearchParams(headers.Authorization).get('q-header-list'),
    'cache-control;content-type;host;if-none-match;x-cos-forbid-overwrite')
})

test('COS 翻页解析、空对象、上传与删除使用同一对象契约', async () => {
  let page=0
  const client=createCosClient({endpoint:'https://store.invalid',secretKey:randomUUID(),secretId:randomUUID(),
    fetch:async url=>{
      if (!url.includes('prefix=')) return new Response(null,{status:404})
      if (!page++) return new Response('<IsTruncated>true</IsTruncated><Key>a&amp;b</Key><NextMarker>a&amp;b</NextMarker>')
      assert.equal(new URL(url).searchParams.get('marker'),'a&b')
      return new Response('<Key>b</Key><IsTruncated>false</IsTruncated>')
    }})
  assert.deepEqual(await client.listObjects(''),['a&b','b'])
  assert.equal(await client.getJson('missing'),null)
  assert.equal(await client.headObject('missing'),null)
  const memory=createMemoryCos()
  await memory.putJson('s',{a:1})
  await assert.rejects(memory.putJson('s',{a:2},{ifNoneMatch:'*'}),{statusCode:412,code:'PreconditionFailed'})
  assert.deepEqual(await memory.getJson('s'),{a:1})
  assert.equal((await memory.headObject('s')).size,7)
  await memory.deleteObject('s')
  assert.equal(await memory.getObject('s'),null)
})

test('同组动态码在本实例及另一实例只可使用一次，新步与兼容字段可解锁',async()=>{
  let clock=30000
  const now=()=>clock
  const {cos,keys,send}=relay({now,teacherTotpSecret:standardSecret})
  const next=relay({cos,sessionSecret:keys.sessionSecret,env:{TEACHER_TOTP_SECRET:standardSecret},now})
  const path='/teacher/unlock'
  const first=await send(path,{code:'28 7-082'})
  assert.equal(first.status,200)
  assert.deepEqual(await cos.getJson('arena/control/totp/1.json'),{counter:1,usedAt:30000,expiresAt:160000})
  for (const submit of [send,next.send]) {
    const used=await submit(path,{code:'287082'})
    assert.equal(used.status,403)
    assert.deepEqual(used.data,{error:'该组动态码已使用，请等待下一组'})
  }
  clock+=30000
  assert.equal((await next.send(path,{code:'错误',passcode:'359152'})).status,403)
  assert.equal((await next.send(path,{passcode:'359-152'})).status,200)
  assert.equal((await send(path,{code:'287082'})).status,403)
  clock=159999
  assert.equal((await send(path,{code:'359152'})).status,403)
  clock=160000
  assert.equal((await send(path,{code:'359152'})).data.error,'老师动态码无效或已过期')
})

test('两实例并发读到空记录也只能签发一张票据，按实际命中步保存消费记录',async()=>{
  const cos=createMemoryCos()
  const ready=Promise.withResolvers()
  let heads=0
  cos.headObject=async()=>{
    if (++heads===2) ready.resolve()
    await ready.promise
    return null
  }
  const options={cos,teacherTotpSecret:standardSecret,now:()=>129900,prefix:'test/'}
  const submit=()=>relay(options).send('/teacher/unlock',{code:'287082'})
  const results=await Promise.all([submit(),submit()])
  assert.deepEqual(results.map(r=>r.status).sort(),[200,403])
  assert.equal(results.filter(r=>r.data.token).length,1)
  assert.equal(results.find(r=>r.status===403).data.error,'该组动态码已使用，请等待下一组')
  assert.deepEqual(await cos.getJson('test/control/totp/1.json'),{counter:1,usedAt:129900,expiresAt:160000})
})

test('条件写冲突拒绝重放，存储故障不签发票据且不保留错误占位',async()=>{
  for (const status of [409,412,503,200]) {
    const cos=createCosClient({endpoint:'https://store.invalid',secretKey:randomUUID(),secretId:randomUUID(),
      fetch:async(url,{method})=>method==='HEAD'?new Response(null,{status:404}):
        new Response('<Error><Code>FileAlreadyExists</Code></Error>',{status,
          headers:status===200?{'x-cos-version-id':'1'}:{}})})
    const {send}=relay({cos,now:()=>30000,teacherTotpSecret:standardSecret})
    const submit=()=>send('/teacher/unlock',{code:'287082'})
    const result=await submit()
    assert.equal(result.status,[409,412].includes(status)?403:502)
    assert.ok(!result.data.token)
    if (result.status===502) {
      cos.putJson=createMemoryCos().putJson
      assert.equal((await submit()).status,200)
    }
  }
})

test('老师票据跨实例有效，连续五次失败后冷却，拒绝过期、伪造和越权来源',async()=>{
  let clock=30000
  const now=()=>clock
  const {keys,send,login,request}=relay({now,teacherTotpSecret:standardSecret})
  const next=relay({...keys,now})
  const preflight=await request('/teacher/unlock',{method:'OPTIONS'})
  assert.equal(preflight.status,204)
  assert.equal(preflight.headers['access-control-allow-origin'],origin)
  assert.equal((await request('/health',{headers:{origin:'http://localhost.invalid:123'}})).status,403)
  assert.equal((await send('/health')).data.service,'werewolf-arena-relay')
  for (const code of ['','12345','12345x','1234567',287082]) {
    assert.equal((await next.send('/teacher/unlock',{code})).status,403)
  }
  assert.equal((await next.send('/teacher/unlock',{code:'287082'})).status,429)
  for (let i=0;i<5;i++) assert.equal((await send('/teacher/unlock',{code:'000000'})).status,403)
  const limited=await send('/teacher/unlock',{code:'287082'})
  assert.equal(limited.status,429)
  assert.equal(limited.headers['retry-after'],'30')
  clock+=29999
  assert.equal((await send('/teacher/unlock',{code:'287082'})).status,429)
  clock++
  const {token,expiresAt}=await login()
  assert.equal(expiresAt,clock+43200000)
  assert.deepEqual((await next.send('/teacher/session',null,token)).data,{unlocked:true,expiresAt})
  assert.equal((await send('/teacher/state',null,token.slice(0,-1)+(token.endsWith('a')?'b':'a'))).status,403)
  clock=expiresAt
  assert.equal((await send('/teacher/session',null,token)).status,403)
})

test('公开层丢弃私轨、底牌、预演状态和异常音频，拒绝路径与指令越权',async()=>{
  const {cos,send,login}=relay()
  const {token}=await login()
  const meta={game:'g',status:'running',frames:{public:14,director:30},config:preset(5)}
  const state={...meta,publicSeq:14,directorSeq:30,health:{},fault:{message:'内部'},heartbeatAt:Date.now(),pace:{buffered:true,speed:1}}
  await cos.putJson('arena/live/state.json',state)
  await cos.putJson('arena/catalog/replays.json',[meta])
  const secret='/voice/g/d-2-0.wav'
  for (let seq=1;seq<=14;seq++) await cos.putJson('arena/live/frames/g/public/'+seq+'.json',{
    game:'g',phase:'night',seq,roles:{1:'狼人'},observer:{audio:secret},seat:{role:'狼人'},audio:secret,cues:[[0,'内部']]})
  for (const path of ['session','state','live/poll?game=g','command/1','replays/g?view=director','memory','series/old']) {
    assert.equal((await send('/teacher/'+path)).status,403)
  }
  for (const path of ['/teacher/command','/public/command']) assert.equal((await send(path,{type:'start'})).status,403)
  for (const path of ['/public/live/poll?game=g&view=director','/public/replays/g?view=director']) assert.equal((await send(path)).status,403)
  assert.equal((await send('/public/series/..%2fcontrol')).status,400)
  assert.equal((await send('/teacher/command/../x',null,token)).status,400)
  assert.equal((await send('/public/replays')).data[0].frames.director,undefined)
  const {data}=await send('/public/live/poll?game=g&after=0')
  assert.equal(data.frames.length,12)
  assert.equal(data.state.online,true)
  assert.doesNotMatch(JSON.stringify(data),/director|observer|狼人|内部|health|buffered|roles|d-2-0/)
  assert.equal((await send('/public/live/poll?game=other')).data.frames.length,0)
  assert.equal((await send('/public/live/poll?game=g&after=12')).data.frames.length,2)
  await cos.putJson('arena/live/state.json',{...state,heartbeatAt:Date.now()-46000})
  assert.equal((await send('/public/state')).data.online,false)
  assert.equal((await send('/teacher/state',null,token)).data.directorSeq,30)
  await cos.putJson('arena/live/state.json',{...state,game:'human',human:1})
  const changed=await send('/teacher/live/poll?game=g&view=director',null,token)
  assert.equal(changed.status,200)
  assert.equal(changed.data.state.game,'human')
  assert.deepEqual(changed.data.frames,[])
  assert.equal((await send('/teacher/live/poll?game=human&view=director',null,token)).status,403)
  await cos.putJson('arena/replays/human/manifest.json',{
    meta:{game:'human',status:'ended',hasHuman:true},audio:['/voice/human/d-1-0.wav']})
  const humanReplay=(await send('/teacher/replays/human?view=director',null,token)).data
  assert.match(humanReplay.trackUrl,/\/public\.json\?/)
  assert.deepEqual(humanReplay.audioUrls,{})
  await cos.putJson('arena/catalog/series/old.json',{leaderboard:[{lesson:'本机其他局的经验',powerScore:81}]})
  assert.deepEqual((await send('/public/series/old')).data.leaderboard,[{lesson:'',powerScore:81}])
  assert.deepEqual((await send('/teacher/series/old',null,token)).data,(await send('/public/series/old')).data)
  assert.equal((await send('/teacher/series/../control',null,token)).status,400)
  assert.equal((await send('/teacher/series/missing',null,token)).status,404)
  assert.deepEqual((await send('/teacher/memory',null,token)).data,{})
  assert.equal((await send('/public/memory')).status,404)
  for (const cmd of [{type:'delete'},{type:'control',action:'speed',speed:99},{type:'control',action:'takeover'},
    ...['backfill','deleteReplay'].flatMap(type=>[{}, {game:''},{game:'../g'},{game:1},{game:'g',path:'私有'},
      {game:'g'.repeat(101)}].map(data=>({type,...data}))),
    ...[null,false,3,[],{},' '].map(model=>({type:'clearMemory',model})),{type:'clearMemory',game:'g'},
    {type:'start',seed:9},{type:'start',config:{n:4}},{type:'start',config:{seats:[{model:'未知'}]}},{type:'probe',url:'外部'}]) {
    assert.equal((await send('/teacher/command',cmd,token)).status,400)
  }
  const control=await cos.listObjects('arena/control/')
  assert.equal(control.length,1)
  assert.match(control[0],/^arena\/control\/totp\/\d+\.json$/)
})

test('本机转码优先硬件编码，失败回退 AAC，缓存复用且源文件不变',async t=>{
  const dir=await temporary(t)
  const wav=join(dir,'speech.wav'), m4a=join(dir,'speech.m4a'), bin=join(dir,'ffmpeg')
  const bytes=Buffer.from(randomUUID())
  await writeFile(wav,bytes)
  await writeFile(bin,`#!/bin/sh
echo "$*" >> "$0.args"
case "$*" in *aac_at*) exit 1;; esac
for out do :; done
printf '压缩' > "$out"
`,{mode:0o755})
  const original=process.env.FFMPEG_BIN
  t.after(()=>{if (original) process.env.FFMPEG_BIN=original;else delete process.env.FFMPEG_BIN})
  process.env.FFMPEG_BIN=bin
  await transcodeAudioToM4a(wav,m4a)
  await transcodeAudioToM4a(wav,m4a)
  const calls=(await readFile(bin+'.args','utf8')).trim().split('\n')
  assert.equal(calls.length,2)
  assert.match(calls[0],/-c:a aac_at/)
  assert.match(calls[1],/-c:a aac -b:a 64k -ac 1 -movflags \+faststart/)
  assert.deepEqual(await readFile(wav),bytes)
  assert.equal(await readFile(m4a,'utf8'),'压缩')
})

test('中途取消转码会清理临时文件，不再尝试第二个编码器',async t=>{
  const dir=await temporary(t)
  const wav=join(dir,'speech.wav'), bin=join(dir,'ffmpeg')
  await writeFile(wav,'原声')
  await writeFile(bin,`#!/bin/sh
echo "$*" >> "$0.args"
for out do :; done
printf '临时' > "$out"
exec sleep 10
`,{mode:0o755})
  const original=process.env.FFMPEG_BIN
  t.after(()=>{if (original) process.env.FFMPEG_BIN=original;else delete process.env.FFMPEG_BIN})
  process.env.FFMPEG_BIN=bin
  const controller=new AbortController()
  const task=transcodeAudioToM4a(wav,join(dir,'speech.m4a'),{signal:controller.signal})
  const hasOutput=async()=> (await readdir(dir)).some(file=>file.endsWith('.m4a'))
  for (let i=0;i<200 && !await hasOutput();i++) await wait(10)
  controller.abort()
  await assert.rejects(task,{name:'AbortError'})
  assert.equal((await readFile(bin+'.args','utf8')).trim().split('\n').length,1)
  assert.ok(!await hasOutput())
})

test('网关仅在终局保留清洗后的反思，旧条目无此键，私有记忆不进公开轨',()=>{
  const item={id:1,model:'模型',role:'平民',speech:'公开发言',lessons:['心得']}
  const frame={game:'g',phase:'end',postgame:[item,{...item,id:2,reflection:'[Sigh] 重新审视判断。',recentRounds:['私有']}]}
  const {postgame}=publicFrame(frame)
  assert.deepEqual(postgame,[item,{...item,id:2,reflection:'重新审视判断。'}])
  assert.ok(!('postgame' in publicFrame({...frame,phase:'night'})))
})

async function invoke(id,{userPrompt,jsonSchema}) {
  if (jsonSchema.properties.lessons) return {data:{speech:'复盘结束。',reflection:'下局我要多听不同的意见。',voice_emotion:'中性',lessons:['核对票型']}}
  const {kind,choices}=JSON.parse(userPrompt.split('本次可做\n')[1].split('\n\n')[0])
  return {data:{choice:kind==='speak'?{action:'发言',text:id+'号请大家说明这一轮的投票。'}:choices[0],monologue:'仅导演可见'}}
}
const transcode=async (src,dest)=>writeFile(dest,(await readFile(src)).subarray(0,12))
const voice=await readFile(new URL('../../web/assets/audio/judge-night.wav',import.meta.url))

test('真实裁判接收遥控、双轨直播、赛后自动归档十局合集及增量同步', {timeout:30000},async t=>{
  const root=await temporary(t)
  const app=createApp({replayRoot:root,memoryRoot:join(root,'memory'),measure:()=>0,invoke,
    modelMemory:{listAllMemory:()=>({[preset(5).seats[0].model]:{lessons:['合集之外的本机经验']}})},
    healthCheck:async()=>({codex:{executable:true,probe:true,path:'不公开'}}),
    ttsClient:{health:async()=>({ok:true,ready:true}),async synthesize({text},{outputPath}) {
      await writeFile(outputPath,voice)
      return {ok:true,cues:[[0,text || '对话']],duration:1}
    }}})
  const {cos,send,login,request}=relay()
  const errors=[],order=[]
  const put=cos.putJson, upload=cos.putObject
  cos.putJson=async (key,data,options)=>{order.push(key);return put(key,data,options)}
  cos.putObject=async (key,data,options)=>{order.push(key);return upload(key,data,options)}
  const bridge=createCloudBridge({app,cos,transcode,onError:error=>errors.push(error)})
  t.after(async()=>{await app.close();await bridge.stop()})
  await bridge.start()
  await bridge.poll()
  const {token}=await login()
  const teacher=(path,data)=>send('/teacher/'+path,data,token)
  async function run(data) {
    const queued=await teacher('command',data)
    assert.equal(queued.status,202)
    const {cmdId}=queued.data
    const ack=()=>teacher('command/'+cmdId)
    assert.equal((await ack()).data.status,'pending')
    await bridge.poll()
    if (['sync','probe'].includes(data.type)) await bridge.flush()
    assert.equal(await cos.getJson('arena/control/commands/'+cmdId+'.json'),null)
    const item=(await ack()).data
    assert.equal(item.status,'ok',item.error)
    return item
  }
  await run({type:'probe'})
  assert.equal((await teacher('state')).data.health.cli.codex.probe,true)
  const games=[]
  for (let i=0;i<10;i++) {
    await run({type:'start',config:preset(5),human:3,voiceMode:i===9?'realtime':'off',memory:false,pace:i===9?'manual':'auto'})
    const {game,human}=app.state()
    assert.equal(human,0)
    games.push(game)
    if (i===9) {
      await app.seriesStore.saveSeries({id:'ten',gameIds:games,title:'十局',createdAt:new Date().toISOString()})
      for (const action of ['pause','resume','speed','auto']) {
        await run({type:'control',action,expectedGame:game,...(action==='speed'&&{speed:2})})
        const state=(await teacher('state')).data
        assert.equal(state.pace.paused,action==='pause')
        if (action==='speed') assert.equal(state.pace.speed,2)
        assert.doesNotMatch(JSON.stringify(state),/不公开|game\/events|links|entry/)
      }
    }
    await app.getActive().done
    await bridge.flush()
    assert.deepEqual(errors,[])
    assert.equal((await cos.getJson('arena/live/state.json')).status,'ended')
  }
  const game=games.at(-1)
  assert.equal((await send('/public/series')).data[0].gameCount,10)
  const detail=(await send('/public/series/ten')).data
  assert.equal(detail.matches.length,10)
  assert.ok((await app.seriesStore.loadSeries('ten')).leaderboard.some(row=>row.lesson))
  const privateDetail=(await teacher('series/ten')).data
  assert.deepEqual(privateDetail,await cos.getJson('arena/private/series/ten.json'))
  assert.ok(privateDetail.leaderboard.some(row=>row.lesson==='合集之外的本机经验'))
  assert.deepEqual((await teacher('memory')).data,app.modelMemory.listAllMemory())
  assert.ok((await cos.getJson('arena/catalog/series/ten.json')).leaderboard.every(row=>!row.lesson))
  assert.ok(detail.leaderboard.every(row=>!row.lesson && row.powerScore===row.avgScore &&
    Number.isFinite(row.balancedScore) && Number.isFinite(row.rawAvgScore)))
  for (const track of ['public','director']) {
    const director=track==='director'
    const read=path=>director?teacher(path):send('/public/'+path)
    let after=0,frames=[],urls={}
    const expected=app.getActive().recorder.meta.frames[track]
    while (after<expected) {
      const batch=(await read('live/poll?game='+game+'&view='+track+'&after='+after)).data
      assert.ok(batch.frames.length>0 && batch.frames.length<=12)
      for (const frame of batch.frames) assert.equal(frame.seq,++after)
      frames.push(...batch.frames)
      Object.assign(urls,batch.audioUrls)
    }
    assert.equal(frames.at(-1).postgame.length,5)
    assert.ok(frames.at(-1).postgame.every(item=>item.reflection==='下局我要多听不同的意见。'))
    const folder='arena/replays/'+game+'/'
    const replay=(await read('replays/'+game+'?view='+track)).data
    assert.ok(replay.trackUrl.includes(folder+track+'.json'))
    const archived=await cos.getJson(folder+track+'.json')
    assert.deepEqual(archived,frames)
    assert.deepEqual(replay.audioUrls,urls)
    assert.ok(Object.keys(urls).some(path=>path.endsWith('p-1.wav')))
    assert.equal(Object.keys(urls).some(path=>path.includes('/d-')),director)
    assert.equal(frames.some(f=>!!f.observer),director)
    if (!director) assert.doesNotMatch(JSON.stringify([frames,replay]),/observer|仅导演可见|audio-director|director\.json/)
    for (const url of Object.values(urls)) assert.ok(await cos.headObject(new URL(url).pathname.slice(1)))
  }
  const audioAt=order.findIndex(k=>k.startsWith('arena/audio/'+game+'/'))
  const frameAt=order.indexOf('arena/live/frames/'+game+'/public/1.json')
  assert.ok(audioAt>=0 && audioAt<frameAt && order[frameAt+1]==='arena/live/state.json')
  const full=await run({type:'sync'})
  assert.equal(full.result.uploaded,0)
  assert.ok(full.result.skipped>5)
  const stats=await syncCatalogToCloud({cos,replayStore:app.store,seriesStore:app.seriesStore,transcode})
  assert.deepEqual(stats,full.result)
  const listing=(await send('/public/replays')).data
  assert.equal(listing.length,10)
  const shared=new ReplayDirector(await app.store.loadReplay(game,'public'))
  const complete=new ReplayDirector(await app.store.loadReplay(game,'director'))
  assert.ok(complete.frames.length>shared.frames.length)
  for (const [index,frame] of shared.frames.entries()) {
    shared.seek(index)
    const aligned=complete.seek(correspondingIndex(shared,complete))
    for (const key of ['day','phase','speaker','title','line']) assert.equal(aligned[key],frame[key])
  }
  const portable=join(root,'portable')
  await packWhiteboard({gatewayUrl,seriesId:'ten',destination:portable,replayStore:app.store,transcode})
  const offline=join(portable,'offline-media')
  assert.deepEqual(JSON.parse(await readFile(join(portable,'cloud-config.json'))),{gatewayUrl})
  assert.ok((await stat(join(portable,'启动教室白板.command'))).mode & 0o100)
  assert.match(await readFile(join(portable,'启动教室白板.bat'),'utf8'),/node serve\.mjs/)
  assert.ok(!(await readdir(offline,{recursive:true})).some(file=>/director|\/d-\d|\.wav$/.test(file)))
  const local=JSON.parse(await readFile(join(offline,'replays',game+'.json')))
  assert.ok(local.offlineUrls['/voice/'+game+'/p-1.wav'].endsWith('.m4a'))
  assert.ok(!local.frames.some(f=>f.observer))
  // 离线合集只从录像还原已公开的心得，不能带入其他对局的活跃经验。
  assert.deepEqual(JSON.parse(await readFile(join(offline,'series/ten.json'))),{
    ...detail,leaderboard:detail.leaderboard.map(row=>({...row,lesson:'核对票型'}))})
  assert.deepEqual(local.frames.at(-1).postgame,shared.frames.at(-1).postgame)
  const {serve}=await import(pathToFileURL(join(portable,'serve.mjs')))
  for (const path of ['/','/cloud-config.json','/tests/rules.mjs','/../.env.cloud.local','/README.md']) {
    const res={writeHead(code){this.status=code;return this},end(){}}
    await serve({url:path,headers:{host:'127.0.0.1:4432'},method:'GET'},res)
    assert.equal(res.status,['/','/cloud-config.json'].includes(path)?200:404)
  }
  await verifyBrowser(t,{cos,request,game,detail,listing,local})
  await bridge.stop()
  assert.equal((await send('/public/state')).data.online,false)
})

async function verifyBrowser(t,{cos,request,game,detail,listing,local}) {
  const storage=new Map()
  globalThis.sessionStorage={getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)}
  t.after(()=>{delete globalThis.sessionStorage})
  const hits=[]
  t.mock.method(globalThis,'fetch',async (url,options={})=>{
    const target=new URL(url,origin)
    hits.push(target.pathname)
    if (target.origin===gatewayUrl) {
      const {data,status}=await request(target.pathname+target.search,options)
      return Response.json(data,{status})
    }
    assert.equal(options.headers?.Authorization,undefined)
    if (target.hostname==='memory.invalid') {
      assert.equal(options.mode,'cors')
      assert.equal(options.credentials,'omit')
      return new Response(await cos.getObject(target.pathname.slice(1)))
    }
    return new Response(voice)
  })
  const cloud=createCloudTransport(gatewayUrl)
  const prompt=hall(cloud)
  assert.match(prompt,/老师动态码解锁/)
  assert.doesNotMatch(prompt,/gateway\.invalid|https?:\/\/gateway/)
  assert.match(prompt,/请输入验证器 6 位动态码（每组有效约 100 秒，单次使用）/)
  assert.match(prompt,/type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="7"\s+placeholder="6 位动态码"/)
  assert.doesNotMatch(prompt,/type="password"/)
  assert.doesNotMatch(hall(cloud),/自由组局/)
  assert.doesNotMatch(cloudSession({status:'running',online:true,pace:{},fault:{message:'内部明细'}},true,cloud),/内部明细|data-remote|terminate/)
  assert.doesNotMatch(livePanel(cloud),/主动探活|清空/)
  assert.doesNotMatch(replayCards(listing,[],cloud)+seriesPanel(detail,cloud),/全知回放|删除|补跑/)
  assert.match(cloudSession(await cloud.api('state'),false,cloud),/家里主机在线/)
  await assert.rejects(cloud.api('replays/'+game+'?view=director'),/解锁/)
  const pub=await cloud.api('replays/'+game+'?view=public')
  assert.equal(pub.frames[0].observer,undefined)
  const mixed=new ReplayDirector({...pub,offlineUrls:local.offlineUrls})
  const {signal}=new AbortController()
  const before=hits.length
  assert.equal(await mixed.preload(signal),0)
  assert.ok(hits.slice(before).some(path=>path.startsWith('/offline-media/')))
  assert.ok(!hits.slice(before).some(path=>path.startsWith('/arena/')))
  const loaded=hits.length
  await mixed.preload(signal)
  assert.equal(hits.length,loaded)
}

test('白板从常规体检到私有经验、补跑、清空与删局都走老师票据，并撤回失效的合集',async t=>{
  const root=await temporary(t),checks=[]
  const {cos,keys,request,send}=relay()
  const app=createApp({replayRoot:root,memoryRoot:join(root,'memory'),measure:()=>0,invoke,
    healthCheck:async({activeProbe})=>{
      checks.push(activeProbe)
      return {codex:{executable:true,authMarker:true,path:'内部路径',...(activeProbe && {probe:true})}}
    },
    ttsClient:{health:async()=>({ok:true,ready:true}),async synthesize({text},{outputPath}) {
      await writeFile(outputPath,voice)
      return {ok:true,cues:[[0,text || '复盘']],duration:1}
    }}})
  const config=preset(5),model=config.seats[0].model
  app.modelMemory.recordLessons(model,{game:'old',lessons:['先核对身份声明']})
  const bridge=createCloudBridge({app,cos,transcode})
  const cloud=createCloudTransport(gatewayUrl,{series:[{id:'test'}]})
  t.after(async()=>{cloud.lock();await bridge.stop();await app.close()})
  await bridge.start()
  await bridge.flush()
  const later=globalThis.setTimeout
  t.mock.method(globalThis,'setTimeout',(fn,ms,...args)=>later(fn,ms===750?0:ms,...args))
  const commands=[]
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    const target=new URL(url)
    assert.equal(target.origin,gatewayUrl)
    const {status,data}=await request(target.pathname+target.search,options)
    if (target.pathname==='/teacher/command') {
      commands.push(JSON.parse(options.body))
      await bridge.poll()
      await bridge.flush()
    }
    return Response.json(data,{status})
  })
  const remove={method:'DELETE'},post={method:'POST'}
  for (const [path,options] of [['memory'],['memory',remove],['replays/g',remove],['replays/g/postgame',post]]) {
    await assert.rejects(cloud.api(path,options),/解锁/)
  }
  assert.deepEqual(commands,[])
  assert.deepEqual(checks,[false])
  assert.equal((await cloud.api('state')).health,undefined)
  await cloud.unlock(currentTotp(keys.teacherTotpSecret).code)
  const {health}=await cloud.api('state')
  assert.deepEqual(health.cli.codex,{executable:true,authMarker:true})
  assert.equal(healthLamps(health).match(/lamp lit/g).length,2)
  assert.ok((await cloud.api('health/probe')).cli.codex.probe)
  assert.deepEqual(checks,[false,true])
  assert.match(livePanel(cloud),/模型跨局经验库/)
  assert.deepEqual(await cloud.api('memory'),app.modelMemory.listAllMemory())
  const {game}=await app.start({config,voice:false,memory:true,postgame:false,pace:'auto'})
  await app.seriesStore.saveSeries({id:'test',gameIds:[game],title:'单局',createdAt:new Date().toISOString()})
  await app.getActive().done
  await bridge.flush()
  const cards=()=>cloud.api('replays').then(rows=>replayCards(rows,[],cloud))
  assert.match(await cards(),/全知回放.*公开回放[\s\S]*补跑赛后复盘[\s\S]*删除/)
  const before=await cloud.api('series/test')
  assert.match(seriesPanel(before,cloud),/全知回放.*公开回放/)
  assert.ok(before.leaderboard.some(row=>row.lesson==='先核对身份声明'))
  assert.doesNotMatch(JSON.stringify((await send('/public/series/test')).data),/先核对身份声明/)
  const path='replays/'+game
  assert.deepEqual(await cloud.api(path+'/postgame',post),{game,postgameCount:5})
  assert.deepEqual(commands.at(-1),{type:'backfill',game})
  assert.doesNotMatch(await cards(),/补跑赛后复盘|补齐缺失复盘/)
  assert.equal((await cloud.api('series/test')).matches[0].postgameCount,5)
  const row=(await cloud.api('memory'))[model]
  assert.equal(row.lessons.at(-1),'核对票型')
  assert.equal(row.rounds[0].self.reflection,'下局我要多听不同的意见。')
  assert.equal(row.rounds[0].tableSummary.length,4)
  for (const track of ['public','director']) {
    const frames=await cos.getJson('arena/'+path+'/'+track+'.json')
    assert.equal(frames.at(-1).postgame.length,5)
  }
  await cloud.api('memory?model='+encodeURIComponent(model),remove)
  assert.deepEqual(commands.at(-1),{type:'clearMemory',model})
  assert.equal((await cloud.api('memory'))[model],undefined)
  assert.equal(Object.keys(await cloud.api('memory')).length,4)
  await cloud.api('memory',remove)
  assert.deepEqual(commands.at(-1),{type:'clearMemory'})
  assert.deepEqual(await cloud.api('memory'),{})
  assert.deepEqual(app.modelMemory.listAllMemory(),{})
  assert.ok((await cloud.api('series/test')).leaderboard.every(row=>row.lesson==='核对票型'))
  assert.ok((await send('/public/series/test')).data.leaderboard.every(row=>!row.lesson))
  app.modelMemory.recordLessons(model,{game,lessons:['注意投票顺序']})
  await cloud.api('sync')
  assert.deepEqual((await cloud.api('memory'))[model].lessons,['注意投票顺序'])
  await cos.putObject('arena/audio-director/'+game+'/d-1-0.m4a',voice)
  const neighbor='arena/audio/'+game+'-other/1-1.m4a'
  await cos.putObject(neighbor,voice)
  await cloud.api(path,remove)
  assert.deepEqual(commands.at(-1),{type:'deleteReplay',game})
  assert.deepEqual(await app.store.listReplays(),[])
  for (const folder of ['audio','audio-director','replays','live/frames']) {
    assert.deepEqual(await cos.listObjects('arena/'+folder+'/'+game+'/'),[])
  }
  assert.ok(await cos.headObject(neighbor))
  for (const table of ['series','replays']) assert.deepEqual((await send('/public/'+table)).data,[])
  for (const folder of ['private','catalog']) assert.equal(await cos.getJson('arena/'+folder+'/series/test.json'),null)
  await assert.rejects(cloud.api('series/test'),/合集不存在/)
  assert.equal((await send('/public/'+path)).status,404)
  assert.deepEqual(await cloud.api('memory'),app.modelMemory.listAllMemory())
})

test('补跑后台等待时仍可暂停，迟到的启动体检不会覆盖主动探活',async()=>{
  const {cos,login,send}=relay(),{token}=await login()
  const filling=Promise.withResolvers(),checking=Promise.withResolvers()
  const actions=[]
  const app={state:()=>({game:'active',status:'running'}),control:async data=>actions.push(data.action),
    health:active=>active?Promise.resolve({cli:{codex:{probe:true}}}):checking.promise,
    modelMemory:{listAllMemory:()=>({}),clearMemory:model=>actions.push(model)},
    store:{listReplays:async()=>[]},seriesStore:{listSeries:async()=>[]},
    backfillReplay:game=>{actions.push(game);return filling.promise}}
  const bridge=createCloudBridge({app,cos})
  await bridge.start()
  const enqueue=async data=>{
    const {cmdId}=(await send('/teacher/command',data,token)).data
    await bridge.poll()
    return async()=>(await send('/teacher/command/'+cmdId,null,token)).data
  }
  try {
    const backfill=await enqueue({type:'backfill',game:'previous'})
    const pause=await enqueue({type:'control',action:'pause'})
    assert.equal((await pause()).status,'ok')
    assert.equal((await backfill()).status,'pending')
    const probe=await enqueue({type:'probe'})
    const clear=await enqueue({type:'clearMemory',model:''})
    checking.resolve({cli:{codex:{executable:false}}})
    filling.resolve({game:'previous',postgameCount:3,postgame:['不回传'],warning:'经验库写入失败'})
    await bridge.flush()
    assert.deepEqual(actions,['previous','pause',undefined])
    assert.equal((await clear()).status,'ok')
    assert.equal((await probe()).status,'ok')
    assert.equal((await cos.getJson('arena/live/state.json')).health.cli.codex.probe,true)
    assert.deepEqual((await backfill()).result,{game:'previous',postgameCount:3,warning:'经验库写入失败'})
  } finally {
    checking.resolve({})
    filling.resolve({})
    await bridge.stop()
  }
})

test('云模式自动识别、票据按网关隔离、增量直播和全知回放按授权取音',async t=>{
  const {cos,request,keys}=relay()
  const storage=new Map(),calls=[]
  globalThis.sessionStorage={getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)}
  t.after(()=>{delete globalThis.sessionStorage})
  const path='/voice/g/d-1-0.wav'
  const frame={v:2,seq:1,game:'g',phase:'night',observer:{audio:path}}
  const meta={game:'g',status:'ended'}
  await cos.putJson('arena/live/state.json',{...meta,heartbeatAt:Date.now(),directorSeq:1})
  await cos.putJson('arena/live/frames/g/director/1.json',frame)
  await cos.putJson('arena/replays/g/manifest.json',{meta,audio:[path]})
  await cos.putJson('arena/replays/g/director.json',[frame])
  await cos.putObject('arena/audio-director/g/d-1-0.m4a',voice)
  let config
  t.mock.method(globalThis,'fetch',async (url,options)=>{
    const target=new URL(url,origin)
    calls.push(target.pathname)
    if (target.origin===origin) return config && url.endsWith('cloud-config.json') ?
      Response.json(config):new Response(null,{status:404})
    if (target.origin===gatewayUrl) {
      const {status,data}=await request(target.pathname+target.search,options)
      return Response.json(data,{status})
    }
    assert.equal(target.hostname,'memory.invalid')
    assert.equal(options.headers,undefined)
    return new Response(await cos.getObject(target.pathname.slice(1)))
  })
  assert.equal(await detectCloud(new URLSearchParams()),undefined)
  assert.equal(await detectCloud(new URLSearchParams({stream:'公开',cloud:gatewayUrl})),undefined)
  config={gatewayUrl}
  const cloud=await detectCloud(new URLSearchParams())
  await cloud.unlock(currentTotp(keys.teacherTotpSecret).code)
  t.after(cloud.lock)
  const spectator=createCloudTransport(gatewayUrl,undefined,true)
  assert.equal(await spectator.restore(),false)
  assert.doesNotMatch(hall(spectator),/老师动态码解锁/)
  await assert.rejects(spectator.unlock('012345'),/独立观战/)
  await assert.rejects(spectator.api('replays/g?view=director'),/解锁/)
  assert.ok(!JSON.stringify([...storage]).includes(keys.teacherTotpSecret))
  assert.equal(await createCloudTransport('https://other.invalid').restore(),false)
  const restored=await detectCloud(new URLSearchParams({cloud:gatewayUrl}))
  assert.equal(await restored.restore(),true)
  t.after(restored.lock)
  assert.match(hall(restored),/锁定退出/)
  assert.match(livePanel(restored),/主动探活/)
  assert.match(setupPanel(preset(9),0,'god',{remote:true}),/GPT 专场/)
  const state=await restored.api('state')
  const event=Promise.withResolvers()
  const send=restored.connect('director',event.resolve,()=>{},null,state,()=>{})
  const received=await event.promise
  send.close()
  assert.ok(received.audioUrl.includes('audio-director/g/d-1-0.m4a'))
  const replay=new ReplayDirector(await restored.api('replays/g?view=director'))
  const {signal}=new AbortController()
  await replay.preload(signal)
  const count=calls.length
  assert.equal(await replayAudio(replay,path,frame,false,signal),undefined)
  assert.equal((await replayAudio(replay,path,frame,true,signal)).size,voice.length)
  assert.equal(calls.length,count)
  restored.lock()
  assert.equal(storage.size,0)
  assert.throws(()=>restored.connect('director',()=>{},()=>{},null,state),/获准/)
})

test('白板解锁与三个视角开关原位升级公开回放，保留节奏，直播同局换轨并立即撤下私密内容',async()=>{
  const config=preset(5),game='same'
  const base={game,config,day:1,phase:'night',seq:1,line:'天黑了。',title:'入夜'}
  const speech={...base,phase:'speak',seq:2,title:'公开发言',speaker:2,line:'先听大家的意见。'}
  const full={...speech,seq:3,observer:{quote:'仅导演可见',identities:{2:'平民'}}}
  const tracks={public:[base,speech],director:[{...base,observer:{}},{...base,seq:2,observer:{fx:'inspect'}},full]}
  const nodes=new Map(),requests=[],noop=()=>{}
  function element(key) {
    if (nodes.has(key)) return nodes.get(key)
    const el={dataset:{},style:{removeProperty:noop},events:{},isConnected:true,paused:true,children:[],
      matches:()=>false,classList:{add:noop,remove:noop,toggle:noop,contains:()=>false},
      querySelector:element,querySelectorAll:()=>[],addEventListener(name,fn){this.events[name]=fn},
      getContext:noop,getAttribute:noop,setAttribute:noop,removeAttribute:noop,insertAdjacentHTML:noop,remove:noop,
      replaceChildren:noop,pause:noop}
    nodes.set(key,el)
    return el
  }
  let receive,delayed,live=false
  const cloud={gateway:gatewayUrl,unlocked:false,async unlock(){this.unlocked=true},
    async api(path){
      if (path==='state') return live?{game,status:'running',online:true,pace:{speed:1,paused:false},
        links:{public:'public',...(this.unlocked && {director:'director'})}}:{status:'idle',links:{}}
      if (['replays','series'].includes(path)) return []
      requests.push(path)
      if (delayed) await delayed.promise
      return {frames:tracks[path.split('=')[1]]}
    },
    connect(track,onFrame){requests.push(track);receive=onFrame;return {close:noop}}}
  // 运行实际入口的表单、切轨、投影和权限逻辑，只替换画布、排版与浏览器时钟。
  const url=new URL('../../web/js/main.js',import.meta.url),source=await readFile(url,'utf8')
  const context=createContext({URLSearchParams,AbortController,structuredClone,performance,location:new URL(origin),
    document:{querySelector:element,querySelectorAll:()=>[],createElement:element,addEventListener:noop},
    setTimeout:noop,clearTimeout:noop,cancelAnimationFrame:noop,noop})
  for (const [,file] of source.matchAll(/from '(\.\/[^']+\.js)'/g)) Object.assign(context,await import(new URL(file,url)))
  context.detectCloud=async()=>cloud
  context.bindRounds=noop
  const body=source.slice(source.indexOf('const $='),source.lastIndexOf('if (stream) bar.classList')).replace('export {pages}','')
  const stage=await new Script(`(async()=>{
    ${body}
    visual=layer=setScript=innerVoice=noop
    prefs.pinTransport=false
    voice.muted=true
    return {actions,prefs,lockedOut,pause,openPanel,reconnect,
      async shared(){await playRecording('same','public');render(director.seek(1))},
      current:()=>({epoch:sessionEpoch,game:frame?.game,seq:frame?.seq,observer:observing(),quote:view?.quote,auto,paused})}
  })()`).runInContext(context)
  const unlock=async()=>{
    stage.openPanel('live')
    const target=element('form')
    target.id='teacher-access'
    await element('#sheet').events.submit({target,preventDefault:noop})
  }
  for (const playing of [true,false]) {
    cloud.unlocked=false
    stage.lockedOut()
    await stage.shared()
    if (!playing) stage.pause()
    const {epoch}=stage.current()
    await stage.actions.thoughts()
    assert.equal(requests.at(-1),'replays/same?view=public')
    await unlock()
    assert.deepEqual({...stage.current()},{epoch,game,seq:3,observer:true,quote:'仅导演可见',auto:playing,paused:!playing})
  }
  for (const action of ['view','thoughts','reflection']) {
    await stage.shared()
    stage.pause()
    const pref=action==='thoughts'?'showThoughts':'showReflections'
    stage.prefs[pref]=false
    await stage.actions[action]()
    assert.equal(requests.at(-1),'replays/same?view=director')
    assert.equal(stage.current().quote,'仅导演可见')
    assert.equal(stage.current().paused,true)
    if (action!=='view') assert.equal(stage.prefs[pref],true)
    stage.actions.view()
    assert.equal(stage.current().quote,undefined)
    stage.actions[action]()
    assert.equal(stage.current().observer,true)
  }
  await stage.shared()
  delayed=Promise.withResolvers()
  const pending=stage.actions.view()
  cloud.unlocked=false
  stage.lockedOut()
  delayed.resolve()
  await pending
  assert.equal(stage.current().game,undefined)
  live=true
  await stage.reconnect()
  receive(speech)
  const {epoch}=stage.current()
  await unlock()
  assert.equal(requests.at(-1),'director')
  receive(full)
  assert.equal(stage.current().epoch,epoch)
  assert.equal(stage.current().quote,'仅导演可见')
  stage.actions.view()
  assert.equal(requests.at(-1),'public')
  assert.equal(stage.current().quote,undefined)
  receive(speech)
  stage.actions.reflection()
  assert.equal(requests.at(-1),'director')
  receive(full)
  assert.equal(stage.current().observer,true)
})

test('白板验证旧票据前保持公开，锁定后丢弃迟到的导演状态与无效凭证',async t=>{
  const storage=new Map(),key='arena.teacher.'+gatewayUrl
  globalThis.sessionStorage={getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)}
  t.after(()=>{delete globalThis.sessionStorage})
  const ticket={token:randomUUID(),expiresAt:Date.now()+60000}
  storage.set(key,JSON.stringify(ticket))
  const validating=Promise.withResolvers(),state=Promise.withResolvers()
  t.mock.method(globalThis,'fetch',async (url,options)=>{
    if (url.endsWith('/teacher/session')) return validating.promise
    if (url.endsWith('/teacher/state')) return state.promise
    if (url.endsWith('/teacher/unlock')) {
      assert.deepEqual(JSON.parse(options.body),{code:'012345'})
      return Response.json(ticket)
    }
    if (url.endsWith('/public/state')) return Response.json({status:'idle'})
    return new Response(null,{status:403})
  })
  const cloud=createCloudTransport(gatewayUrl)
  let locks=0
  const ready=cloud.restore(()=>locks++)
  assert.equal(cloud.unlocked,false)
  assert.doesNotMatch(livePanel(cloud),/主动探活|同步录像/)
  validating.resolve(Response.json({expiresAt:ticket.expiresAt}))
  assert.equal(await ready,true)
  const pending=cloud.api('state')
  cloud.lock()
  state.resolve(Response.json({fault:{message:'不公开'}}))
  await assert.rejects(pending,/已退出遥控/)
  assert.deepEqual((await cloud.api('state')).links,{public:'public'})
  await assert.rejects(cloud.unlock('12345'),/6 位动态码/)
  await cloud.unlock('012 345')
  await assert.rejects(cloud.api('replays/g?view=director'))
  assert.equal(locks,2)
  assert.equal(storage.size,0)
  assert.equal(cloud.unlocked,false)
})

test('部署预演零请求、压缩包启动位和 TC3 请求通过检查，拒绝其他资源与同名未认领函数',async t=>{
  const dir=await temporary(t)
  const zip=join(dir,'relay.zip')
  await writeFile(zip,await gatewayZip())
  const listing=execFileSync('unzip',['-Z','-l',zip],{encoding:'utf8'})
  assert.match(listing,/-rwxr-xr-x.*scf_bootstrap/)
  assert.match(listing,/cloud\/totp\.js/)
  assert.doesNotMatch(listing,/\.env|server\/|node_modules|fixtures/)
  assert.doesNotMatch(execFileSync('unzip',['-p',zip,'scf_bootstrap'],{encoding:'utf8'}),/\r/)
  const env={TENCENT_APP_ID:'123456',TENCENT_SECRET_ID:randomUUID(),TENCENT_SECRET_KEY:randomUUID(),
    TEACHER_TOTP_SECRET:generateTotpSecret(),SESSION_SECRET:randomUUID()}
  const noNetwork=()=>assert.fail('不得访问公网')
  assert.equal(settings(env).region,'ap-chengdu')
  assert.equal(settings({...env,TENCENT_REGION:'ap-test'}).region,'ap-test')
  assert.equal(settings({...env,TENCENT_REGION:'ap-test',COS_REGION:'ap-other'}).region,'ap-other')
  for (const secret of [undefined,'无效']) {
    await assert.rejects(deploy({...env,TEACHER_TOTP_SECRET:secret},false,noNetwork,noNetwork),/动态码/)
  }
  assert.equal((await deploy({},true,noNetwork)).Runtime,'Nodejs20.19')
  for (const name of ['beichen','nanming','aurum','jianwei','liandong','jingxu','other']) {
    await assert.rejects(deploy({...env,SCF_FUNCTION_NAME:name+'-unit'},true,noNetwork),/白名单/)
    await assert.rejects(deploy({...env,COS_BUCKET:name+'-123456'},true,noNetwork),/白名单/)
  }
  const tc=tc3({secretId:env.TENCENT_SECRET_ID,secretKey:env.TENCENT_SECRET_KEY,region:'ap-test'},'GetFunction','{}',1700000000)
  assert.match(tc.Authorization,/2023-11-14\/scf\/tc3_request, SignedHeaders=content-type;host;x-tc-action, Signature=[a-f0-9]{64}$/)
  await assert.rejects(deploy(env,false,async (url,options)=>{
    if (options.method==='HEAD') return new Response(null,{status:404})
    assert.equal(options.headers['X-TC-Action'],'GetFunction')
    return Response.json({Response:{Description:'其他部署'}})
  },noNetwork),/不属于/)
  const actions=[],saved={}
  await deploy({...env,ALLOW_FILE_ORIGIN:'0'},false,async (url,options)=>{
    const action=options.headers['X-TC-Action']
    if (!action) {
      if (options.method==='HEAD') return new Response(null,{status:404})
      if (url.includes('?cors')) {
        assert.match(options.body,/<AllowedOrigin>\*<\/AllowedOrigin><AllowedMethod>GET<\/AllowedMethod><AllowedMethod>HEAD<\/AllowedMethod><AllowedHeader>Range<\/AllowedHeader>/)
        assert.doesNotMatch(options.body,/PUT|DELETE|POST/)
      } else if (new URL(url).pathname==='/') {
        assert.equal(options.headers['x-cos-acl'],'private')
      }
      return new Response(null,{status:200})
    }
    const data=JSON.parse(options.body)
    assert.equal(data.FunctionName,'werewolf-arena-relay')
    let result={}
    if (action==='GetFunction') result=actions.includes('CreateFunction')?{Status:'Active'}:{Error:{Code:'ResourceNotFound.Function'}}
    if (action==='CreateFunction') {
      const vars=Object.fromEntries(data.Environment.Variables.map(({Key,Value})=>[Key,Value]))
      assert.equal(vars.TEACHER_TOTP_SECRET,env.TEACHER_TOTP_SECRET)
      assert.equal(vars.COS_REGION,'ap-chengdu')
      assert.equal(vars.ALLOW_FILE_ORIGIN,'0')
      assert.equal(vars.TEACHER_PASSCODE,undefined)
      assert.equal(data.MemorySize,128)
      assert.equal(data.Timeout,30)
      assert.equal(data.Type,'HTTP')
    }
    if (action==='ListTriggers') result={Triggers:actions.includes('CreateTrigger')?[
      {Type:'http',TriggerName:'unit',TriggerDesc:JSON.stringify({AuthType:'NONE',NetConfig:{ExtranetUrl:'https://123-unit.ap-test.tencentscf.com'}})}]:[]}
    actions.push(action)
    return Response.json({Response:result})
  },async(k,v)=>{saved[k]=v})
  assert.equal(saved.GATEWAY_URL,'https://123-unit.ap-test.tencentscf.com')
})

test('乱序直播不跳过缺口，心跳只公布已上传帧，切局和下线不残留旧序号',async()=>{
  const cos=createMemoryCos()
  const current={status:'running',game:'one',pace:{speed:1,paused:false},links:{director:'私有'},entry:'私有'}
  const app={state:()=>current}
  const bridge=createCloudBridge({app,cos})
  const state=()=>cos.getJson('arena/live/state.json')
  const frame=seq=>({v:2,game:'one',day:1,phase:'speak',seq,observer:{role:'狼人'}})
  await bridge.start()
  try {
    await bridge.publishFrame('public',frame(2))
    assert.equal((await state()).publicSeq,0)
    await Promise.all([bridge.publishFrame('public',frame(1)),bridge.publishFrame('director',frame(1))])
    assert.equal((await state()).publicSeq,2)
    assert.equal((await state()).directorSeq,1)
    assert.doesNotMatch(JSON.stringify(await state()),/私有/)
    assert.ok(!(await cos.getJson('arena/live/frames/one/public/2.json')).observer)
    current.game='two'
    await bridge.publishFrame('public',{...frame(1),game:'two'})
    await bridge.publishFrame('director',frame(2))
    assert.equal((await state()).game,'two')
    assert.equal((await state()).directorSeq,0)
  } finally {await bridge.stop()}
  assert.equal((await state()).online,false)
})

test('遥控回执跨过半小时仍只提交一次，按终态返回，单次请求保留短超时',async t=>{
  let now=Date.now(),polls=0
  const later=globalThis.setTimeout
  t.mock.method(Date,'now',()=>now)
  t.mock.method(globalThis,'setTimeout',(fn,ms)=>later(fn,ms===750 || ms===3000?0:ms))
  const timers=t.mock.method(AbortSignal,'timeout')
  const submitted=[]
  t.mock.method(globalThis,'fetch',async(url,{body})=>{
    if (url.endsWith('/unlock')) return Response.json({token:'老师',expiresAt:now+43200000})
    if (url.endsWith('/state')) return Response.json({online:true,status:'running'})
    if (url.endsWith('/command')) {
      submitted.push(JSON.parse(body).type)
      polls=0
      return Response.json({cmdId:'test'})
    }
    if (url.endsWith('/command/test')) {
      if (++polls===1) {
        now+=31*60000
        return Response.json({status:'pending'})
      }
      return Response.json(submitted.at(-1)==='probe'?{status:'error',error:'体检失败'}:{status:'ok',result:'完成'})
    }
    throw Error('未知路径')
  })
  const cloud=createCloudTransport(gatewayUrl)
  t.after(cloud.lock)
  await cloud.unlock('012345')
  for (const path of ['games','director/control']) assert.equal((await cloud.api(path,{data:{}})).status,'running')
  for (const path of ['sync','replays/g/postgame']) assert.equal(await cloud.api(path,{data:{}}),'完成')
  for (const path of ['memory','replays/g']) assert.equal(await cloud.api(path,{method:'DELETE'}),'完成')
  await assert.rejects(cloud.api('health/probe'),/体检失败/)
  assert.deepEqual(submitted,['start','control','sync','backfill','clearMemory','deleteReplay','probe'])
  assert.deepEqual(new Set(timers.mock.calls.map(c=>c.arguments[0])),new Set([15000]))
})

test('遥控在轮询间隔内取消或退出会立即结束，重新解锁不再查旧回执',async t=>{
  const later=globalThis.setTimeout
  let paused,polls=0
  t.mock.method(globalThis,'setTimeout',(fn,ms)=>{
    if (ms===750) paused.resolve()
    return later(fn,ms)
  })
  t.mock.method(globalThis,'fetch',async url=>{
    if (url.endsWith('/unlock')) return Response.json({token:'老师',expiresAt:Date.now()+60000})
    if (url.endsWith('/state')) return Response.json({online:true})
    if (url.endsWith('/command')) return Response.json({cmdId:'test'})
    polls++
    return Response.json({status:'ok'})
  })
  const cloud=createCloudTransport(gatewayUrl)
  t.after(cloud.lock)
  await cloud.unlock('012345')
  for (const exit of [false,true]) {
    paused=Promise.withResolvers()
    const controller=new AbortController()
    const pending=cloud.api('sync',{signal:controller.signal})
    await paused.promise
    if (exit) cloud.lock()
    else controller.abort()
    await assert.rejects(pending,exit?/已退出遥控/:{name:'AbortError'})
  }
  await cloud.unlock('012345')
  assert.equal(polls,0)
})

test('体检在途仍按序遥控，停机等待回执，迟到指令不能改变新局',async()=>{
  const {cos,login,send}=relay()
  const {token}=await login()
  const commands=[],probe=Promise.withResolvers()
  const app={state:()=>({game:'active',status:'running'}),control:async data=>commands.push(data.action)}
  const bridge=createCloudBridge({app,cos,healthCheck:()=>probe.promise})
  await bridge.start()
  try {
    const enqueue=async data=>(await send('/teacher/command',data,token)).data.cmdId
    const ack=id=>cos.getJson('arena/control/acks/'+id+'.json')
    const probing=await enqueue({type:'probe'})
    await bridge.poll()
    assert.equal(await ack(probing),null)
    const pause=await enqueue({type:'control',action:'pause'})
    await bridge.poll()
    await bridge.poll()
    assert.deepEqual(commands,['pause'])
    assert.equal((await ack(pause)).status,'ok')
    const stale=await enqueue({type:'control',action:'stop'})
    const key='arena/control/commands/'+stale+'.json'
    await cos.putJson(key,{...await cos.getJson(key),createdAt:Date.now()-180000})
    await bridge.poll()
    assert.equal((await ack(stale)).status,'error')
    assert.deepEqual(commands,['pause'])
    probe.resolve({cli:{},tts:{ok:true}})
    await bridge.flush()
    assert.equal((await ack(probing)).status,'ok')
  } finally {probe.resolve({});await bridge.stop()}
})

test('便携包按生产资源白名单复制，双启动器对齐路径、媒体类型与安全头',async t=>{
  const root=await temporary(t),dir=join(root,'白板')
  await packWhiteboard({destination:dir})
  const {serve,webResource}=await import(pathToFileURL(join(dir,'serve.mjs')))
  const ps=await readFile(join(dir,'serve.ps1'),'utf8')
  const bat=await readFile(join(dir,'启动教室白板.bat'),'utf8')
  assert.match(bat,/where node[\s\S]+node serve\.mjs[\s\S]+else[\s\S]+powershell [^\r\n]*serve\.ps1/)
  const files=await readdir(dir,{recursive:true})
  assert.ok(!files.some(name=>/(^|[/\\])(?:\.|tests|README|server|fixtures)/.test(name)))
  assert.deepEqual(JSON.parse(await readFile(join(dir,'cloud-config.json'))),{gatewayUrl:''})
  const types=Object.fromEntries([...ps.matchAll(/'(\.\w+)'\s*=\s*'([^']+)'/g)].map(m=>m.slice(1)))
  const pattern=ps.match(/\$allow = '(.+)'/)[1].replace('\\z','$')
  const allowed=new RegExp(pattern)
  assert.match(ps,/\$req\.RawUrl/)
  assert.match(ps,/\$raw -cnotmatch \$allow/)
  assert.match(ps,/FileAttributes\]::ReparsePoint/)
  assert.match(ps,/Headers\['Host'\] -cne "127\.0\.0\.1:\$Port"/)
  const headers=Object.fromEntries([...ps.matchAll(/AddHeader\('([^']+)', '([^']+)'\)/g)].map(m=>m.slice(1)))
  assert.equal(Object.keys(headers).length,6)
  assert.equal(headers['Accept-Ranges'],'bytes')
  async function get(url,method='GET',host='127.0.0.1:4831',range) {
    const res={writeHead(status,headers){Object.assign(this,{status,headers});return this},end(body){this.body=body}}
    await serve({url,method,headers:{host,range},socket:{localPort:4831}},res)
    return res
  }
  const assets=(await readdir(new URL('../../web/',import.meta.url),{recursive:true,withFileTypes:true}))
    .filter(file=>file.isFile()).map(file=>join(file.parentPath,file.name).replaceAll('\\','/').split('/web/').at(-1))
    .filter(name=>/^(?:assets|js)\/|^(?:index\.html|salt-lake\.css)$/.test(name))
  const extras=['assets/fonts/board.woff2','assets/fonts/board.woff','assets/fonts/board.ttf','assets/fonts/board.otf',
    'offline-media/series/ten.json','offline-media/replays/g.json','offline-media/audio/g/2-0.m4a','offline-media/audio/g/p-12.m4a']
  for (const file of extras) {
    await mkdir(join(dir,file,'..'),{recursive:true})
    await writeFile(join(dir,file),'测试')
  }
  for (const file of [...assets,'cloud-config.json','offline-media/index.json',...extras]) {
    assert.ok(allowed.test(file),file)
    const {status,headers:actual,body}=await get('/'+file+'?v=1','HEAD')
    assert.equal(status,200,file)
    assert.equal(body,undefined)
    assert.ok(actual['Content-Length']>0)
    assert.ok(actual['Content-Type'])
    assert.equal(actual['Content-Type'],types[file.slice(file.lastIndexOf('.'))],file)
    for (const [key,value] of Object.entries(headers)) assert.equal(actual[key],value)
  }
  assert.equal((await get('/offline-media/audio/g/p-12.m4a')).headers['Content-Type'],'audio/mp4')
  for (const scene of ['idle','day','night','tension','win-good','win-wolf']) {
    const file='assets/audio/bgm-'+scene+'.m4a'
    assert.ok(webResource.test(file) && allowed.test(file),file)
    assert.equal((await get('/'+file,'HEAD')).headers['Content-Type'],'audio/mp4')
  }
  for (const file of ['assets/audio/../bgm-idle.m4a','assets/audio/sub/bgm-day.m4a','assets/audio/bgm-day.mp3',
    'assets/audio/bgm-night.m4a.js','assets/other/bgm-night.m4a','assets/audio/bgm-day.m4a/extra']) {
    assert.equal(webResource.test(file),false,file)
    assert.equal(allowed.test(file),false,file)
    assert.equal((await get('/'+file)).status,404,file)
    assert.equal(staticAssetKey(file),undefined,file)
  }
  await t.test('白板单段读取支持定长、开放结尾和后缀范围，越界与多段返回 416',async()=>{
    for (const file of ['offline-media/audio/g/p-12.m4a','assets/audio/bgm-night.m4a','assets/audio/judge-night.wav','index.html']) {
      const bytes=await readFile(join(dir,file)),size=bytes.length
      const read=(range,method)=>get('/'+file,method,undefined,range)
      for (const [range,start,end] of [['bytes=0-0',0,0],['bytes=1-3',1,3],['bytes=2-',2,size-1],
        ['bytes=-2',size-2,size-1],['bytes=-'+(size+1),0,size-1],['bytes=3-'+size,3,size-1]]) {
        const {status,headers,body}=await read(range)
        assert.equal(status,206)
        assert.equal(headers['Accept-Ranges'],'bytes')
        assert.equal(headers['Content-Length'],end-start+1)
        assert.equal(headers['Content-Range'],'bytes '+start+'-'+end+'/'+size)
        assert.deepEqual(body,bytes.subarray(start,end+1))
        const head=await read(range,'HEAD')
        assert.equal(head.status,206)
        assert.deepEqual(head.headers,headers)
        assert.equal(head.body,undefined)
      }
      for (const range of ['bytes='+size+'-','bytes=4-2','bytes=-0','bytes=-','bytes=0-1,4-5','items=0-1','bytes=x-','']) {
        const {status,headers,body}=await read(range)
        assert.equal(status,416,range)
        assert.equal(headers['Accept-Ranges'],'bytes')
        assert.equal(headers['Content-Range'],'bytes */'+size)
        assert.equal(headers['Content-Length'],0)
        assert.equal(body,undefined)
      }
    }
    await writeFile(join(dir,'offline-media/audio/g/2-0.m4a'),'')
    const empty=await get('/offline-media/audio/g/2-0.m4a','GET',undefined,'bytes=0-')
    assert.equal(empty.status,416)
    assert.equal(empty.headers['Content-Range'],'bytes */0')
  })
  await t.test('PowerShell 白板按相同范围契约定位并限定输出字节数',()=>{
    assert.match(ps,/\$req\.Headers\['Range'\]/)
    assert.ok(ps.includes('^bytes=([0-9]*)-([0-9]*)\\z'))
    assert.match(ps,/StatusCode = 206\s+\$res.AddHeader\('Content-Range', "bytes \$start-\$end\/\$size"\)/)
    assert.match(ps,/StatusCode = 416\s+\$res.AddHeader\('Content-Range', "bytes \*\/\$size"\)/)
    assert.match(ps,/\$remaining = \$end - \$start \+ 1\s+\$res.ContentLength64 = \$remaining/)
    assert.match(ps,/\$stream.Position = \$start[\s\S]+\$stream.Read\([\s\S]+\$remaining -= \$count/)
    assert.doesNotMatch(ps,/ReadAllBytes/)
  })
  assert.equal((await get('/','POST')).status,403)
  assert.equal((await get('/','GET','127.0.0.1:9000')).status,403)
  for (const bad of ['//index.html','/js/../index.html','/%2e%2e/index.html','/js%5cmain.js','/js/Main.JS','/.env.cloud.local',
    '/js/main.js%00','/assets/art/.secret.json','/offline-media/audio/g/d-1-0.m4a','/offline-media/replays/g/director.json']) {
    assert.equal(allowed.test(decodeURIComponent(bad.slice(1))),false,bad)
    assert.equal((await get(bad)).status,404,bad)
  }
  await symlink(join(dir,'index.html'),join(dir,'js/linked.js'))
  await symlink(join(dir,'js'),join(dir,'offline-media/audio/other'))
  await writeFile(join(dir,'js/1-0.m4a'),'禁止读取')
  assert.equal((await get('/js/linked.js')).status,403)
  assert.equal((await get('/offline-media/audio/other/1-0.m4a')).status,403)
})

test('白板指令经网关和桥接器回到裁判，九席专场、步进、重试、终止与独立回执一致',async t=>{
  const root=await temporary(t)
  const {keys,cos,request}=relay()
  let fail=true
  const app=createApp({replayRoot:root,memoryRoot:join(root,'memory'),measure:()=>60000,
    healthCheck:async()=>({}),ttsClient:{health:async()=>({ready:true,ok:true})},
    invoke:async(...args)=>{
      if (fail) {fail=false;throw Error('测试断点')}
      return invoke(...args)
    }})
  const bridge=createCloudBridge({app,cos,healthCheck:async()=>({cli:{codex:{probe:true,path:'内部路径'}},tts:{ready:true}})})
  const cloud=createCloudTransport(gatewayUrl)
  await bridge.start()
  t.after(async()=>{cloud.lock();await app.close();await bridge.stop()})
  const later=globalThis.setTimeout
  t.mock.method(globalThis,'setTimeout',(fn,ms,...args)=>later(fn,ms===750?0:ms,...args))
  let pending=0
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    const target=new URL(url)
    assert.equal(target.origin,gatewayUrl)
    const {status,data}=await request(target.pathname,options)
    if (data.status==='pending') {
      pending++
      await bridge.poll()
      await bridge.flush()
    }
    return Response.json(data,{status})
  })
  await assert.rejects(cloud.api('games',{data:{}}),/解锁/)
  await cloud.unlock(currentTotp(keys.teacherTotpSecret).code)
  const config={...preset(9),sheriff:true,focus:true}
  config.seats.forEach((seat,i)=>{seat.model=GPT_MODELS[i]})
  const start=await cloud.api('games',{data:{config,human:0,pace:'manual',speed:1,voice:false,
    memory:false,blindStart:true,expectedGame:null}})
  const {engine}=app.getActive()
  assert.deepEqual(engine.config.seats.map(s=>s.model).sort(),GPT_MODELS.toSorted())
  assert.ok(engine.config.focus && engine.config.sheriff && start.blindStart)
  assert.equal(engine.config.self,'全程')
  assert.ok(!engine.voice && !engine.useMemory && engine.postgame)
  const control=(action,speed)=>cloud.api('director/control',{data:{expectedGame:start.game,action,speed}})
  assert.equal((await control('pause')).pace.paused,true)
  assert.equal((await control('speed',2)).pace.speed,2)
  assert.equal((await control('resume')).pace.paused,false)
  await control('step')
  assert.ok(engine.fault?.retryable)
  assert.equal((await control('retry')).fault,undefined)
  assert.equal((await control('auto')).pace.mode,'auto')
  assert.equal((await control('manual')).pace.mode,'manual')
  const health=await cloud.api('health/probe')
  assert.deepEqual(health.cli.codex,{probe:true})
  assert.equal((await cloud.api('sync')).games,0)
  await assert.rejects(cloud.api('director/control',{data:{action:'stop',expectedGame:'other'}}),/对局状态已变更/)
  assert.equal(app.state().status,'running')
  assert.equal((await control('stop')).status,'stopped')
  assert.ok(pending>0)
})

test('直播公开发言、夜行重听与终局连播逐路径取签名，过期后只刷新原轨',async t=>{
  const {cos,request,keys}=relay()
  const prefix='/voice/g/',speech=prefix+'1-1.wav',privatePath=prefix+'d-2-0.wav'
  const cues=[[0,'发言']]
  const postgame=[1,2].map(id=>({id,audio:prefix+'p-'+id+'.wav',cues}))
  const frames=[
    {phase:'speak',audio:speech,cues},
    {phase:'night',observer:{fx:'knife',audio:privatePath,cues}},
    {phase:'end',postgame}
  ].map((f,i)=>({...f,game:'g',seq:i+1,v:2}))
  for (const f of frames) await cos.putJson('arena/live/frames/g/director/'+f.seq+'.json',f)
  await cos.putJson('arena/live/state.json',{status:'ended',game:'g',directorSeq:3,heartbeatAt:Date.now()})
  const media=[],polls=[]
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    const target=new URL(url,origin)
    if (target.origin===gatewayUrl) {
      if (target.pathname.endsWith('/poll')) polls.push(target.search)
      const {status,data}=await request(target.pathname+target.search,options)
      return Response.json(data,{status})
    }
    media.push([target.hostname,target.pathname,options.headers])
    if (media.length===3) return new Response(null,{status:403})
    return new Response(voice)
  })
  const cloud=createCloudTransport(gatewayUrl)
  t.after(cloud.lock)
  await cloud.unlock(currentTotp(keys.teacherTotpSecret).code)
  const ready=Promise.withResolvers(),received=[]
  const source=cloud.connect('director',f=>{received.push(f);if(f.seq===3)ready.resolve()},()=>{},null,
    {game:'g',links:{director:'director'},directorSeq:1})
  t.after(source.close)
  await ready.promise
  const [day,night,end]=received,{signal}=new AbortController()
  assert.equal(project(night).audio,undefined)
  for (const [f,path] of [[day,project(day).audio],[night,project(night,true).audio],[night,privatePath],
    ...project(end).postgame.map(item=>[end,item.audio])]) {
    assert.equal((await mappedAudio(f,path,signal)).size,voice.length)
  }
  assert.equal(await mappedAudio(day,prefix+'unknown.wav',signal),undefined)
  assert.deepEqual(media.map(([,path])=>path),['audio/g/1-1','audio-director/g/d-2-0','audio-director/g/d-2-0',
    'audio-director/g/d-2-0','audio/g/p-1','audio/g/p-2'].map(key=>'/arena/'+key+'.m4a'))
  assert.ok(media.every(([host,,headers])=>host==='memory.invalid' && !headers))
  assert.deepEqual(polls,['?game=g&view=director&after=0','?game=g&view=director&after=1'])
})

test('只带离线目录也能观演，网关断开不丢合集，缺少映射时不回落到本机录音接口',async t=>{
  const audio='/voice/g/1-1.wav',url='./offline-media/audio/g/1-1.m4a'
  const meta={game:'g',status:'ended'}
  const index={series:[{id:'ten'}],replays:[meta]}
  const data={meta,frames:[{phase:'speak',game:'g',audio,cues:[[0,'发言']]}],offlineUrls:{[audio]:url}}
  const calls=[]
  t.mock.method(globalThis,'fetch',async(path,options)=>{
    calls.push(path)
    assert.equal(options.headers?.Authorization,undefined)
    if (path.startsWith(gatewayUrl)) throw Error('断网')
    if (path==='./offline-media/index.json') return Response.json(index)
    if (path==='./offline-media/series/ten.json') return Response.json({leaderboard:[{powerScore:83}]})
    if (path==='./offline-media/replays/g.json') return Response.json(data)
    if (path===url) return new Response(voice)
    return new Response(null,{status:404})
  })
  const offline=await detectCloud(new URLSearchParams())
  assert.equal(offline.gateway,'')
  assert.doesNotMatch(hall(offline),/老师动态码解锁|自由组局/)
  for (const transport of [offline,createCloudTransport(gatewayUrl,index)]) {
    assert.deepEqual(await transport.api('series'),index.series)
    assert.deepEqual(await transport.api('replays'),index.replays)
    assert.equal((await transport.api('series/ten')).leaderboard[0].powerScore,83)
    const replay=new ReplayDirector(await transport.api('replays/g?view=public'))
    const {signal}=new AbortController()
    assert.equal(await replay.preload(signal),0)
    assert.equal((await replayAudio(replay,audio,replay.frame,false,signal)).size,voice.length)
  }
  delete data.offlineUrls
  const broken=new ReplayDirector(await offline.api('replays/g?view=public'))
  assert.equal(await broken.preload(new AbortController().signal),1)
  assert.ok(!calls.some(p=>p.startsWith('/voice/')))
  data.frames[0].observer={role:'狼人'}
  await assert.rejects(offline.api('replays/g?view=public'))
})

test('静态素材按内容增量同步，补回缺失对象，上传失败不发布索引',async t=>{
  const webRoot=await temporary(t),cos=createMemoryCos(),prefix='test/'
  const paths=['assets/art/lake.webp','assets/audio/bgm-day.m4a','assets/audio/judge-night.wav','assets/fx/manifest.json']
  const key=path=>prefix+'static-'+path
  const index=prefix+'static-assets/index.json'
  for (const path of [...paths,'assets/art/ignore.txt','assets/fx/.secret.json','assets/other/file.wav',
    'assets/audio/bgm-day.aac','assets/audio/extra/bgm-day.m4a','assets/other/bgm-day.m4a']) {
    await mkdir(join(webRoot,path,'..'),{recursive:true})
    await writeFile(join(webRoot,path),path)
  }
  const events=[]
  const sync=()=>syncStaticAssetsToCloud({cos,webRoot,prefix,onProgress:event=>events.push(event)})
  assert.deepEqual(await sync(),{uploaded:4,skipped:0})
  assert.deepEqual(events.map(item=>item.path),paths)
  const first=await cos.getJson(index)
  assert.equal(first.version,1)
  assert.ok(Date.parse(first.updatedAt))
  assert.deepEqual(first.files,paths.map(path=>({path,key:'static-'+path,size:path.length,
    sha256:createHash('sha256').update(path).digest('hex')})))
  assert.deepEqual(await cos.listObjects(prefix),[...paths.map(key),index].sort())
  const types=await Promise.all(paths.map(async path=>(await cos.headObject(key(path))).contentType))
  assert.deepEqual(types,['image/webp','audio/mp4','audio/wav','application/json; charset=utf-8'])
  const puts=t.mock.method(cos,'putJson')
  assert.deepEqual(await sync(),{uploaded:0,skipped:4})
  assert.equal(puts.mock.callCount(),0)
  await writeFile(join(webRoot,paths[0]),paths[0].toUpperCase())
  await cos.deleteObject(key(paths[1]))
  const upload=t.mock.method(cos,'putObject',async()=>{throw Error('断网')})
  await assert.rejects(sync(),/断网/)
  assert.deepEqual(await cos.getJson(index),first)
  upload.mock.restore()
  assert.deepEqual(await sync(),{uploaded:2,skipped:2})
  assert.equal((await cos.getObject(key(paths[0]))).toString(),paths[0].toUpperCase())
  assert.equal((await cos.getObject(key(paths[1]))).toString(),paths[1])
  await rm(join(webRoot,paths.at(-1)))
  assert.deepEqual(await sync(),{uploaded:0,skipped:3})
  assert.deepEqual((await cos.getJson(index)).files.map(f=>f.path),paths.slice(0,-1))
})

test('素材同步拒绝根目录、子目录和单文件符号链接及越界前缀',async t=>{
  const dir=await temporary(t),cos=createMemoryCos()
  const webRoot=join(dir,'web'),art=join(webRoot,'assets/art')
  await mkdir(art,{recursive:true})
  await writeFile(join(art,'lake.webp'),'原画')
  await writeFile(join(dir,'private'),'保密')
  const sync=options=>syncStaticAssetsToCloud({cos,webRoot,...options})
  for (const prefix of ['../','arena/../../','/arena/','arena\\']) await assert.rejects(sync({prefix}),/前缀/)
  for (const [target,link] of [[webRoot,join(dir,'alias')],[dir,join(webRoot,'assets/fx')],[join(dir,'private'),join(art,'test.webp')]]) {
    await symlink(target,link)
    await assert.rejects(sync({webRoot:target===webRoot?link:webRoot}),/符号链接/)
    await rm(link)
  }
  assert.deepEqual(await cos.listObjects(),[])
})

test('网关只给合法且匹配的静态素材签发十二小时读链，缺失和污染索引均不签名',async t=>{
  const {request,cos}=relay({now:()=>123456789})
  const sign=t.mock.method(cos,'presignGet')
  const get=()=>request('/public/assets',{headers:{origin:'null'}})
  const missing=await get()
  assert.equal(missing.status,404)
  assert.equal(missing.data.error,'静态素材尚未同步')
  const path='assets/art/lake.webp',key='static-'+path
  const put=files=>cos.putJson('arena/static-assets/index.json',{version:1,files})
  for (const bad of [{path,key:'audio-director/g/d-1-0.wav'},{path,key:'static-assets/fx/a.webp'},
    {path:'assets/art/../lake.webp',key},{path:'assets/art/lake.webp?x',key},{path:'__proto__',key},
    {path:'assets/audio/bgm-day.aac',key:'static-assets/audio/bgm-day.aac'},null]) {
    await put([{path,key},bad])
    assert.equal((await get()).status,502)
  }
  assert.equal(sign.mock.callCount(),0)
  const music='assets/audio/bgm-win-wolf.m4a'
  assert.equal(staticAssetKey(music),'static-'+music)
  await put([{path,key},{path:music,key:'static-'+music}])
  const {data,status,headers}=await get()
  assert.equal(headers['access-control-allow-origin'],'*')
  assert.equal(headers['cache-control'],'no-store')
  assert.equal(status,200)
  assert.deepEqual(sign.mock.calls[0].arguments,['arena/'+key,43200])
  assert.deepEqual(data,{assets:{[path]:'https://memory.invalid/arena/'+key+'?q-sign-algorithm=sha1&expires=43200',
    [music]:'https://memory.invalid/arena/static-'+music+'?q-sign-algorithm=sha1&expires=43200'},
    expiresAt:123456789+43200000})
  assert.equal((await request('/public/assets?view=director')).status,403)
  assert.equal((await request('/public/assets',{method:'POST'})).status,403)
})

test('本地文件跨域只放行空来源，预检和实际遥控仍隔离动态码与票据',async()=>{
  const env={TEACHER_TOTP_SECRET:standardSecret}
  const now=()=>90000
  const {request}=relay({env,now})
  const headers={origin:'null'}
  const preflight=await request('/teacher/command',{headers,method:'OPTIONS'})
  assert.equal(preflight.status,204)
  assert.equal(preflight.headers['access-control-allow-origin'],'*')
  assert.equal(preflight.headers['access-control-allow-credentials'],undefined)
  assert.equal(preflight.headers['access-control-allow-headers'],'Authorization, Content-Type')
  for (const origin of ['https://evil.example','http://evil.example','null.evil.example']) {
    const denied=await request('/public/assets',{headers:{origin}})
    assert.equal(denied.status,403)
    assert.equal(denied.headers['access-control-allow-origin'],undefined)
  }
  const disabled=relay({env:{...env,ALLOW_FILE_ORIGIN:'0'}})
  assert.equal((await disabled.request('/health',{headers})).status,403)
  assert.equal((await disabled.request('/health',{headers,method:'OPTIONS'})).status,403)
  assert.equal((await disabled.request('/health')).status,200)
  const unlock=()=>request('/teacher/unlock',{headers,body:JSON.stringify({code:currentTotp(standardSecret,now()).code})})
  assert.equal((await request('/teacher/state',{headers})).status,403)
  const result=await unlock()
  assert.equal(result.status,200)
  assert.equal((await unlock()).status,403)
  const command=authorization=>request('/teacher/command',{headers:{...headers,authorization},body:'{"type":"probe"}'})
  assert.equal((await command('Bearer invalid')).status,403)
  assert.equal((await command('Bearer '+result.data.token)).status,202)
})

test('单文件优先查询网关，禁用存储时仍能解锁，法官预取和补取只读签名且保留逻辑键',async t=>{
  const frame={phase:'night',fx:'night',game:'g'}
  const path=judgeClip(frame,true)
  assert.equal(path,'assets/audio/judge-night.wav')
  assert.equal(assetUrl(path),path)
  const url='https://memory.invalid/arena/static-assets/audio/judge-night.wav?q-sign-time=1%3B2&x=3'
  const assets={[path]:url,'assets/art/lake.webp':'https://memory.invalid/lake.webp',
    'assets/art/wolf.webp':'https://memory.invalid/wolf.webp?a=1&b=2'}
  const calls=[]
  t.mock.method(globalThis,'fetch',async (target,options)=>{
    calls.push({target,options})
    if (target===gatewayUrl+'/teacher/unlock') return Response.json({token:'测试票据',expiresAt:Date.now()+60000})
    if (target===gatewayUrl+'/public/assets') return Response.json({assets,expiresAt:Date.now()+43200000})
    if (target===url) return new Response(voice)
    return new Response(null,{status:404})
  })
  Object.defineProperty(globalThis,'sessionStorage',{configurable:true,get(){throw Error('禁用存储')}})
  globalThis.location=new URL('file:///board.html')
  t.after(()=>{
    delete globalThis.location
    delete globalThis.__ARENA_SINGLE_HTML__
    delete globalThis.sessionStorage
  })
  const detect=params=>detectCloud(new URLSearchParams(params))
  assert.equal((await detect({cloud:gatewayUrl})).gateway,gatewayUrl)
  assert.equal((await detect({cloud:gatewayUrl,s:'公开'})).spectator,true)
  assert.equal((await detect({boot:'忽略'})).gateway,'')
  globalThis.__ARENA_SINGLE_HTML__={gatewayUrl}
  delete globalThis.location
  assert.equal((await detect({cloud:'https://other.invalid'})).gateway,'https://other.invalid')
  const cloud=await detect()
  t.after(cloud.lock)
  assert.equal(cloud.gateway,gatewayUrl)
  assert.equal(await cloud.restore(),false)
  assert.equal(calls.length,0)
  await cloud.unlock('012345')
  assert.equal(cloud.unlocked,true)
  const {signal}=new AbortController()
  registerAssets((await cloud.loadAssets(signal)).assets)
  assert.equal(assetUrl(path),url)
  assert.equal(assetUrl('/voice/g/1-0.wav'),'/voice/g/1-0.wav')
  assert.match(watermark('狼人'),/crossorigin="anonymous" referrerpolicy="no-referrer" src="https:\/\/memory.invalid\/wolf.webp\?a=1&amp;b=2"/)
  assert.throws(()=>registerAssets({'assets/art/lake.webp':'file:///lake.webp'}),/直链无效/)
  const replay=new ReplayDirector({frames:[frame],audioUrls:{}})
  assert.equal(await replay.preload(signal),0)
  assert.equal(replay.audio.get(path).size,voice.length)
  replay.audio.clear()
  assert.equal((await replayAudio(replay,path,frame,false,signal)).size,voice.length)
  assert.deepEqual(calls.map(c=>c.target),[gatewayUrl+'/teacher/unlock',gatewayUrl+'/public/assets',url,url])
  for (const {options} of calls) {
    assert.equal(options.mode,'cors')
    assert.equal(options.credentials,'omit')
    assert.equal(options.redirect,'error')
    assert.equal(options.referrerPolicy,'no-referrer')
    assert.equal(options.headers?.Authorization,undefined)
    assert.equal(options.headers?.['X-Replay-Session'],undefined)
  }
  cloud.lock()
  assert.equal(cloud.unlocked,false)
  delete globalThis.__ARENA_SINGLE_HTML__
  assert.equal(assetUrl(path),path)
})

test('独立白板内联入口离线执行，首次缺索引后点击重试，全部原画按匿名跨域送入纹理',async t=>{
  const destination=join(await temporary(t),'白板.html')
  const {bytes}=await packSingleHtml({gatewayUrl,destination})
  const html=await readFile(destination,'utf8')
  assert.equal(bytes,Buffer.byteLength(html))
  assert.ok(bytes<1_000_000)
  assert.match(html,/全场赛后发言/)
  assert.match(html,/深度反思/)
  assert.ok(html.includes(await readFile(new URL('../../web/salt-lake.css',import.meta.url),'utf8')))
  assert.match(html,/加时重投/)
  assert.match(html,/初票分歧/)
  assert.doesNotMatch(html,/<link\b[^>]*stylesheet|<script\b[^>]*src=|type="module"|TEACHER_TOTP_SECRET|COS_SECRET_KEY|tests\/fixtures/)
  assert.equal(html.match(/var\(--lake-bg, url\(assets\/art\/lake.webp\)\)/g).length,2)
  assert.match(html,/:root\{--lake-bg:none\}/)
  assert.equal(html.match(/^modules\["[\w-]+\.js"\] =/gm).length,16)
  const scripts=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m=>new Script(m[1]))
  assert.equal(scripts.length,2)
  const {cos,request}=relay()
  const calls=[],textures=[],images=[],sizes=new Map(),nodes=new Map()
  const noop=()=>{}
  const gl=new Proxy({drawingBufferWidth:1920,drawingBufferHeight:1080,LINK_STATUS:1,ACTIVE_UNIFORMS:2,
    getShaderParameter:()=>true,getProgramParameter:(_,what)=>what===1,
    texImage2D(...args){if (args.length===6) textures.push(args.at(-1).url)}
  },{get:(obj,name)=>obj[name]??noop})
  function element(id) {
    if (nodes.has(id)) return nodes.get(id)
    const el={dataset:{},firstChild:{},children:[],events:{},parentElement:{querySelectorAll:()=>[]},
      style:{setProperty(k,v){this[k]=v},removeProperty:noop},classList:{add:noop,remove:noop,toggle:noop},
      replaceChildren(...children){this.children=children},addEventListener(name,fn){this.events[name]=fn},
      querySelector:element,querySelectorAll:()=>[],getContext:type=>type==='webgl2'?gl:{canvas:el,setTransform:noop},
      matches:()=>false,getAttribute:noop,setAttribute:noop,removeAttribute:noop,insertAdjacentHTML:noop,remove:noop,pause:noop}
    nodes.set(id,el)
    return el
  }
  const ctx=createContext({URL,URLSearchParams,AbortSignal,AbortController,performance,location:pathToFileURL(destination),
    innerWidth:1920,innerHeight:1080,devicePixelRatio:1,setInterval:noop,clearTimeout:noop,addEventListener:noop,
    requestAnimationFrame:noop,cancelAnimationFrame:noop,
    document:{documentElement:element('html'),querySelector:element,createElement:()=>element(Symbol()),addEventListener:noop},
    Image:class {
      set src(url) {
        images.push([url,this.crossOrigin,this.referrerPolicy])
        this.url=url
      }
      async decode() {
        const size=sizes.get(new URL(this.url).pathname.split('/').at(-1))
        this.naturalWidth=size.width
        this.naturalHeight=size.height
      }
    },
    async fetch(url,options) {
      calls.push({url,options})
      const target=new URL(url)
      if (target.origin===gatewayUrl) {
        const {data,status}=await request(target.pathname,{headers:{origin:'null'}})
        return Response.json(data,{status})
      }
      const manifest=await cos.getJson(target.pathname.slice(1))
      for (const item of manifest) sizes.set(item.file,item)
      return Response.json(manifest)
    }})
  ctx.window=ctx
  for (const key of ['sessionStorage','localStorage']) Object.defineProperty(ctx,key,{get(){throw Error('本机存储不可用')}})
  for (const script of scripts) await script.runInContext(ctx)
  // 通过白板实际点击处理器核对提交给 SVG 的选择器和多选状态。
  const sheet=element('#sheet'),pressed=new Set()
  const buttons=['vote','elect','knife','changed'].map(filter=>({
    dataset:{filter},getAttribute:noop,
    setAttribute(name,on){assert.equal(name,'aria-pressed');if(on) pressed.add(filter);else pressed.delete(filter)}
  }))
  let selector
  const arc={matches:value=>{selector=value;return true},classList:{toggle:noop}}
  sheet.querySelectorAll=key=>key==='[data-filter]'?buttons:key==='.flow'?[arc]:[]
  const tap=(key,expected,active)=>{
    sheet.onclick({target:{closest:s=>s==='button'?buttons.find(b=>b.dataset.filter===key):null}})
    assert.equal(selector,expected)
    assert.deepEqual(pressed,new Set(active))
  }
  tap('vote','.vote,.revote',['vote'])
  tap('elect','.vote,.revote,.elect',['vote','elect'])
  tap('vote','.elect',['elect'])
  tap('knife','.elect,.knife',['elect','knife'])
  tap('elect','.knife',['knife'])
  tap('knife',':not(.skill)',[])
  assert.equal(ctx.__ARENA_SINGLE_HTML__.gatewayUrl,gatewayUrl)
  const error=element('#art-error')
  assert.equal(error.hidden,false)
  assert.match(error.firstChild.textContent,/静态素材尚未同步/)
  assert.equal(images.length,0)
  const webRoot=join(process.cwd(),'web')
  assert.deepEqual(await syncStaticAssetsToCloud({cos,webRoot}),{uploaded:71,skipped:0})
  const bgm=JSON.parse(await readFile(join(webRoot,'assets/audio/bgm-manifest.json'),'utf8'))
  assert.equal(Object.keys(bgm.scenes).length,6)
  for (const [scene,{path,bytes}] of Object.entries(bgm.scenes)) {
    assert.equal(path,'assets/audio/bgm-'+scene+'.m4a')
    assert.equal(staticAssetKey(path),'static-'+path)
    const key='arena/static-'+path
    assert.equal((await cos.headObject(key)).contentType,'audio/mp4')
    assert.equal((await cos.getObject(key)).length,bytes)
  }
  element('#stage').events.click({target:{closest:()=>({dataset:{do:'retryArt'}})}})
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(error.hidden,true,error.firstChild.textContent)
  assert.match(element('html').style['--lake-bg'],/^url\("https:\/\/memory.invalid\/arena\/static-assets\/art\/lake.webp\?/)
  assert.equal(element('#lake').dataset.renderer,'webgl2')
  assert.equal(element('#seats').children.length,7)
  assert.equal(textures.length,48)
  assert.deepEqual(textures.sort(),images.map(([url])=>url).sort())
  for (const [url,crossOrigin,referrer] of images) {
    assert.match(url,/^https:\/\/memory.invalid\/arena\/static-assets\/(?:art|fx)\/[\w-]+\.webp\?.*expires=43200$/)
    assert.equal(crossOrigin,'anonymous')
    assert.equal(referrer,'no-referrer')
  }
  assert.deepEqual(calls.map(({url})=>new URL(url).pathname).sort(),[
    '/arena/static-assets/art/manifest.json','/arena/static-assets/fx/manifest.json','/public/assets','/public/assets','/public/state'])
  for (const {options} of calls) {
    assert.equal(options.mode,'cors')
    assert.equal(options.credentials,'omit')
    assert.equal(options.redirect,'error')
    assert.equal(options.referrerPolicy,'no-referrer')
  }
})

test('单文件打包隔离局部变量、转义闭合标签，依赖成环或脚本出错时保留原文件',async t=>{
  const dir=await temporary(t)
  for (const file of ['package.json','cloud/cos-v5.js','scripts/cloud-env.mjs','scripts/pack-single-html.mjs','web/index.html']) {
    await mkdir(join(dir,file,'..'),{recursive:true})
    await copyFile(new URL('../../'+file,import.meta.url),join(dir,file))
  }
  const packer=join(dir,'scripts/pack-single-html.mjs')
  const {packSingleHtml:pack}=await import(pathToFileURL(packer))
  const js=join(dir,'web/js')
  await mkdir(js)
  await writeFile(join(dir,'web/salt-lake.css'),'/* </STYLE> */')
  await writeFile(join(js,'main.js'),"import {value} from './dep.js'\nconst modules='</ScRiPt>'\nwindow.result=await value+modules")
  const dep=join(js,'dep.js')
  await writeFile(dep,"const modules='盐湖'\nexport const value=modules")
  const destination=join(dir,'dist/深渊圆桌-教室白板.html')
  await writeFile(join(dir,'.env.cloud.local'),'GATEWAY_URL="'+gatewayUrl+'"\n')
  execFileSync(process.execPath,['scripts/pack-single-html.mjs'],{cwd:dir,env:{}})
  const valid=await readFile(destination,'utf8')
  assert.ok(valid.includes('<\\/STYLE>') && valid.includes('<\\/ScRiPt>'))
  const ctx=createContext({window:{}})
  for (const [,script] of valid.matchAll(/<script>([\s\S]*?)<\/script>/g)) await new Script(script).runInContext(ctx)
  assert.equal(ctx.window.__ARENA_SINGLE_HTML__.gatewayUrl,gatewayUrl)
  assert.equal(ctx.window.result,'盐湖</ScRiPt>')
  await assert.rejects(pack({gatewayUrl:'https://user:password@evil.invalid'}),/网关地址/)
  await writeFile(dep,"import {value} from './main.js'\nexport {value}")
  await assert.rejects(pack({gatewayUrl}),/循环依赖/)
  await writeFile(dep,'export const value=(')
  await assert.rejects(pack({gatewayUrl}),SyntaxError)
  await writeFile(dep,'export const value=1\n//'+'图'.repeat(340000))
  await assert.rejects(pack({gatewayUrl}),/体积超限/)
  assert.equal(await readFile(destination,'utf8'),valid)
  assert.deepEqual(await readdir(join(dir,'dist')),['深渊圆桌-教室白板.html'])
})

test('静态演示站仅在无云网关且显式声明 demo 时开放离线全知轨，配置网关时仍强制老师动态码锁',async t=>{
  const game='demo-game-1'
  const offline={demo:true,directorGames:[game],replays:[{game}],series:[]}
  const dirPayload={meta:{game,status:'ended'},frames:[{game,seq:1,observer:{fx:'plot'}}],offlineUrls:{}}
  t.mock.method(globalThis,'fetch',async url=>{
    if (String(url).endsWith('/replays/'+game+'-director.json')) return Response.json(dirPayload)
    return new Response('',{status:404})
  })
  const staticDemo=createCloudTransport('',offline)
  assert.equal(staticDemo.demo,true)
  const loaded=await staticDemo.api('replays/'+game+'?view=director')
  assert.equal(loaded.frames[0].observer.fx,'plot')
  const withGateway=createCloudTransport(gatewayUrl,offline)
  assert.equal(withGateway.demo,false)
  await assert.rejects(withGateway.api('replays/'+game+'?view=director'),/解锁/)
})

test('模型换版和指定强刷穿透同时间戳的云清单与本地缓存，公开、导演原声各覆盖一次',async t=>{
  const root=await temporary(t), game='g', dir=join(root,game), cos=createMemoryCos()
  const replayStore=createReplayStore(root)
  const meta={game,createdAt:'2026-12-01',updatedAt:'2026-12-02',status:'ended',frames:{public:1,director:2},
    config:{},voiceStatus:'ready',voiceProgress:{skipped:2,total:2},voiceModel:'Ming-3.0',secret:'隐藏'}
  for (const voiceModel of ['/Users/name/model','https://host?token=密钥',{token:'私密'}]) {
    assert.ok(!('voiceModel' in publicMeta({...meta,voiceModel})))
  }
  await mkdir(join(dir,'audio'),{recursive:true})
  const files=['1-0.wav','d-1-0.wav']
  for (const file of files) await writeFile(join(dir,'audio',file),'原声')
  const keys=['arena/audio/g/1-0.m4a','arena/audio-director/g/d-1-0.m4a']
  const bin=join(root,'ffmpeg')
  await writeFile(bin,`#!/bin/sh
for out do :; done
cat "$0.version" > "$out"
echo "$out" >> "$0.calls"
`,{mode:0o755})
  const prev=process.env.FFMPEG_BIN
  t.after(()=>{if (prev) process.env.FFMPEG_BIN=prev;else delete process.env.FFMPEG_BIN})
  process.env.FFMPEG_BIN=bin
  await cos.putJson('arena/catalog/replays.json',[{game:'other',createdAt:'2026-11-30'}])
  const sync=forceAudio=>syncCatalogToCloud({cos,replayStore,onlyGame:game,forceAudio})
  let total=0
  async function replace(version,force=false) {
    const end={game,phase:'end',line:version,audio:'/voice/g/1-0.wav',cues:[[0,version]]}
    const night={game,phase:'night',observer:{audio:'/voice/g/d-1-0.wav'}}
    await writeFile(bin+'.version',version)
    await writeFile(join(dir,'meta.json'),JSON.stringify(meta))
    await writeFile(join(dir,'public-frames.json'),JSON.stringify([end]))
    await writeFile(join(dir,'director-frames.json'),JSON.stringify([night,end]))
    const stats=await sync(force)
    assert.equal(stats.uploaded,2)
    assert.equal(stats.skipped,0)
    for (const key of keys) assert.equal((await cos.getObject(key)).toString(),version)
    for (const view of ['public','director']) {
      assert.equal((await cos.getJson('arena/replays/g/'+view+'.json')).at(-1).line,version)
    }
    const manifest=await cos.getJson('arena/replays/g/manifest.json')
    const local=meta.voiceModel.startsWith('/')
    if (local) assert.match(manifest.meta.voiceModel,/^local-[0-9a-f]{64}$/)
    else assert.equal(manifest.meta.voiceModel,meta.voiceModel)
    assert.doesNotMatch(JSON.stringify(manifest),/secret|voiceProgress|隐藏|Users/)
    const catalog=await cos.getJson('arena/catalog/replays.json')
    assert.equal(catalog[0].voiceModel,local?undefined:meta.voiceModel)
    assert.equal(catalog[1].game,'other')
    assert.deepEqual(await cos.getJson('arena/catalog/series.json'),[])
    const again=await sync()
    assert.equal(again.uploaded,0)
    assert.equal(again.skipped,2)
    total+=2
    assert.equal((await readFile(bin+'.calls','utf8')).trim().split('\n').length,total)
  }
  await replace('旧音')
  meta.voiceModel=defaultModel
  await replace('换版后续跑全跳过')
  await replace('同版强刷',true)
  meta.updatedAt='2026-12-03'
  meta.voiceProgress.skipped=1
  await replace('同版有新合成')
  await cos.deleteObject('arena/replays/g/manifest.json')
  await replace('缺清单强刷',true)
  meta.voiceProgress.skipped=2
  meta.voiceModel='/Users/name/model'
  await replace('本机模型')
  meta.voiceModel='/Users/name/new-model'
  await replace('本机模型换版')
})

test('批量处理按赛程优先、独立局倒序去重，排除残局并支持指定范围、强刷与只读预演',async t=>{
  const root=await temporary(t),store=createReplayStore(root),seriesStore=createSeriesStore(store)
  const ids=['12models-grand-brawl-10games','gpt9-hy41-evolution-10games','gpt9-evolution-10games']
  const rows=['old','first','second','hy','gpt','new','archived','stopped','rejected'].map((game,i)=>({
    game,createdAt:'2026-12-0'+(i+1),config:{},frames:{},status:'ended'
  }))
  rows[1].voiceModel=defaultModel
  rows[1].voiceStatus='ready'
  rows[6].classification='archived'
  rows[7].status='stopped'
  rows[8].auditVersion=1
  for (const row of rows) {
    await mkdir(join(root,row.game))
    await writeFile(join(root,row.game,'meta.json'),JSON.stringify(row))
  }
  const schedules=[['first','archived','second'],['hy','second','stopped'],['gpt','hy']]
  for (const [i,id] of ids.entries()) {
    await seriesStore.saveSeries({id,gameIds:schedules[i],title:'赛程',createdAt:rows[i].createdAt})
  }
  const options={store,seriesStore,targetModel:defaultModel}
  const plan=await planRevoice(options)
  assert.deepEqual(plan.map(r=>r.game),['first','second','hy','gpt','new','old'])
  assert.equal(plan[0].skip,true)
  const selected=await planRevoice({...options,...parseOptions(['--series',ids[1],'--series',ids[0],
    '--game','new','--game','first','--force-all'])})
  assert.deepEqual(selected.map(r=>r.game),['hy','second','first','new'])
  assert.ok(selected.every(r=>r.force))
  const before=await readdir(root,{recursive:true})
  const logs=[]
  const {jobs}=await runRevoiceBatch({...options,...parseOptions(['--dry-run','--all-publishable'])},
    {createClient:()=>assert.fail('预演启动了语音服务'),log:line=>logs.push(line)})
  assert.deepEqual(jobs,plan)
  assert.deepEqual(logs,plan.map(({game},i)=>'['+(i+1)+'/6] '+game))
  assert.deepEqual(await readdir(root,{recursive:true}),before)
  const output=execFileSync(process.execPath,['scripts/revoice-all-cloud.mjs','--dry-run','--no-cloud'],{
    env:{...process.env,WEREWOLF_REPLAY_ROOT:root,WEREWOLF_TTS_MODEL:defaultModel},encoding:'utf8'})
  assert.doesNotMatch(output,/first|archived|stopped/)
  assert.match(output,/\[1\/5\] second 全量重配/)
  // 两局都没有轨道，应逐局失败并在最后返回非零状态，无需启动模型。
  assert.throws(()=>execFileSync(process.execPath,['scripts/revoice-all-cloud.mjs','--no-cloud',
    '--game','old','--game','new'],{env:{...process.env,WEREWOLF_REPLAY_ROOT:root,
      WEREWOLF_TTS_DISABLED:'1'},encoding:'utf8'}),error=>{
    assert.equal(error.status,1)
    assert.match(error.stdout,/\[1\/2\] old .*失败[\s\S]*\[2\/2\] new .*失败[\s\S]*失败原因/)
    return true
  })
})

test('批处理常驻单个客户端，断点续接后即时推云，合成或上传失败仍完成后续局和汇总',async t=>{
  const root=await temporary(t),cos=createMemoryCos(),events=[]
  const partial={voiceStatus:'partial',voiceProgress:{force:true}}
  const rows=[{game:'ready',voiceModel:defaultModel,voiceStatus:'ready'},
    {game:'resume',...partial,voiceModel:defaultModel},{game:'broken',...partial},
    {game:'offline',...partial,voiceModel:'Ming-3.0'},{game:'last',voiceModel:'Ming-3.0',voiceStatus:'ready'}]
  const store={root,listReplays:async()=>rows.map(row=>({...row,status:'ended'}))}
  const client={stop:async()=>events.push('关闭')}
  const seriesStore={listSeries:async()=>[]}
  const options={store,seriesStore,cos,targetModel:defaultModel,games:rows.map(r=>r.game),
    modelMemory:{listAllMemory:()=>({测试:'汇总'})}}
  const batch=await runRevoiceBatch(options,{
    createClient(path){assert.equal(path,root);events.push('启动');return client},
    async backfill(game,opts) {
      assert.equal(opts.ttsClient,client)
      assert.equal(opts.store,store)
      events.push([game,opts.force])
      opts.onProgress({completed:1,total:2})
      if (game==='broken') throw Error('合成失败')
      return {meta:{game,status:'ended'},elapsed:2,seconds:4,rtf:.5}
    },
    async sync({onlyGame,forceAudio,replayStore,cos:bucket,seriesStore:series}) {
      assert.equal(bucket,cos)
      assert.equal(series,seriesStore)
      assert.equal(replayStore,store)
      events.push(['推云',onlyGame,forceAudio])
      if (onlyGame==='offline') throw Error('上传失败')
      return {games:1,uploaded:forceAudio?2:0}
    },
    log:()=>{}
  })
  assert.deepEqual(events,['启动',['推云','ready',false],['resume',false],['推云','resume',true],
    ['broken',false],['offline',true],['推云','offline',true],['last',true],['推云','last',true],'关闭'])
  assert.deepEqual(batch.failures.map(r=>r.game),['broken','offline'])
  assert.match(batch.failures[0].error,/合成失败/)
  assert.match(batch.failures[1].error,/上传失败/)
  assert.equal(batch.results.at(-1).uploaded,2)
  assert.deepEqual(await cos.getJson('arena/private/memory.json'),{测试:'汇总'})
  assert.deepEqual(await cos.getJson('arena/catalog/series.json'),[])
})
