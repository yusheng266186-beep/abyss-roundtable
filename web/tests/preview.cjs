// 沙盒禁止监听端口。用本机浏览器的请求路由提供未改写的静态文件与裁判快照。
const withPage=require(process.env.AGENT_BROWSER || '/Volumes/TiPlus7100/AppData/agent-browser')
const path=require('node:path')
const assert=require('node:assert/strict')

withPage(async page=>{
  const {scenes,highlight}=await import('../js/mock-director.js')
  const errors=[]
  page.setDefaultTimeout(6000)
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{if(m.type()==='error') errors.push(m.text())})
  await page.setViewportSize({width:1920,height:1080})
  const base='http://salt.test/'
  let submitted
  const turn=highlight(22).frame
  await page.route(base+'**',route=>{
    const req=route.request(),pathname=new URL(req.url()).pathname
    if(pathname==='/game/events') {
      if(req.method()==='POST') {
        submitted=req.postDataJSON()
        return route.fulfill({status:204})
      }
      return route.fulfill({contentType:'text/event-stream',body:'data: '+JSON.stringify(turn)+'\n\n'})
    }
    const file=path.resolve(__dirname,'..','.'+(pathname==='/'?'/index.html':pathname))
    return route.fulfill({path:file})
  })
  const el=s=>page.locator(s)
  const click=s=>el(s).first().click()
  const control=key=>click('[data-do="'+key+'"]')
  const seat=id=>click('#seats [data-id="'+id+'"]')
  const txt=s=>el(s).innerText()
  const scene=async i=>{await control('scenes');await click('[data-scene="'+i+'"]')}
  const effect=()=>el('#stage').getAttribute('data-fx')
  const check=()=>assert.deepEqual(errors,[])
  await page.goto(base)
  await el('.seat.speaking').waitFor()
  assert.equal(await el('#lake').getAttribute('data-renderer'),'webgl2')
  assert.equal(await el('.seat').count(),7)
  assert.match(await txt('#below'),/他全说中了/)
  if (process.argv.includes('--full')) {
    await control('auto')
    const sample=await page.evaluate(async()=>{
      const lake=document.querySelector('#lake'),gl=lake.getContext('webgl2')
      const ext=gl.getExtension('WEBGL_debug_renderer_info')
      const renderer=ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):'未知'
      const steps=[],stage=document.querySelector('#stage')
      window.effects=[]
      new MutationObserver(()=>window.effects.push(stage.dataset.fx)).observe(stage,{attributes:true,attributeFilter:['data-fx']})
      await new Promise(resolve=>{
        function frame(t) {
          steps.push(t)
          if(t-steps[0]<6200) requestAnimationFrame(frame)
          else resolve()
        }
        requestAnimationFrame(frame)
      })
      const steady=steps.filter(t=>t-steps[0]>3200)
      return {renderer,width:lake.width,height:lake.height,fps:Math.round((steady.length-1)*10000/(steady.at(-1)-steady[0]))/10}
    })
    console.log('开屏稳定后三秒采样',sample)
    await page.waitForFunction(()=>document.querySelector('.declaration h2')?.textContent==='好人胜',null,{timeout:120000})
    const log=await page.evaluate(()=>window.effects)
    assert.ok(log.includes('reveal') && log.includes('dawn') && log.includes('poison'))
    console.log('通过  默认开屏自动演播至好人胜',log.join(' → '))
    await page.goto(base)
    await el('.seat.speaking').waitFor()
  }
  await el('[data-id="3"]').hover()
  const water=await page.screenshot({clip:{x:300,y:562,width:450,height:235}})
  await page.waitForTimeout(380)
  assert.ok(!water.equals(await page.screenshot({clip:{x:300,y:562,width:450,height:235}})))
  await seat(3)
  assert.match(await txt('#sheet'),/狼人/)
  assert.match(await txt('#sheet'),/历轮投票与收票/)
  await control('view')
  assert.equal(await txt('#below'),'')
  await seat(3)
  assert.doesNotMatch(await txt('#sheet'),/心声轨迹|他全说中了/)
  await control('log')
  await click('[data-tab="1"]')
  assert.equal(await el('table').count(),2)
  await click('[data-tab="2"]')
  assert.doesNotMatch(await txt('#sheet'),/解药已用/)
  await control('view')
  await control('fold')
  assert.ok(await el('#bar').isHidden())
  await click('#unfold')
  await control('full')
  await page.waitForFunction(()=>!!document.fullscreenElement)
  await control('full')
  await page.waitForFunction(()=>!document.fullscreenElement)
  await control('back')
  assert.equal(await effect(),'reveal')
  await control('next')
  assert.equal(await effect(),'speech')
  check()
  console.log('通过  1920×1080 WebGL2 镜面变化、档案、盲猜、历轮矩阵、道具隔离、折叠、全屏、前后步进')
  const seen=[]
  for (let i=0;i<scenes.length;i++) {
    await scene(i)
    const f=highlight(i).frame
    assert.equal(await effect(),f.observer?.fx || f.fx || f.phase,scenes[i][0])
    await page.waitForTimeout(i===6?1300:i===4?1170:480)
    check()
    seen.push(scenes[i][0])
    if (i===2) {
      await control('view')
      assert.equal(await effect(),'night')
      assert.equal(await el('.seat.speaking').count(),0)
      assert.doesNotMatch(await txt('#stage'),/狼队|刀票|刀落|仅导演/)
      await control('next')
      assert.equal(await effect(),'dawn')
      await control('view')
    }
    if (i===10) {
      await page.waitForFunction(()=>document.querySelector('#voice').currentTime>=2.1 && document.querySelector('#surface').innerText.includes('女巫'))
      assert.match(await txt('#surface'),/女巫/)
      await control('mute')
      assert.equal(await el('#voice').evaluate(v=>v.muted),true)
      await control('mute')
    }
    if (i===19) assert.match(await txt('#scores'),/2号改投3号/)
    if (i===22) {
      assert.equal(await el('.seat.legal').count(),6)
      await seat(5)
      assert.match(await txt('#error'),/守5号/)
      await control('view')
      assert.equal(await el('.seat.legal').count(),0)
      assert.ok(await el('#human').isHidden())
      assert.doesNotMatch(await txt('#stage'),/守卫|上夜已守/)
      await control('view')
      await seat(4)
      for (let k=1;k<=2;k++) {
        await control('send')
        assert.ok((await txt('#error')).includes('第 '+k+' 次退回'))
      }
      await control('send')
      assert.match(await txt('#notice'),/空守/)
    }
    if(i===23) {
      assert.equal(await el('.seat').count(),12)
      await seat(12)
      assert.match(await txt('#sheet h2'),/12 号/)
      await control('close')
    }
    if (i>=24) {
      assert.equal(await el('.role').count(),f.config.n)
      assert.match(await txt('#report'),/逐夜行动与实际死因/)
      assert.equal(await txt('.declaration h2'),f.result)
    }
  }
  console.log('通过  '+seen.length+' 个场景逐一点击、语音翻句、静音、改票、真人点选与三次纠错、三种终局')
  await page.waitForFunction(()=>Number(getComputedStyle(document.querySelector('#report')).opacity)>.95)
  await control('restart')
  assert.equal(await effect(),'night')
  await page.waitForFunction(()=>document.querySelector('#stage').dataset.fx==='plot')
  await control('auto')
  await page.waitForTimeout(3500)
  assert.equal(await effect(),'plot')
  await control('setup')
  await click('[data-key="n"][data-value="12"]')
  await click('[data-key="gods"][data-value="预言家"]')
  assert.ok(await el('[data-do="start"]').isDisabled())
  await click('[data-key="n"][data-value="8"]')
  await click('[data-key="sheriff"]')
  await click('[data-key="focus"]')
  await control('start')
  await seat(5)
  await click('[data-join="5"]')
  await control('view')
  await seat(5)
  assert.match(await txt('#sheet'),/仅本席可见/)
  await control('close')
  await control('next')
  await control('next')
  check()
  console.log('通过  终局画卷、原局重演、自动推进与暂停、板子校验、接管与本席私屏')
  await page.goto(base+'?stream=/game/events')
  await el('.seat').first().waitFor()
  assert.ok(await el('#human').isHidden())
  await control('view')
  await seat(5)
  await control('send')
  await page.waitForTimeout(250)
  assert.deepEqual(submitted.choice,{action:'守',target:5})
  assert.equal(submitted.turn,turn.seat.turn.id)
  assert.equal(submitted.v,2)
  check()
  console.log('通过  同源模拟 EventSource 与 POST，浏览器控制台错误 0，页面异常 0')
}).catch(e=>{console.error(e);process.exitCode=1})
