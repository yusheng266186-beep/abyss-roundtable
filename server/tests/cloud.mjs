import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash, createHmac, randomUUID } from 'node:crypto'
import { Readable } from 'node:stream'
import { execFileSync } from 'node:child_process'
import { copyFile, mkdir, mkdtemp, readFile, readdir, rm, stat, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createCosClient, createMemoryCos } from '../../cloud/cos-v5.js'
import { base32Decode, generateTotpSecret, currentTotp, totpCode, totpUri, matchingTotpCounter,
  TOTP_STEP_MS, TOTP_VALIDITY_MS, TOTP_REPLAY_TTL_MS } from '../../cloud/totp.js'
import { settings } from '../../scripts/cloud-env.mjs'
import { createCloudGateway } from '../../cloud/scf-gateway/index.js'
import { createCloudBridge, syncCatalogToCloud, transcodeAudioToM4a } from '../cloud-bridge.js'
import { createApp } from '../index.js'
import { GPT_MODELS, preset, project } from '../../web/js/protocol.js'
import { createCloudTransport, detectCloud } from '../../web/js/cloud-transport.js'
import { mappedAudio, ReplayDirector } from '../../web/js/replay-director.js'
import { replayAudio } from '../../web/js/replay-transport.js'
import { hall, livePanel, cloudSession, setupPanel, replayCards, seriesPanel } from '../../web/js/panels.js'
import { deploy, gatewayZip, tc3 } from '../../scripts/deploy-cloud.mjs'
import { packWhiteboard } from '../../scripts/pack-whiteboard.mjs'

const origin = 'http://127.0.0.1:4831'
const gatewayUrl = 'https://gateway.invalid'
const standardSecret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'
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
  for (const path of ['session','state','live/poll?game=g','command/1','replays/g?view=director']) {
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
  await cos.putJson('arena/catalog/series/old.json',{leaderboard:[{lesson:'本机其他局的经验',powerScore:81}]})
  assert.deepEqual((await send('/public/series/old')).data.leaderboard,[{lesson:'',powerScore:81}])
  for (const cmd of [{type:'delete'},{type:'control',action:'speed',speed:99},{type:'control',action:'takeover'},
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

async function invoke(id,{userPrompt,jsonSchema}) {
  if (jsonSchema.properties.lessons) return {data:{speech:'复盘结束。',voice_emotion:'中性',lessons:['核对票型']}}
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
    await run({type:'start',config:preset(5),human:3,voice:i===9,memory:false,pace:i===9?'manual':'auto'})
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
  assert.deepEqual(JSON.parse(await readFile(join(offline,'series/ten.json'))),detail)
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
  config={gatewayUrl}
  const cloud=await detectCloud(new URLSearchParams())
  await cloud.unlock(currentTotp(keys.teacherTotpSecret).code)
  t.after(cloud.lock)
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
  await deploy(env,false,async (url,options)=>{
    const action=options.headers['X-TC-Action']
    if (!action) {
      if (options.method==='HEAD') return new Response(null,{status:404})
      if (url.includes('?cors')) {
        assert.match(options.body,/<AllowedMethod>HEAD/)
        assert.doesNotMatch(options.body,/PUT|DELETE|POST/)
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
  const {serve}=await import(pathToFileURL(join(dir,'serve.mjs')))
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
  await t.test('白板单段读取支持定长、开放结尾和后缀范围，越界与多段返回 416',async()=>{
    for (const file of ['offline-media/audio/g/p-12.m4a','assets/audio/judge-night.wav','index.html']) {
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
