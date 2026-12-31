// 沙盒浏览器回归。只在测试进程里路由正式静态资源、注入裁判流与播放拒绝，生产页不加载夹具。
// 在仓库根目录用 node web/tests/preview.cjs 运行。AGENT_BROWSER 指向本机提供页面的无头浏览器助手。
const withPage=require(process.env.AGENT_BROWSER || 'agent-browser')
const path=require('node:path')
const assert=require('node:assert/strict')

withPage(async page=>{
  const {Director,highlight}=await import('../../tests/fixtures/mock-director.js')
  const {project}=await import('../js/protocol.js')
  const base='http://127.0.0.1:3900/'
  const errors=[],posts=[],audio=[],adminCalls=[]
  const privateFrame=new Director('classic',undefined,3).frames.at(-1)
  const live={...highlight(2).frame,game:'one'}
  const {observer,reflectionSeat,reflectionRole,...shared}=project(live)
  const recorded={...live,config:{...live.config,self:'仅首夜'},observer:{...live.observer,audio:'/voice/one/d-2-0.wav',cues:[[0,'夜行']]}}
  const archive={game:'one',createdAt:Date.now(),config:live.config,status:'stopped',frames:{director:2,public:1},audioCount:2}
  const statement={...shared,seq:live.seq+1,phase:'speak',speaker:2,title:'公开发言',fx:'speech',line:'过',audio:'/voice/one/3-2.wav',cues:[[0,'过。']]}
  const delayed=Promise.withResolvers()
  let loadingPublic=false
  const links={director:'/game/events?s=director',public:'/game/events?s=public'}
  let state={status:'idle',links:{}},brokenArt=true,deny=false
  const running=()=>({status:'running',links,game:live.game,pace:{speed:1,paused:false,mode:'manual'}})
  page.setDefaultTimeout(10000)
  page.on('pageerror',e=>{errors.push(e.message);console.error(e)})
  await page.setViewportSize({width:1920,height:1080})
  await page.context().addInitScript(()=>{
    globalThis.EventSource=class extends EventTarget {
      static CLOSED=2
      constructor(url) {super();this.url=url;window.sources??=[];window.sources.push(this)}
      close() {this.readyState=2}
    }
    const play=HTMLMediaElement.prototype.play
    HTMLMediaElement.prototype.play=function(){
      if (window.blockPlayback) return Promise.reject(new DOMException('需要点击','NotAllowedError'))
      return play.call(this)
    }
  })
  await page.context().route(base+'**',async route=>{
    const req=route.request(),url=new URL(req.url()),name=url.pathname
    const json=body=>route.fulfill({json:body})
    if (name==='/cloud-config.json') return json({})
    if (name==='/api/series') return json([])
    if (name==='/api/auth/bootstrap') return json({csrfToken:'only-this-tab'})
    if (name.startsWith('/api/')) {
      adminCalls.push(req.headers()['x-admin-session'])
      if (deny) return route.fulfill({status:403,json:{error:'凭证失效'}})
      if (name==='/api/state') return json(state)
      if (name==='/api/games') {
        posts.push(req.postDataJSON())
        state=running()
        return json(state)
      }
      if (name==='/api/director/control') {
        posts.push(req.postDataJSON())
        state={...state,status:'stopped',links:{}}
        return json(state)
      }
      if (name==='/api/replays') return json([archive])
      if (name==='/api/replays/one') {
        if (url.searchParams.get('view')==='director') return route.fulfill({
          headers:{'X-Replay-Session':'authorized'},json:{frames:[recorded,{...statement,observer:{identities:live.observer.identities}}]}})
        loadingPublic=true
        await delayed.promise
        return json({frames:[statement]})
      }
      if (name==='/api/health') return json({cli:Object.fromEntries(['codex','agy','codebuddy','doubao'].map(k=>[k,{}])),tts:{}})
    }
    if (name==='/game/events') {
      posts.push(req.postDataJSON())
      if (rejectOnce) {rejectOnce=false;return route.fulfill({status:503})}
      return route.fulfill({status:204})
    }
    if (name.endsWith('.wav')) {
      audio.push(url.pathname+url.search)
      if (name.includes('d-2-0') && !url.search) assert.equal(req.headers()['x-replay-session'],'authorized')
      if (name.endsWith('missing.wav')) return route.fulfill({status:404})
      return route.fulfill({path:path.resolve(__dirname,'../assets/audio/judge-night.wav')})
    }
    if (brokenArt && name==='/assets/art/manifest.json') return route.fulfill({status:503})
    return route.fulfill({path:path.resolve(__dirname,'..','.'+(name==='/'?'/index.html':name))})
  })
  let rejectOnce=false
  const el=s=>page.locator(s)
  const click=s=>el(s).first().click()
  const press=key=>page.keyboard.press(key)
  const emit=frame=>page.evaluate(f=>window.sources.at(-1).onmessage({data:JSON.stringify(f)}),frame)
  const pace=(speed,paused)=>page.evaluate(data=>window.sources.at(-1).dispatchEvent(new MessageEvent('pace',{data:JSON.stringify(data)})),{speed,paused})
  const ready=()=>el('#lake[data-renderer]').waitFor()
  const checkTitles=async selector=>{
    for (const [width,height] of [[1280,720],[1920,1080]]) {
      await page.setViewportSize({width,height})
      const sizes=await el(selector).evaluateAll(nodes=>nodes.filter(n=>n.getClientRects().length).map(n=>{
        const s=getComputedStyle(n)
        const range=document.createRange()
        const text=[...n.childNodes].filter(node=>node.nodeType===3 && node.textContent.trim())
        const wrapped=text.some(node=>{
          range.selectNodeContents(node)
          return range.getClientRects().length>1
        })
        return [n.textContent,s.fontFamily,s.fontWeight,wrapped,n.scrollWidth-n.clientWidth]
      }))
      assert.ok(sizes.length,selector)
      for (const [title,family,weight,wrapped,excess] of sizes) {
        assert.match(family,/Songti SC/,title)
        assert.equal(weight,'400',title)
        assert.ok(!wrapped && excess<=1,width+' 像素下标题换行或横溢：'+title)
      }
    }
  }
  const empty=async()=>{
    assert.equal(await el('#stage.idle').count(),1)
    for (const id of ['surface','below','sheet','report','human','chapter','curtain']) assert.equal(await el('#'+id).textContent(),'',id)
    assert.equal(await el('#voice').getAttribute('src'),null)
  }
  await page.goto(base+'?debug=1')
  await el('#art-error').waitFor()
  brokenArt=false
  await click('[data-do=retryArt]')
  await ready()
  await empty()
  await press('d')
  await press('Tab')
  assert.equal(await el('#sheet').isVisible(),false)
  assert.equal(await el('#seats button').count(),7)
  assert.equal(adminCalls.length+audio.length,0)
  await click('#idle [data-do=live]')
  assert.equal(await el('[role=tab]').count(),2)
  assert.match(await el('#hall-body').textContent(),/未获导演授权/)
  await click('#sheet [data-do=close]')
  await page.goto(base+'?boot=once')
  await ready()
  await page.reload()
  await ready()
  await empty()
  assert.ok(adminCalls.length>=2 && adminCalls.every(h=>h==='only-this-tab'))
  const beforeTabs=adminCalls.length
  for (const url of [base,base+'?s=student']) {
    const opening=page.context().waitForEvent('page',{timeout:10000})
    await page.evaluate(url=>{window.open(url,'_blank','noopener,noreferrer')},url)
    const other=await opening
    await other.locator('#lake[data-renderer]').waitFor()
    assert.equal(await other.evaluate(()=>sessionStorage.length),0)
    await other.close()
  }
  assert.equal(adminCalls.length,beforeTabs)
  assert.equal(await page.evaluate(()=>sessionStorage.length),1)
  await page.setViewportSize({width:3840,height:2160})
  await page.waitForFunction(()=>document.querySelector('#lake').width===3840 && document.querySelector('#lake').height===2160)
  assert.equal(await el('#seats button').count(),7)
  await page.setViewportSize({width:1920,height:1080})
  await click('#idle [data-do=setup]')
  await click('.rule-preview summary')
  await checkTitles('.sheet-title h2,.tabs button,.rule-preview summary,.museum header,.ruleset .row strong,#balance strong,.cast-title strong')
  await click('.rule-preview summary')
  await click('#tab-live')
  await checkTitles('#sheet h3,.memory-library summary')
  await click('#tab-setup')
  const random='[data-value=random]'
  await click(random)
  assert.equal(await el(random).getAttribute('aria-pressed'),'true')
  await click(random)
  assert.equal(await el(random).getAttribute('aria-pressed'),'false')
  assert.doesNotMatch(await el('#chapter').textContent(),/第.*天/)
  await click('[data-do=launch]')
  await page.waitForFunction(()=>window.sources?.length)
  assert.equal(posts.at(-1).human,0)
  await click('#bar [data-do=settings]')
  await el('#popover').waitFor()
  await checkTitles('#popover h3,#bar button')
  await click('#bar [data-do=settings]')
  await page.evaluate(()=>window.sources[0].onopen())
  await click('#bar [data-do=setup]')
  await emit(recorded)
  await click('#sheet [data-do=close]')
  await page.waitForFunction(()=>document.querySelector('#voice').src.startsWith('blob:'))
  assert.ok(audio.includes('/voice/one/d-2-0.wav?s=director'))
  assert.ok(await el('#below').textContent())
  await click('#bar [data-do=view]')
  assert.equal(await el('#below').textContent(),'')
  assert.equal(await el('#voice').getAttribute('src'),null)
  await click('#bar [data-do=view]')
  await click('#script')
  await click('[data-do=terminate]')
  await click('[data-do=terminate]')
  await page.waitForFunction(()=>document.querySelector('#stage.idle') && document.querySelector('#connection').hidden)
  await empty()
  await emit({...live,seq:live.seq+1})
  await empty()
  await click('#idle [data-do=live]')
  await click('[data-watch=director]')
  await el('#dock .track input').waitFor()
  assert.ok(await el('#below').textContent())
  const requests=audio.length
  await click('#bar [data-do=next]')
  await page.waitForFunction(()=>document.querySelector('#voice').src.startsWith('blob:'))
  assert.equal(await el('#surface .transcript').textContent(),'过')
  await click('#bar [data-do=back]')
  assert.equal(audio.length,requests)
  await click('#bar [data-do=setup]')
  assert.equal(await el('[data-key=self][aria-pressed=true]').textContent(),'全程')
  await click('#tab-live')
  await click('[data-watch=public]')
  await page.waitForFunction(()=>document.querySelector('#connection').textContent.includes('载入录像'))
  await empty()
  await click('#connection [data-do=idle]')
  delayed.resolve()
  assert.ok(loadingPublic)
  await empty()
  deny=true
  await click('#idle [data-do=live]')
  await page.waitForFunction(()=>document.querySelector('#connection').textContent.includes('授权已失效'))
  assert.equal(await page.evaluate(()=>sessionStorage.length),0)
  await empty()
  const count=adminCalls.length
  await page.goto(base+'?s=student')
  await ready()
  await page.evaluate(()=>{window.sources[0].onopen();window.blockPlayback=true})
  const line='**裁判**原文。\n\n依次核对每一个字。'.repeat(5)
  const speaking={...shared,phase:'speak',fx:'speech',title:'公开发言',speaker:2,line,seq:1,audio:'/voice/one/1-2.wav',cues:[[0,'裁判原文。'],[2,'依次核对']]}
  await emit(speaking)
  await el('#unlock').waitFor()
  assert.equal(await el('.transcript').textContent(),line)
  await page.evaluate(()=>{window.blockPlayback=false})
  await click('#unlock')
  await page.waitForFunction(()=>!document.querySelector('#voice').paused)
  await pace(2,true)
  await click('#surface [data-speech-mode=roll]')
  await click('#surface [data-do=transcript]')
  assert.ok(await page.evaluate(()=>document.querySelector('#voice').paused))
  await pace(.5,false)
  await click('#surface [data-do=transcript]')
  await page.waitForFunction(()=>!document.querySelector('#voice').paused && document.querySelector('#voice').playbackRate===.5)
  await emit({...speaking,seq:2,audio:'/voice/one/missing.wav'})
  await page.waitForFunction(()=>document.querySelector('#notice').textContent.includes('原文'))
  assert.equal(await el('.transcript').textContent(),line)
  await page.evaluate(()=>{const s=window.sources[0];s.readyState=2;s.onerror()})
  await empty()
  await page.setViewportSize({width:390,height:844})
  await page.goto(base+'?s=private')
  await ready()
  await emit(privateFrame)
  await click('#bar [data-do=view]')
  await el('#human textarea').fill('这份发言还没定案。')
  await el('#note').fill('只给自己看')
  await click('#bar [data-do=view]')
  assert.equal(await el('#human').textContent(),'')
  await click('#bar [data-do=view]')
  await el('#human textarea').waitFor()
  await page.waitForFunction(()=>getComputedStyle(document.querySelector('#human')).opacity==='1')
  assert.ok(await el('#human').isVisible())
  assert.ok(await el('#human button').evaluateAll(bs=>bs.every(b=>b.offsetHeight>=44 && parseFloat(getComputedStyle(b).fontSize)>=15)))
  const check=async()=>{
    assert.equal(await el('#human textarea').inputValue(),'这份发言还没定案。')
    assert.equal(await el('#note').inputValue(),'只给自己看')
  }
  await check()
  rejectOnce=true
  await click('#human .submit')
  await page.waitForFunction(()=>document.querySelector('#human .submit').textContent==='重新提交')
  await click('#human .submit')
  await page.waitForFunction(()=>document.querySelector('#human .submit').textContent.includes('已送达'))
  assert.ok(posts.at(-1).submissionId)
  assert.equal(posts.at(-1).submissionId,posts.at(-2).submissionId)
  for (const attempts of [1,2]) {
    const seat={...privateFrame.seat,turn:{...privateFrame.seat.turn,error:'请修正',attempts}}
    await emit({...privateFrame,seq:privateFrame.seq+attempts,seat})
    await check()
    await click('#human .submit')
    await page.waitForFunction(()=>document.querySelector('#human .submit').textContent.includes('已送达'))
    assert.notEqual(posts.at(-1).submissionId,posts.at(-2).submissionId)
  }
  await emit({...privateFrame,seq:privateFrame.seq+3,seat:{...privateFrame.seat,turn:null}})
  assert.equal(await el('#human').textContent(),'')
  assert.match(await el('#notice').textContent(),/已锁定/)
  await page.evaluate(()=>window.sources[0].dispatchEvent(new MessageEvent('closed',{data:'{}'})))
  await empty()
  assert.equal(adminCalls.length,count)
  assert.deepEqual(errors,[])
  console.log('浏览器回归通过 · 待机与授权、素材重试、真实大厅、4K 画布、录像切轨、隔离切换、语音与节奏、手机私屏')
}).catch(error=>{console.error(error);process.exitCode=1})
