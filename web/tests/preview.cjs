// 沙盒禁止监听端口。用本机浏览器的请求路由提供未改写的静态文件与裁判快照。
const withPage=require(process.env.AGENT_BROWSER || '/Volumes/TiPlus7100/AppData/agent-browser')
const path=require('node:path')
const assert=require('node:assert/strict')

withPage(async page=>{
  const {scenes,highlight,Director}=await import('../js/mock-director.js')
  const {layout}=await import('../js/stage.js')
  const manifest=require('../assets/art/manifest.json')
  const fxManifest=require('../assets/fx/manifest.json')
  const fxFiles=fxManifest.map(a=>a.file.slice(0,-5)).sort()
  const viewports=[[393,852],[1024,1024],[1280,720],[1440,900],[2520,1080],[2560,1600],[3840,2160],[1920,1080]]
  const errors=[]
  const voices=[]
  page.setDefaultTimeout(6000)
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{if(m.type()==='error') errors.push(m.text())})
  await page.setViewportSize({width:1920,height:1080})
  // 从上传的图片追踪实际绘制的纹理，避免把透明度归零误判成停止绘制。
  await page.addInitScript(()=>{
    const native='select,input[type=number]'
    window.nativeControls=[]
    new MutationObserver(records=>{
      for (const r of records) for (const n of r.addedNodes) {
        if (n.matches?.(native) || n.querySelector?.(native)) window.nativeControls.push(n.nodeName)
      }
    }).observe(document,{childList:true,subtree:true})
    const gl=WebGL2RenderingContext.prototype
    const {bindTexture,texImage2D,generateMipmap,drawArrays,drawArraysInstanced,clear,uniform1f,uniform2f,uniform4f,getUniformLocation}=gl
    const keys=new WeakMap(),state={}
    window.seenPoses=new Set()
    window.decoded=new Set()
    window.mipmaps=new Set()
    window.film=new Set()
    window.sceneFilm=new Set()
    window.filmErrors=[]
    window.finishedClips=[]
    document.addEventListener('ended',e=>window.finishedClips.push(e.target.duration),true)
    const mist=CanvasRenderingContext2D.prototype,ellipse=mist.ellipse
    window.orbits=new Map()
    mist.ellipse=function(...args) {
      if (this.canvas.id==='mist' && args[3]===10 && document.querySelector('#stage').dataset.fx==='waiting')
        window.orbits.set(args[0],args[5])
      return ellipse.apply(this,args)
    }
    document.addEventListener('click',e=>{
      if (e.target.closest('[data-scene]')) window.sceneFilm.clear()
    },true)
    gl.getUniformLocation=function(program,key) {
      const loc=getUniformLocation.call(this,program,key)
      if (loc) keys.set(loc,key)
      return loc
    }
    gl.uniform1f=function(loc,value) {
      state[keys.get(loc)]=value
      return uniform1f.call(this,loc,value)
    }
    gl.uniform2f=function(loc,x,y) {
      state[keys.get(loc)]=[x,y]
      return uniform2f.call(this,loc,x,y)
    }
    gl.uniform4f=function(loc,...args) {
      state[keys.get(loc)]=args
      return uniform4f.call(this,loc,...args)
    }
    const decode=Image.prototype.decode
    Image.prototype.decode=async function() {
      await decode.call(this)
      window.decoded.add(this.src.split('/').pop())
    }
    const pan=AudioContext.prototype.createStereoPanner
    window.panners=[]
    AudioContext.prototype.createStereoPanner=function() {
      const node=pan.call(this)
      window.panners.push(node)
      return node
    }
    const names=new WeakMap()
    let bound
    gl.bindTexture=function(target,texture) {
      bound=texture
      return bindTexture.call(this,target,texture)
    }
    gl.texImage2D=function(...args) {
      const image=args.at(-1)
      if (image instanceof Image) names.set(bound,image.src.split('/').pop().split('.')[0])
      return texImage2D.apply(this,args)
    }
    gl.generateMipmap=function(target) {
      const name=names.get(bound)
      if (name?.startsWith('fx-') && this.getParameter(this.UNPACK_PREMULTIPLY_ALPHA_WEBGL)) window.mipmaps.add(name)
      return generateMipmap.call(this,target)
    }
    gl.clear=function(mask) {
      window.drawn=[]
      window.sprites=[]
      window.spirit=null
      window.frameFilm=[]
      return clear.call(this,mask)
    }
    gl.drawArrays=function(...args) {
      const name=names.get(bound)
      if (name) window.drawn.push(name)
      if (/^(wolf|seer|witch|guard|hunter|villager)$/.test(name)) window.spirit={name,...state}
      if (/^(pose-|coat-|empty)/.test(name)) {
        if (name.startsWith('pose-') && state.alpha>.99) window.seenPoses.add(name)
        window.sprites.push({name,...state})
      }
      if (!name) window.camera={...state}
      bound=null
      return drawArrays.apply(this,args)
    }
    gl.drawArraysInstanced=function(mode,first,count,instances) {
      const name=names.get(bound)
      drawArraysInstanced.call(this,mode,first,count,instances)
      window.frameFilm.push(name)
      if (document.querySelector('#stage').dataset.fx==='night') window.filmErrors.push('公开夜幕绘制 '+name)
      if (name?.startsWith('fx-')) {
        if (name==='fx-smoke-sprite') window.particleCount=instances
        if (name==='fx-smoke-sprite'?instances<1:instances!==2) window.filmErrors.push([name,instances])
        window.film.add(name)
        window.sceneFilm.add(name)
      }
      bound=null
    }
  })
  const base='http://salt.test/'
  let submitted
  const turn=highlight(22).frame
  const speech=new Director('classic',undefined,3).frames.at(-1)
  const {project}=await import('../js/protocol.js')
  const shared=project(highlight(1).frame,false)
  delete shared.observer
  const streams={'/game/events':turn,'/game/speech':speech,'/game/public':shared}
  await page.route(base+'**',route=>{
    const req=route.request(),pathname=new URL(req.url()).pathname
    if (pathname.endsWith('.wav')) voices.push(pathname.split('/').pop())
    if(streams[pathname]) {
      if(req.method()==='POST') {
        submitted=req.postDataJSON()
        return route.fulfill({status:204})
      }
      return route.fulfill({contentType:'text/event-stream',body:'data: '+JSON.stringify(streams[pathname])+'\n\n'})
    }
    const file=path.resolve(__dirname,'..','.'+(pathname==='/'?'/index.html':pathname))
    return route.fulfill({path:file})
  })
  const el=s=>page.locator(s)
  const click=s=>el(s).first().click()
  // 自动点击会跳过 aria-disabled，白板触摸仍须命中并说明锁定原因。
  const clickLocked=async selector=>{
    const node=el(selector)
    assert.equal(await node.getAttribute('aria-disabled'),'true')
    assert.equal(await node.evaluate(b=>b.disabled),false)
    const r=await node.boundingBox()
    await page.mouse.click(r.x+r.width/2,r.y+r.height/2)
    assert.equal(await txt('#notice'),await node.getAttribute('title'))
  }
  const control=async key=>{
    if (['debug','scenes'].includes(key)) {
      if (!await el('#sheet.hall:not([inert])').count()) await click('#bar [data-do=setup]')
      return click('[data-hall="'+key+'"]')
    }
    if (['reflection','voice','effects','full','bright','replay'].includes(key) && await el('#popover').isHidden())
      await click('[data-do=settings]')
    return click((key==='setup'?'#bar ':key==='replay'?'#popover ':'')+'[data-do="'+key+'"]')
  }
  const seat=id=>click('#seats [data-id="'+id+'"]')
  const txt=s=>el(s).innerText()
  const scene=async i=>{await control('scenes');await click('[data-scene="'+i+'"]')}
  const effect=()=>el('#stage').getAttribute('data-fx')
  const hearing=async file=>{
    await page.waitForFunction(()=>{
      const v=document.querySelector('#voice')
      return v.currentSrc.startsWith('blob:') && !v.muted && !v.paused && v.currentTime>0
    })
    assert.equal(voices.at(-1),file)
  }
  const verifyThinking=async()=>{
    assert.match(await txt('#surface .thinking'),/深度推演中（不限时）/)
    await page.waitForFunction(()=>window.orbits.size===6)
    const angle=await page.evaluate(()=>[...window.orbits.values()][0])
    await page.waitForFunction(angle=>[...window.orbits.values()][0]!==angle,angle)
    await page.waitForFunction(()=>getComputedStyle(document.querySelector('#seats')).translate==='none')
    assert.equal(await el('.seat .state').count(),0)
  }
  const layers=()=>page.evaluate(()=>window.drawn.filter(name=>/^(wolf|seer|witch|guard|hunter|villager)$/.test(name)))
  const button=el('[data-do="reflection"]')
  const hidden=async()=>{
    assert.deepEqual(await layers(),[])
    assert.deepEqual(await page.evaluate(()=>window.drawn.filter(name=>/^pose-(wolf|seer|witch|guard)$/.test(name))),[])
    if (await effect()==='night') {
      assert.deepEqual(await page.evaluate(()=>window.frameFilm),[])
      const camera=await page.evaluate(()=>window.camera)
      assert.deepEqual([camera.zoom,camera.pan,camera.shake,camera.flash,camera.shade,camera.blade,camera.shock,
        camera.energy,camera.gun,camera.finale],[1,0,[0,0],0,0,0,-1,0,[0,0],0])
    }
    assert.equal(await button.getAttribute('aria-checked'),'false')
    assert.equal(await button.getAttribute('aria-disabled'),'true')
    assert.ok(await button.getAttribute('title'))
    assert.equal(await el('#chapter .bottle, .plate [data-icon="狼人"]').count(),0)
  }
  const check=()=>assert.deepEqual(errors,[])
  const customOnly=async()=>{
    assert.deepEqual(await page.evaluate(()=>window.nativeControls),[])
    assert.equal(await el('select,input[type=number]').count(),0)
  }
  async function checkBar(live=false) {
    const keys=await el('#bar').evaluate(bar=>{
      const buttons=[...bar.querySelectorAll('button:not([hidden])')]
      const boxes=buttons.map(b=>b.getBoundingClientRect())
      const y=boxes[0].top+boxes[0].height/2
      return buttons.map((b,i)=>{
        const r=boxes[i]
        return r.left>=0 && r.right<=innerWidth && r.bottom<=innerHeight && r.height>0 &&
          r.top<=y && y<=r.bottom && (!i || boxes[i-1].right<=r.left+.01) && b.scrollWidth<=b.clientWidth+1?
          b.dataset.do:'溢出 '+b.dataset.do
      })
    })
    assert.deepEqual(keys,live?['view','log','settings','fold']:['auto','back','next','view','log','setup','settings','fold'])
    await customOnly()
  }
  // 实测固定边界、内部滚动区与矢量文字。长卷允许纵向回看，不能压到导演条。
  async function panelFits(selector) {
    const issues=await el(selector).evaluate(async root=>{
      await Promise.all(root.getAnimations().map(a=>a.finished))
      await Promise.allSettled(root.getAnimations({subtree:true}).filter(a=>a instanceof CSSTransition).map(a=>a.finished))
      const rect=node=>node.getBoundingClientRect()
      const r=rect(root),bar=rect(document.querySelector('#bar')),errors=[]
      if (r.top<0 || r.bottom>bar.top || r.left<0 || r.right>innerWidth || !r.height) errors.push('面板边界')
      if (root.scrollHeight>root.clientHeight+1) errors.push('面板整体溢出')
      if (root.querySelectorAll('.corners>svg').length!==4) errors.push('四角缺失')
      const blocks='#hall-body,.row,.scene-group,.transport,.segments,summary,#scroll,.atlas,.entry,.chips,.metrics,.overview,.portrait,.directions,.museum,.ruleset,.altars,#cast-list,#scenes,.simulations,.finales,.lamps,.recap,.roster,.night-card,.actions,.turn,.columns,.medal,.choices,.legend,.scroll-title,button,table'
      for (const node of [root,...root.querySelectorAll(blocks)]) {
        if (node.clientWidth && node.scrollWidth>node.clientWidth+1) errors.push((node.id || node.className || node.tagName)+' 超宽 '+(node.scrollWidth-node.clientWidth))
      }
      const rem=parseFloat(getComputedStyle(document.documentElement).fontSize)
      for (const b of root.querySelectorAll('button,summary')) {
        if (b.offsetWidth && rect(b).height<rem*.48-.1) errors.push('触控高度 '+b.innerText)
      }
      for (const t of root.querySelectorAll('svg text')) {
        const box=rect(t),svg=rect(t.ownerSVGElement)
        if (box.left<svg.left-1 || box.right>svg.right+1 || box.top<svg.top-1 || box.bottom>svg.bottom+1) errors.push(t.textContent+' 超出图表')
      }
      for (const button of root.querySelectorAll('[data-profile],.close,[data-sim],[data-finale],[data-key=gods],[data-scene],.submit,.scroll-title button')) {
        if (button.closest('[inert]')) continue
        const b=rect(button)
        if (b.left<r.left || b.right>r.right || b.top<r.top || b.bottom>r.bottom) errors.push('操作区 '+button.textContent)
      }
      return errors
    })
    await customOnly()
    assert.deepEqual(issues,[],selector+' '+JSON.stringify(issues))
    check()
  }
  async function readingFits() {
    const issues=await page.evaluate(()=>{
      const $=s=>document.querySelector(s),rect=n=>n.getBoundingClientRect()
      const unit=parseFloat(getComputedStyle(document.documentElement).fontSize)/100
      const size=n=>parseFloat(getComputedStyle(n).fontSize)/unit
      const errors=[],summary=rect($('#summary')),surface=rect($('#surface'))
      const seats=[...document.querySelectorAll('.seat')]
      if (surface.left<summary.right || surface.right>innerWidth || summary.left<0) errors.push('标题与台词')
      for (const box of [$('#surface'),$('#below')]) {
        const p=box.querySelector('.caption:not(.past) p')
        if (!p) continue
        const lower=box.id==='below',double=p.innerText.includes('\n')
        const limit=double?(lower?(box.querySelector('small')?58:66):92):(lower?92:138)
        const glyphs=document.createRange()
        glyphs.selectNodeContents(p)
        const bounds=glyphs.getBoundingClientRect()
        if (size(p)>limit+.05 || (!lower && size(p)<91.95) || bounds.width>(lower?860:960)*unit+1 ||
            bounds.left<0 || bounds.right>innerWidth) errors.push([box.id,size(p),p.innerText])
        if (lower && (rect(box).bottom>rect($('#bar')).top ||
            seats.some(s=>rect(s.querySelector('.plate')).bottom>rect(box).top))) errors.push('心声与名牌或底栏')
        if (!lower && Array.from(p.parentNode.dataset.text).length>36) errors.push('大字短句超过 36 字')
      }
      for (const s of seats) {
        const b=rect(s.querySelector('b'))
        if ((b.left<summary.right && b.top<summary.bottom) || (b.right>surface.left && b.top<surface.bottom)) errors.push('席号 '+s.dataset.id)
      }
      for (const selector of ['.plate','.state:not(:empty)','b']) {
        const nodes=[...document.querySelectorAll('.seat '+selector)]
        if (nodes.some(n=>size(n)<19.99)) errors.push('字号 '+selector)
        const boxes=nodes.map(rect)
        if (boxes.some((r,i)=>r.left<0 || r.right>innerWidth || (i && r.left<boxes[i-1].right))) errors.push(selector)
      }
      const replay=$('#surface > :not(.past) [data-do=replay]')
      if (rect(replay).height<48*unit-.1 || (rect(replay).top<rect($('#parts')).bottom && rect(replay).bottom>rect($('#parts')).top && rect(replay).left<rect($('#parts')).right)) errors.push('重放热区')
      return errors
    })
    assert.deepEqual(issues,[],JSON.stringify(issues))
  }
  async function brightPanel(selector) {
    assert.equal(await el(selector).evaluate(n=>getComputedStyle(n).backgroundColor),'rgba(2, 20, 31, 0.96)')
  }
  async function previewLong() {
    const index=scenes.findIndex(([name])=>name.includes('长篇深度推理'))
    const f=highlight(index).frame
    const {pages}=await import('../js/stage.js')
    const parts=pages(f.line)
    const active='.lines [aria-current=true]'
    assert.ok(f.line.length>=250 && f.observer.quote.length>=200 && parts.length>5)
    const waitMotion=()=>page.evaluate(async()=>{
      const nodes=document.querySelectorAll('#surface,#surface *,#below,#below *')
      const moving=[...nodes].flatMap(n=>n.getAnimations()).filter(a=>a.effect.getTiming().iterations!==Infinity)
      await Promise.allSettled(moving.map(a=>a.finished))
    })
    async function fit() {
      await waitMotion()
      const issues=await page.evaluate(()=>{
        const $=s=>document.querySelector(s),rect=s=>$(s).getBoundingClientRect()
        const rem=parseFloat(getComputedStyle(document.documentElement).fontSize)
        const size=s=>parseFloat(getComputedStyle($(s)).fontSize)/rem
        const errors=[],sky=rect('#surface'),water=rect('#below'),unit=rem/100
        const seatTop=Math.min(...[...document.querySelectorAll('.seat b')].map(n=>n.getBoundingClientRect().top))
        const headTop=Math.min(...window.sprites.map(s=>(552-s.bounds[3])*unit))
        if (sky.bottom>Math.min(seatTop,headTop)) errors.push('席号或人物')
        if (sky.right>innerWidth || sky.top<0 || sky.left<0) errors.push('画幅')
        if (!$('#surface.expanded')) {
          const current='.lines [aria-current=true]'
          if (size(current)<.4199 || size(current)>.501) errors.push('焦点字号 '+size(current))
          if (rect('.context').right>sky.left || rect('#script').right>sky.left) errors.push('左上标题')
          for (const n of document.querySelectorAll('.lines button:not([inert]) span')) {
            const r=n.getBoundingClientRect()
            if (r.right>sky.right+1 || r.left<sky.left) errors.push(n.textContent)
          }
        } else if (size('.transcript')<.32) errors.push('全文字号')
        for (const n of document.querySelectorAll('.mind,.transcript,.speech-roll header,#below header'))
          if (n.scrollWidth>n.clientWidth+1) errors.push('横向溢出 '+n.className)
        if (size('.mind')<.28 || size('.mind')>.341) errors.push('心声字号')
        const {bounds:[x,,w],mirror,core}=window.spirit
        const center=(x+w*(mirror?1-core[0]:core[0]))*unit
        if (center>innerWidth/2?water.right>center-145*unit:water.left<center+145*unit) errors.push('身份倒影')
        if (water.top<innerHeight*.51111 || water.bottom>rect('#bar').top) errors.push('水天线或底栏')
        if ($('#dock:not([hidden])') && water.bottom>rect('#dock').top) errors.push('停靠时间条')
        return errors
      })
      assert.deepEqual(issues,[])
    }
    for (const [width,height] of [[1280,720],[1920,1080],[3840,2160]]) {
      await page.setViewportSize({width,height})
      await page.goto(base)
      await el('.seat.speaking').waitFor()
      await page.keyboard.press('Tab')
      await click('[data-group=白昼] [data-scene="'+index+'"]')
      await page.waitForFunction(()=>window.spirit?.name==='wolf' && window.spirit.alpha>.99 && document.querySelector('.mind'))
      assert.equal(await el('.mind').textContent(),f.observer.quote)
      assert.deepEqual(await el('.claims em').allTextContents(),['保 9号','踩 7号','归票 1号'])
      assert.equal(await el('.transcript').textContent(),f.line)
      assert.equal(await el('#parts [data-part]').count(),0)
      await fit()
      await click('.lines [data-part="1"]')
      assert.equal(await el(active).textContent(),parts[1])
      await click('#parts [data-step="1"]')
      assert.equal(await txt('#parts output'),'3 / '+parts.length+' 句')
      await click('#parts [data-step="-1"]')
      assert.deepEqual(await el('.lines button:not([inert])').allTextContents(),parts.slice(0,3))
      await el('#parts input').fill(String(1+parts.findIndex(t=>t.length===Math.max(...parts.map(p=>p.length)))))
      await fit()
      await el('.mind').hover()
      await page.mouse.wheel(0,800)
      await page.waitForFunction(()=>document.querySelector('.mind').scrollTop>0)
      await control('settings')
      await click('#popover [data-speed="2"]')
      await click('#popover [data-do=pin]')
      await page.keyboard.press('Escape')
      await control('auto')
      await el('#parts input').fill(String(parts.length))
      await click('[data-do=transcript]')
      await fit()
      assert.equal(await el('.transcript [aria-current=true]').textContent(),parts.at(-1))
      assert.ok(await el('.transcript').evaluate(n=>n.scrollTop>0 && n.scrollHeight>n.clientHeight))
      assert.ok(await el('#bar [data-do=auto]').isDisabled())
      await el('.transcript').hover()
      await page.mouse.wheel(0,-2000)
      await page.waitForFunction(()=>document.querySelector('.transcript').scrollTop===0)
      await click('.transcript [data-part="0"]')
      assert.equal(await el('.transcript [aria-current=true]').textContent(),parts[0])
      await page.keyboard.press('e')
      assert.ok(await el('#bar .playing').count())
      await waitMotion()
      await page.keyboard.press('e')
      await click('[data-do=thought]')
      await fit()
      await click('[data-do=transcript]')
      assert.ok(await el('#bar [data-do=auto]').isDisabled())
      await waitMotion()
      await el('#parts input').fill(String(parts.length))
      // 等到超过最后一段在二倍速下的阅读时间，确保只有收卷才会进入下一幕。
      await page.waitForTimeout(3400)
      assert.equal(await el(active).textContent(),parts.at(-1))
      assert.equal(await el('.mind').textContent(),f.observer.quote)
      await click('[data-do=thought]')
      assert.equal(await el('#bar .playing').count(),1)
      await el('.speaking[data-id="7"]').waitFor()
      await control('auto')
      await scene(index)
      await page.keyboard.press('e')
      await click('[data-do=thought]')
      await page.keyboard.press('g')
      assert.equal(await el('#below').innerHTML(),'')
      assert.equal(await el('.mind,.fold,[data-do=thought]').count(),0)
      assert.ok(!(await el('#stage').innerHTML()).includes(f.observer.quote))
      await hidden()
      check()
      console.log('通过  '+width+'×'+height+' 公开 '+f.line.length+' 字、心声 '+f.observer.quote.length+' 字，三句提词、立场、全文与全思、暂停续播、倒影和席位避让，控制台错误 0，页面异常 0')
    }
    await page.setViewportSize({width:1920,height:1080})
    await page.goto(base)
    await el('.seat.speaking').waitFor()
    const original=highlight(18).frame
    await page.keyboard.press('e')
    assert.equal(await el('.transcript').textContent(),original.line)
    await waitMotion()
    await click('.transcript [data-part="1"]')
    await page.waitForFunction(()=>!document.querySelector('#voice').paused)
    assert.ok(await el('#voice').evaluate(v=>v.currentTime>=2 && v.currentTime<4.2))
    await page.keyboard.press('e')
    await page.waitForFunction(()=>document.querySelector('.lines [aria-current=true]').dataset.part==='2')
    await click('[data-do=transcript]')
    const position=await el('#voice').evaluate(v=>v.currentTime)
    await waitMotion()
    assert.ok(await el('#voice').evaluate((v,t)=>v.paused && v.currentTime===t,position))
    await page.keyboard.press('e')
    await page.waitForFunction(t=>document.querySelector('#voice').currentTime>t,position)
    assert.equal(await el(active).textContent(),original.cues[2][1])
    console.log('通过  原声静帧、全文回听、媒体时钟同步与原位续播')
    // 在靠近画面中线的席位替换长文，实测不同身份图的视觉中心。
    const center=new Director().frames.find(item=>item.phase==='speak' && item.speaker===4)
    for (const [n,q,role] of [[36,28,'女巫'],[37,29,'预言家'],[280,350,'猎人'],[280,350,'女巫']]) {
      const observer={...center.observer,quote:'湖'.repeat(q),identities:{...center.observer.identities,4:role}}
      streams['/game/edge']={...center,observer,line:'湖'.repeat(n)}
      await page.goto(base+'?stream=/game/edge')
      await el('.seat.speaking').waitFor()
      await page.keyboard.press('g')
      await page.waitForFunction(()=>window.spirit?.alpha>.99)
      assert.equal(await el('.lines').count(),Number(n>36))
      assert.equal(await el('.mind').count(),Number(q>28))
      if (n===36) await readingFits()
      else await fit()
    }
    console.log('通过  大字与折卷篇幅边界、350 字心声、星瞳与鹰枪和双瓶避让')
    // 错发导演字段也不能让共屏或私屏装入密思节点。
    streams['/game/long']={...f,human:2,seat:{id:2,role:'平民',records:[],rights:'在场'}}
    await page.goto(base+'?stream=/game/long')
    await el(active).waitFor()
    for (const label of ['共屏','本席私屏']) {
      assert.ok((await txt('#bar [data-do=view]')).includes(label))
      assert.equal(await el('#below').innerHTML(),'')
      assert.ok(!(await el('#stage').innerHTML()).includes(f.observer.quote))
      assert.equal(await el('.transcript').textContent(),f.line)
      await page.keyboard.press('g')
    }
    check()
    console.log('通过  盲猜、真人共屏、真人私屏无密思节点及心声原文')
  }
  async function previewBoard() {
    for (const [width,height] of [[1280,720],[1920,1080],[3840,2160]]) {
      await page.setViewportSize({width,height})
      await page.goto(base)
      await el('.seat.speaking').waitFor()
      await page.waitForFunction(()=>window.camera?.zoom>1.035)
      await readingFits()
      assert.match(await txt('#trail'),/2天 3号\/5号平票/)
      assert.equal(await txt('.seat[data-id="6"] .exit'),'1夜亡')
      assert.ok(await page.evaluate(()=>window.sprites.some(s=>s.seed===5 && s.reaction<0)))
      await click('#trail')
      assert.equal(await txt('.tabs .selected'),'对话卷宗流')
      assert.ok(await el('.thread .entry').count())
      await control('close')
      const sizes=await page.evaluate(()=>{
        const size=s=>parseFloat(getComputedStyle(document.querySelector(s)).fontSize)
        return ['h1','#scores','#surface p','#below p','#below h2'].map(s=>Math.round(size(s)*100/size('html')))
      })
      assert.deepEqual(sizes,[74,50,138,92,28])
      await click('#surface [data-do=replay]')
      await page.waitForFunction(()=>!document.querySelector('#voice').paused)
      await click('#parts [data-step="1"]')
      await readingFits()
      await click('#surface > :not(.past) [data-do=replay]')
      await page.waitForFunction(()=>!document.querySelector('#voice').paused && document.querySelector('#voice').currentTime<1.5)
      await scene(16)
      await verifyThinking()
      await readingFits()
      await scene(4)
      await page.waitForFunction(()=>window.camera.age>.8)
      await click('#surface [data-do=replay]')
      await page.waitForFunction(()=>window.camera.age<.65)
      assert.equal(await effect(),'clash')
      await page.keyboard.press('b')
      await control('settings')
      await brightPanel('#popover')
      await click('#popover [data-speed="2"]')
      await page.keyboard.press('d')
      await brightPanel('#sheet.debug')
      await click('[data-sim=full]')
      await page.keyboard.press('d')
      const full=new Director('full')
      const seek=async frame=>el('#sheet .track input').fill(String(frame.seq))
      const count=voices.length
      await seek(full.frames.find(f=>f.observer.fx==='plot'))
      await page.keyboard.press('Escape')
      await el('#sheet').waitFor({state:'hidden'})
      await readingFits()
      assert.equal(await el('.wolf-lines [data-icon=狼人]').count(),4)
      assert.deepEqual(await el('.wolf-lines b').allTextContents(),['3','7','8','11'])
      assert.deepEqual(await el('.wolf-lines span').allTextContents(),full.frames.find(f=>f.observer.fx==='plot').observer.dialogue.map(l=>l.text))
      assert.ok(await el('.wolf-lines').evaluate(n=>{
        const size=parseFloat(getComputedStyle(n).fontSize)/parseFloat(getComputedStyle(document.documentElement).fontSize)
        n.scrollTop=n.scrollHeight
        return size>=.27 && size<=.31 && n.scrollTop>0 && n.scrollWidth<=n.clientWidth+1 &&
          n.getBoundingClientRect().bottom<=document.querySelector('#bar').getBoundingClientRect().top
      }))
      assert.equal(voices.length,count)
      await page.keyboard.press('d')
      await seek(full.frames.find(f=>f.phase==='dawn'))
      assert.equal(voices.length,count)
      await seek(full.frames.find(f=>f.phase==='reveal' && f.kind==='revote'))
      await page.keyboard.press('Escape')
      await page.waitForFunction(()=>Number(getComputedStyle(document.querySelector('.seat .state:not(:empty)')).opacity)>.95)
      await readingFits()
      await control('log')
      await brightPanel('#sheet.log')
      await panelFits('#sheet.log')
      const contrast=()=>page.evaluate(()=>{
        const style=s=>getComputedStyle(document.querySelector(s))
        return [style('#sheet').getPropertyValue('--muted'),style('#sheet').getPropertyValue('--line'),
          parseFloat(style('.flow.vote:not(.heavy)').strokeWidth),style('.vote-bars>svg path').stroke]
      })
      const bright=await contrast()
      await page.keyboard.press('b')
      const dim=await contrast()
      assert.ok(bright[0]!==dim[0] && bright[1]!==dim[1] && bright[2]>dim[2] && bright[3]!==dim[3])
      await page.keyboard.press('b')
      const clear=await el('.star-map').evaluate(map=>{
        const boxes=s=>[...map.querySelectorAll(s)].map(n=>n.getBoundingClientRect())
        const labels=boxes('.model'),seals=boxes('.rim,.star-seat g circle,.star-seat .glyph')
        const apart=(a,b)=>a.right<b.left || b.right<a.left || a.bottom<b.top || b.bottom<a.top
        const keys=boxes('.legend button')
        return labels.length===12 && labels.every((a,i)=>[...seals,...labels.slice(i+1)].every(b=>apart(a,b))) &&
          keys.every(k=>k.top===keys[0].top)
      })
      assert.ok(clear)
      await click('.constellation [data-profile="12"]')
      await brightPanel('#sheet.profile')
      await control('close')
      for (const [mode,n,result] of [['red',5,'狼人胜'],['draw',11,'和局'],['classic',7,'好人胜']]) {
        await page.keyboard.press('d')
        assert.equal(await el('.finales [data-finale]').count(),3)
        await click('[data-finale="'+mode+'"]')
        await el('#sheet').waitFor({state:'hidden'})
        assert.equal(await effect(),'finale')
        assert.equal(await txt('.declaration h2'),result)
        assert.equal(await el('.role').count(),n)
        await hearing('judge-'+({red:'win-wolf',draw:'draw',classic:'win-good'})[mode]+'.wav')
        assert.equal(await el('#voice').evaluate(v=>v.playbackRate),2)
        assert.equal(await page.evaluate(()=>window.camera.finale),({red:-1,draw:2,classic:1})[mode])
        assert.ok(await page.evaluate(()=>window.particleCount>0 && window.particleCount<=40))
        await panelFits('#report')
        await control('recap')
        await panelFits('#report.expanded')
        await brightPanel('#report')
        assert.equal(await el('.roster [data-profile]').count(),n)
        const f=new Director(mode).frames.at(-1)
        assert.equal(await el('.night-card').count(),f.finale.nights.length)
        assert.equal(await el('.night-card .loss').count(),f.finale.nights.flatMap(n=>n.deaths).length)
        assert.equal(await el('.night-card [data-action=狼人]').count(),f.finale.nights.length)
        assert.equal(await el('.roster [data-cause=幸存]').count(),f.alive.length)
        assert.ok(await el('.roster').evaluate(n=>[...n.children].every(b=>b.offsetTop===n.firstChild.offsetTop)))
        await click('.roster [data-profile="'+n+'"]')
        await panelFits('#sheet.profile')
        assert.ok((await txt('.portrait')).includes(f.roles[n]))
        await control('close')
        await control('recap')
        await panelFits('#report:not(.expanded)')
      }
      await scene(22)
      await brightPanel('#human')
      assert.equal(await txt('#human .brief'),'上夜守护：4号（本夜禁守）')
      await control('view')
      assert.equal(await el('.brief,.wolf-lines,.thinking').count(),0)
      check()
      console.log('通过  '+width+'×'+height+' 三终局粒子与法官倍速、私屏情报、四狼分席、公开脉络、死期标、推演微环和点名反应')
      console.log('通过  '+width+'×'+height+' 大字双轨、触控重放与重听、十二席星盘与复票、强光面板和图表、三终局直达、牌阵查档、逐夜徽章与收展')
    }
    await page.goto(base+'?debug=1')
    await click('[data-sim=clash]')
    await page.keyboard.press('d')
    const speech=new Director('clash').frames.find(f=>f.phase==='speak' && f.line.length>38)
    await el('#sheet .track input').fill(String(speech.seq))
    await page.keyboard.press('Escape')
    await el('#sheet').waitFor({state:'hidden'})
    const count=await el('#parts button').count()
    assert.ok(count>=3)
    for (const [width,height] of viewports) {
      await page.setViewportSize({width,height})
      let text=''
      for (let index=0;index<count;index++) {
        await click('#parts [data-part="'+index+'"]')
        await readingFits()
        text+=await el('#surface .lines [aria-current=true]').textContent()
      }
      assert.equal(text,speech.line)
      await checkBar()
    }
    check()
    console.log('通过  八视口长句逐页回看、原话完整、字幕与席号无重叠，白板专项控制台错误 0，页面异常 0')
  }
  async function previewPanels() {
    const secret=/狼人|平民|守卫|猎人|预言家|女巫|(?:wolf|guard|witch|seer|villager|hunter)\.webp|factions|bottle|余药|解药|毒药|心声|密谋|刀落|上夜已守|他全说中了|查验/
    const clean=async selector=>assert.doesNotMatch(await el(selector).innerHTML(),secret)
    for (const [width,height] of [[1280,720],[1440,900],[1920,1080],[3840,2160]]) {
      await page.setViewportSize({width,height})
      await page.goto(base)
      await el('.seat.speaking').waitFor()
      await scene(19)
      await control('log')
      await panelFits('#sheet.log')
      assert.equal(await el('.factions span').count(),3)
      assert.equal(await el('.factions svg').count(),0)
      assert.equal(await el('.vials .bottle').count(),2)
      assert.equal(await el('.star-seat').count(),7)
      assert.ok(await el('.flow.changed').count())
      await click('[data-filter="changed"]')
      assert.equal(await el('.flow:not(.changed):not(.filtered)').count(),0)
      assert.ok(await el('.flow.changed:visible').count())
      await click('[data-filter="changed"]')
      assert.equal(await el('.flow.filtered').count(),0)
      assert.equal(await el('.vote-bars').count(),3)
      assert.equal(await el('.ballot[open]').count(),1)
      assert.match(await txt('.ballot[open]>summary'),/第 2 天.*复票.*3号.*改票/s)
      assert.equal(await el('.ballot:not([open])>summary').count(),2)
      await click('.ballot[open] .breakdown summary')
      assert.equal(await el('.ballot details[open] tbody tr').count(),7)
      await click('.ballot:not([open])>summary')
      assert.equal(await el('.ballot[open]').count(),2)
      await panelFits('#sheet.log')
      await click('[data-round]')
      await page.keyboard.press('Escape')
      assert.ok(await el('#rounds').isHidden())
      assert.ok(await el('#sheet.log').isVisible())
      await click('[data-round]')
      await click('.overview')
      assert.ok(await el('#rounds').isHidden())
      await click('[data-round]')
      await page.keyboard.press('ArrowUp')
      await page.keyboard.press('Enter')
      assert.match(await txt('[data-round]'),/第 1 轮/)
      assert.equal(await el('.flow.changed').count(),0)
      await click('[data-round]')
      await page.keyboard.press('ArrowDown')
      assert.equal(await el('[data-day="2"]:focus').count(),1)
      await click('[data-day="2"]')
      assert.match(await txt('[data-round]'),/第 2 轮/)
      await click('.constellation [data-profile="3"]')
      await panelFits('#sheet.profile')
      assert.match(await el('.portrait img').getAttribute('src'),/wolf\.webp$/)
      assert.equal(await el('.metrics>div').count(),3)
      assert.ok(await el('.directions svg').count())
      assert.match(await txt('#sheet'),/心声轨迹/)
      await control('log')
      await click('[data-tab="0"]')
      await panelFits('#sheet.log')
      assert.ok(await el('.thread .entry .coin').count())
      assert.ok(await el('.entry .chips .doubt').count())
      await click('[data-tab="2"]')
      await panelFits('#sheet.log')
      assert.ok(await el('.museum article').evaluateAll(cards=>cards.length===8 && cards.every(c=>c.querySelectorAll('.etch').length===1)))
      assert.equal(await el('.vials .bottle').count(),2)
      await control('view')
      await hidden()
      await control('log')
      await panelFits('#sheet.log')
      await clean('#sheet')
      await el('[data-profile="3"]').press('Enter')
      await panelFits('#sheet.profile')
      await clean('.portrait')
      await clean('.radar')
      assert.doesNotMatch(await el('#sheet').innerHTML(),/他全说中了|心声|私下标记/)
      assert.match(await el('.portrait img').getAttribute('src'),/coat-3\.webp$/)
      await control('view')
      await click('#script')
      assert.equal(await el('[data-hall]').count(),3)
      await click('[data-key=n][data-value="12"]')
      assert.ok(await el('[data-count=wolves] [data-step="1"]').isDisabled())
      await click('[data-count=wolves] [data-step="-1"]')
      assert.equal(await txt('[data-count=wolves] output'),'3')
      assert.match(await txt('#balance'),/狼 3/)
      assert.ok(await el('[data-do=start]').isDisabled())
      await click('[data-count=wolves] [data-step="1"]')
      await click('[data-count=villagers] [data-step="1"]')
      assert.match(await txt('#valid'),/民数/)
      await click('[data-count=villagers] [data-step="-1"]')
      assert.ok(await el('[data-do=start]').isEnabled())
      await click('#cast-list [data-value="12"]')
      await panelFits('#sheet.setup')
      assert.match(await txt('.view-hint'),/真人对局默认共屏，身份倒影已为公平锁定/)
      await clickLocked('[data-key=perspective][data-value=god]')
      assert.match(await txt('#notice'),/公平锁定/)
      assert.equal(await el('.altars .selected img').count(),4)
      assert.equal(await el('#balance rect').count(),3)
      assert.equal(await el('#cast-list .coin').count(),12)
      await control('scenes')
      await panelFits('#sheet.scenes')
      assert.equal(await el('#scenes [data-group] .etch').count(),scenes.length)
      await click('[data-scene="23"]')
      await control('log')
      await panelFits('#sheet.log')
      assert.equal(await el('.star-seat').count(),12)
      await control('debug')
      await panelFits('#sheet.debug')
      assert.equal(await el('[data-sim] [data-end]').count(),8)
      await control('scenes')
      await click('.audit summary')
      await panelFits('#sheet.scenes')
      assert.equal(await el('.audit .lamps .pass').count(),7)
      await click('#sheet [data-scene="22"]')
      await panelFits('#human')
      await click('#human [data-option="1"]')
      assert.equal(await el('#human .choices .selected').count(),1)
      await control('own')
      await panelFits('#sheet.journal')
      assert.match(await txt('#sheet'),/上次守护/)
      await control('log')
      await clean('#sheet')
      await click('[data-profile="8"]')
      await clean('#sheet')
      await control('view')
      assert.equal(await el('#human img,#sheet img').count(),0)
      await control('log')
      await clean('#sheet')
      await control('scenes')
      await click('#sheet [data-scene="24"]')
      await panelFits('#report')
      assert.ok(await el('.trend svg circle').count()>=5)
      assert.ok(await el('.role').evaluateAll(nodes=>nodes.length>0 && nodes.every(n=>Number(getComputedStyle(n).opacity)>.9)))
      assert.equal(await el('.medal').count(),3)
      const overlap=await page.evaluate(()=>{
        const top=document.querySelector('#report').getBoundingClientRect().top
        return [...document.querySelectorAll('.seat .role')].some(n=>n.getBoundingClientRect().bottom>top)
      })
      assert.equal(overlap,false)
      await control('recap')
      await panelFits('#report.expanded')
      await el('#report .columns h3').first().waitFor()
      assert.equal(await el('.roster button').count(),7)
      assert.equal(await el('.night-card').count(),3)
      assert.equal(await el('.night-card p').count(),0)
      await click('.roster [data-profile="3"]')
      await panelFits('#sheet.profile')
      assert.match(await txt('.sheet-title h2'),/3 号 · 角色档案/)
      assert.match(await el('.portrait img').getAttribute('src'),/wolf\.webp$/)
      await control('close')
      await control('recap')
      await panelFits('#report:not(.expanded)')
      assert.ok(await el('.recap').isHidden())
      await click('#report [data-do="matrix"]')
      await panelFits('#sheet.log')
      assert.ok(await el('.constellation [data-icon="狼人"]').count())
      console.log('通过  '+width+'×'+height+' 星盘跳档案、票型与卷宗、道具、步进器、三页大厅、轮次菜单与手风琴、投影审计、真人私屏、终局趋势与勋章，面板溢出 0，盲猜泄密 0')
    }
    await page.setViewportSize({width:1920,height:1080})
  }
  async function previewViews() {
    await page.goto(base)
    await el('.seat.speaking').waitFor()
    const hierarchy=await page.evaluate(()=>{
      const size=s=>parseFloat(getComputedStyle(document.querySelector(s)).fontSize)
      const mid=s=>{const r=document.querySelector(s).getBoundingClientRect();return r.y+r.height/2}
      return size('#below p')<size('#surface p')*.7 && Math.abs(mid('#surface h2 span')-mid('#parts'))<1
    })
    assert.ok(hierarchy)
    for (let n=5;n<=12;n++) {
      await page.keyboard.press('s')
      await click('[data-key=n][data-value="'+n+'"]')
      assert.equal(await el('[data-key=perspective][aria-pressed=true]').getAttribute('data-value'),'god')
      await control('start')
      assert.equal(await el('.seat').count(),n)
      assert.match(await txt('#script'),new RegExp(n+'人 · 自定义局'))
      assert.match(await txt('[data-do=view]'),/上帝透视/)
      assert.equal(await button.getAttribute('aria-disabled'),'false')
      await control('next')
      assert.equal(await effect(),'night')
      await control('next')
      await page.waitForFunction(()=>window.drawn.includes('wolf'))
      await page.keyboard.press('i')
      assert.deepEqual(await layers(),[])
      await page.keyboard.press('i')
      await page.waitForFunction(()=>window.drawn.includes('wolf'))
    }
    await control('view')
    await hidden()
    await seat(3)
    assert.equal(await el('[data-join]').count(),0)
    await page.keyboard.press('s')
    await click('[data-key=perspective][data-value=blind]')
    await control('debug')
    await page.keyboard.press('ArrowRight')
    assert.equal(await el('[data-hall=scenes]').getAttribute('aria-selected'),'true')
    await click('[data-hall=setup]')
    assert.equal(await el('[data-key=perspective][aria-pressed=true]').getAttribute('data-value'),'blind')
    await control('start')
    await hidden()
    await control('settings')
    await panelFits('#popover')
    await clickLocked('#popover [data-do=reflection]')
    assert.equal(await txt('#notice'),'当前为学生盲猜，切回上帝透视（G）即可开启身份倒影')
    await click('#popover [data-do=pin]')
    assert.ok(await el('#dock').isVisible())
    assert.equal(await el('#dock .track input').getAttribute('max'),'1')
    await click('#popover [data-do=pin]')
    await page.keyboard.press('Escape')
    await control('next')
    assert.equal(await effect(),'night')
    await control('next')
    assert.equal(await effect(),'dawn')
    await hidden()
    await click('.seat:not(.gone)')
    assert.ok(await el('[data-join]').isVisible())
    await page.keyboard.press('s')
    await click('#cast-list [data-value="2"]')
    await control('start')
    assert.match(await txt('[data-do=view]'),/共屏 · 进入私屏/)
    await hidden()
    await control('settings')
    await panelFits('#popover')
    await clickLocked('#popover [data-do=reflection]')
    assert.equal(await txt('#notice'),'真人对局为保公平已锁定隐藏身份倒影')
    await control('view')
    await hidden()
    await checkBar()
    check()
    console.log('通过  5–12 人默认透视、倒影开关、盲猜中途接管资格、真人共屏和私屏锁定提示')
    await page.goto(base+'?stream=/game/public')
    await el('.seat').first().waitFor()
    await checkBar(true)
    await clickLocked('#bar [data-do=view]')
    assert.match(await txt('#notice'),/公开观战流/)
    await control('settings')
    await panelFits('#popover')
    await clickLocked('#popover [data-do=reflection]')
    await hidden()
    await page.goto(base+'?stream=/game/speech')
    await el('.seat').first().waitFor()
    await control('view')
    await el('#human textarea').fill('白板私屏')
    await el('#note').fill('本席私记样本')
    assert.equal(await txt('.speech-card output'),'4 字')
    await panelFits('#human')
    await control('view')
    assert.equal(await el('#human textarea,#note').count(),0)
    await hidden()
    await customOnly()
    check()
    console.log('通过  线上公开流、权限提示、私屏字数与私记清除，全程原生下拉和数字框 0')
  }
  async function previewVoices() {
    const files=require('../assets/audio/judge-manifest.json')
    const heard=new Set()
    await page.setViewportSize({width:1280,height:720})
    await page.goto(base)
    await el('.seat.speaking').waitFor()
    async function verify(key) {
      const file='judge-'+key+'.wav'
      await hearing(file)
      const duration=await el('#voice').evaluate(v=>v.duration)
      assert.ok(Math.abs(duration-files.find(f=>f.file===file).duration)<.02,file)
      heard.add(file)
    }
    for (const [i,key] of [[0,'night'],[9,'dawn-loss'],[13,'badge'],[14,'transfer'],[15,'tear'],
      [17,'reveal'],[20,'exile'],[21,'shot'],[24,'win-good'],[25,'win-wolf'],[26,'draw']]) {
      await scene(i)
      await verify(key)
    }
    await scene(16)
    const {frames}=new Director()
    for (const [phase,key] of [['dawn','dawn-peace'],['exile','peace-day']]) {
      await page.keyboard.press('d')
      const count=voices.length
      await el('#sheet .track input').fill(String(frames.find(f=>f.phase===phase && !f.gone.length).seq))
      await page.keyboard.press('Escape')
      await el('#sheet').waitFor({state:'hidden'})
      assert.equal(voices.length,count)
      if (phase==='dawn') await page.keyboard.press('r')
      else await click('#surface > :not(.past) [data-do=replay]')
      await verify(key)
    }
    assert.deepEqual([...heard].sort(),files.map(f=>f.file).sort())
    await page.evaluate(()=>window.finishedClips=[])
    await control('auto')
    await page.waitForFunction(()=>document.querySelector('#stage').dataset.fx==='night')
    assert.ok(await page.evaluate(()=>window.finishedClips.some(d=>Math.abs(d-4.26)<.02)))
    await hearing('judge-night.wav')
    await control('view')
    await control('next')
    await hearing('judge-dawn-peace.wav')
    await hidden()
    check()
    console.log('通过  13/13 条法官 WAV 实播与时长、静默拖动、双入口重播、平安日自然播完、盲猜整夜单幕')
    const thinking=project(frames.find(f=>f.phase==='speak'))
    delete thinking.observer
    streams['/game/thinking']={...thinking,history:thinking.history.slice(0,-1),line:'',thinking:{seats:[thinking.speaker],label:'深度推演中'}}
    await page.goto(base+'?stream=/game/thinking')
    await el('#surface .thinking').waitFor()
    assert.match(await txt('#surface'),/等待定案/)
    assert.ok(await el('#voice').evaluate(v=>v.paused))
    check()
    console.log('通过  同源推演快照空台词等待，控制台错误 0，页面异常 0')
  }
  if (process.argv.includes('--long')) return previewLong()
  if (process.argv.includes('--voice')) return previewVoices()
  if (process.argv.includes('--board')) return previewBoard()
  if (process.argv.includes('--views')) return previewViews()
  if (process.argv.includes('--panels')) return previewPanels()
  await page.goto(base)
  await el('.seat.speaking').waitFor()
  assert.equal(await el('#lake').getAttribute('data-renderer'),'webgl2')
  assert.equal(await el('.seat').count(),7)
  assert.match(await txt('#below'),/他全说中了/)
  assert.deepEqual(await page.evaluate(()=>[...window.decoded].sort()),[...manifest,...fxManifest].map(a=>a.file).sort())
  assert.deepEqual(await page.evaluate(()=>[...window.mipmaps].sort()),fxFiles)
  console.log('通过  12/12 张电影特效解码、尺寸校验、预乘透明上传与多级纹理生成')
  // 从绘制时的着色器参数反算双靴，而不是用按钮的位置去验证按钮自身。
  async function geometry() {
    const stats=await page.evaluate(async art=>{
      await new Promise(requestAnimationFrame)
      const stage=document.querySelector('#stage'),lake=document.querySelector('#lake')
      const rect=node=>node.getBoundingClientRect()
      const unit=Math.min(innerWidth/1920,innerHeight/1080)
      const issues=[]
      const gl=lake.getContext('webgl2')
      const sample=new Uint8Array(4)
      for (const x of [0,lake.width-1]) for (const y of [0,lake.height-1]) {
        gl.readPixels(x,y,1,1,gl.RGBA,gl.UNSIGNED_BYTE,sample)
        if (sample[0]+sample[1]+sample[2]===0) issues.push('边角黑像素')
      }
      if (gl.getError()!==gl.NO_ERROR) issues.push('图形错误')
      for (const node of [stage,lake,document.querySelector('#mist')]) {
        const r=rect(node)
        if (r.x || r.y || r.width!==innerWidth || r.height!==innerHeight) issues.push(node.id)
        if (node!==stage && (node.width!==Math.min(Math.round(innerWidth*devicePixelRatio),3840) ||
            node.height!==Math.min(Math.round(innerHeight*devicePixelRatio),2160))) issues.push('像素 '+node.id)
      }
      const bar=[...document.querySelectorAll('#bar button:not([hidden])')].map(rect)
      if (bar.some((r,i)=>r.left<0 || r.right>innerWidth || r.bottom>innerHeight || r.top>=bar[0].bottom ||
          r.bottom<=bar[0].top || (i && r.left<bar[i-1].right-.01))) issues.push('底栏')
      const seats=[...document.querySelectorAll('.seat')]
      for (const selector of ['.plate','b']) {
        const boxes=seats.map(s=>rect(s.querySelector(selector)))
        if (boxes.some((r,i)=>r.left<0 || r.right>innerWidth || (i && r.left<boxes[i-1].right))) issues.push(selector)
      }
      const summary=rect(document.querySelector('#summary')),surface=rect(document.querySelector('#surface'))
      if (summary.right>surface.left || surface.right>innerWidth) issues.push('台词')
      for (const {name,seed,mirror,bounds:[x,y,w,h]} of window.sprites) {
        const meta=art.find(a=>a.file===name+'.webp')
        const foot=(x+(.08+(mirror?1-meta.anchorX:meta.anchorX))*w/1.16)*unit
        const seat=seats[seed-1],r=rect(seat)
        if (Math.abs(foot-r.x-r.width/2)>.1 || y!==0 || Math.abs(w/1.16/h-meta.width/meta.height)>.001) issues.push(name)
        if (document.elementFromPoint(foot,innerHeight*552/1080-12*unit)?.closest('.seat')!==seat) issues.push('命中 '+seed)
        const header=r.x+r.width/2<innerWidth/2?summary:surface
        if (header.bottom>r.top) issues.push('标题与席号 '+seed)
      }
      return {issues,zoom:window.camera.zoom,dimensions:lake.width+'×'+lake.height,sample:lake.dataset.sample}
    },manifest)
    assert.deepEqual(stats.issues,[],JSON.stringify(stats))
    return stats
  }
  await page.waitForFunction(()=>window.camera.zoom>=1.03)
  for (const [width,height] of viewports) {
    await page.setViewportSize({width,height})
    await page.waitForFunction(()=>document.getElementById('lake').width===Math.min(3840,Math.round(innerWidth*devicePixelRatio)))
    const stats=await geometry()
    await readingFits()
    await checkBar()
    await control('settings')
    await click('#popover summary')
    await panelFits('#popover')
    assert.equal(await el('#popover [role=switch]').count(),5)
    assert.equal(await el('#popover [data-speed]').count(),3)
    await click('#popover summary')
    await page.keyboard.press('Escape')
    assert.ok(await el('#popover').isHidden())
    assert.ok(stats.zoom>=1.03 && stats.zoom<=1.07)
    console.log('通过  全视口双画布、7 项主控单行与声画浮卡、双靴与命中区',width+'×'+height,'画布',stats.dimensions,'湖面采样',stats.sample)
  }
  // 浏览器不提供驱动信息时覆盖原生采样路径。这里仍使用本机实际的光栅器。
  if (process.argv.includes('--native')) {
    const session=await page.context().newCDPSession(page)
    await session.send('Emulation.setDeviceMetricsOverride',{width:1920,height:1080,deviceScaleFactor:2,mobile:false})
    await page.addInitScript(()=>{
      const gl=WebGL2RenderingContext.prototype,get=gl.getExtension
      gl.getExtension=function(name) {
        return name==='WEBGL_debug_renderer_info'?null:get.call(this,name)
      }
      const viewport=gl.viewport
      gl.viewport=function(x,y,w,h) {
        window.fullSurface=w+'×'+h
        return viewport.call(this,x,y,w,h)
      }
    })
    await page.reload()
    await page.waitForFunction(()=>window.camera?.zoom>=1.03)
    const {sample,dimensions}=await geometry()
    assert.equal(sample,'3840×2160')
    assert.equal(dimensions,sample)
    assert.equal(await page.evaluate(()=>window.fullSurface),sample)
    check()
    console.log('通过  驱动信息不可用时，双倍像素密度全分辨率合成、四角非黑与锚点校验',sample)
    return
  }
  for (const id of [1,2,3,4,5,6,7]) {
    const x=await el('.seat[data-id="'+id+'"]').evaluate(b=>b.getBoundingClientRect().left+b.getBoundingClientRect().width/2)
    await page.mouse.click(x,526)
    assert.match(await txt('#sheet h2'),new RegExp('^'+id+' 号'))
    await page.keyboard.press('Escape')
  }
  check()
  console.log('通过  推镜下逐席点击打开对应档案')
  if (process.argv.includes('--fps')) {
    await page.waitForTimeout(4000)
    const samples=await page.evaluate(async()=>{
      const lake=document.querySelector('#lake'),gl=lake.getContext('webgl2')
      const renderer=gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL)
      const button=name=>document.querySelector('[data-do="'+name+'"]').click()
      const fps=times=>Math.round((times.length-1)*10000/(times.at(-1)-times[0]))/10
      const rows=[]
      for (const [name,i] of [['平民','next'],['密谋',1],['狼爪',2],['守护',3],['奶穿',4],['金水',5],['查杀',6],
        ['解药',7],['毒药',8],['加冕',13],['交徽',14],['撕徽',15],['揭票',17],['开枪',21],['开关','reflection']]) {
        const steps=[]
        await new Promise(resolve=>{
          function sample(t) {
            if (!steps.length) {
              if (typeof i==='number') {
                document.querySelector('#bar [data-do=setup]').click()
                document.querySelector('[data-hall=scenes]').click()
                document.querySelector('[data-scene="'+i+'"]').click()
              } else button(i)
            }
            steps.push(t)
            if (i==='reflection' && steps.length===31) {
              document.dispatchEvent(new KeyboardEvent('keydown',{key:'i'}))
            }
            if (t-steps[0]<3200) requestAnimationFrame(sample)
            else resolve()
          }
          requestAnimationFrame(sample)
        })
        rows.push([name,lake.dataset.sample,fps(steps),fps(steps.filter(t=>t-steps[0]>=1200))])
      }
      return {renderer,rows}
    })
    console.log(samples.renderer,'\n身份  镜面采样  含切换帧率  稳态帧率')
    for (const row of samples.rows) console.log(...row)
    check()
    await page.goto(base)
    await el('.seat.speaking').waitFor()
  }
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
  assert.deepEqual(await layers(),['wolf'])
  assert.equal(await el('#chapter .spent').count(),1)
  assert.equal(await el('#chapter .lit').count(),1)
  await page.keyboard.press('i')
  assert.deepEqual(await layers(),[])
  assert.match(await txt('#below'),/他全说中了/)
  await page.keyboard.press('g')
  await page.keyboard.press('i')
  await hidden()
  await page.keyboard.press('g')
  assert.deepEqual(await layers(),[])
  await control('reflection')
  await page.waitForFunction(()=>window.drawn.includes('wolf'))
  assert.deepEqual(await layers(),['wolf'])
  await control('next')
  await page.waitForFunction(()=>window.drawn.includes('villager'))
  await control('back')
  await page.waitForFunction(()=>window.drawn.includes('wolf'))
  console.log('通过  狼人和平民切席、双瓶亮灭、I 键与控条、盲猜强制禁用并保留导演选择')
  await el('[data-id="3"]').hover()
  const water=await page.screenshot({clip:{x:300,y:562,width:450,height:235}})
  await page.waitForTimeout(380)
  assert.ok(!water.equals(await page.screenshot({clip:{x:300,y:562,width:450,height:235}})))
  await seat(3)
  assert.match(await txt('#sheet'),/狼人/)
  assert.match(await txt('#sheet'),/历轮投票与收票/)
  await control('view')
  assert.equal(await txt('#below'),'')
  await hidden()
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
  const shots={
    2:['claw'],3:['aegis'],4:['aegis','elixir','shatter'],5:['astrolabe','check-gold'],
    6:['astrolabe','check-crimson'],7:['elixir'],8:['venom'],13:['emblem'],14:['emblem'],
    15:['emblem','emblem-shatter'],21:['muzzle']
  }
  // 按大厅中显示的顺序验证，最后由和局终幕直接重开。
  await control('scenes')
  const order=await el('#scenes [data-scene]').evaluateAll(nodes=>nodes.map(n=>Number(n.dataset.scene)))
  assert.equal(new Set(order).size,scenes.length)
  for (const i of order) {
    await scene(i)
    const f=highlight(i).frame
    assert.equal(await effect(),f.observer?.fx || f.fx || f.phase,scenes[i][0])
    // 以真正到达的动画帧为准，避免在 0.73 秒毒雾破水前读取上一帧。
    await page.waitForFunction(()=>window.camera.age>=.72)
    if (i!==0 && i!==22 && i!==23) {
      const expected=[...(shots[i] || []),'smoke-sprite'].map(name=>'fx-'+name).sort()
      await page.waitForFunction(names=>names.every(name=>window.sceneFilm.has(name)),expected)
      const actual=await page.evaluate(()=>[...window.sceneFilm].sort())
      assert.deepEqual(actual,expected,scenes[i][0])
    }
    check()
    seen.push(scenes[i][0])
    if (i===0) {
      await hearing('judge-night.wav')
      await page.keyboard.press('v')
      const count=voices.length
      await page.keyboard.press('r')
      assert.equal(await el('#voice').evaluate(v=>v.paused && !v.getAttribute('src')),true)
      await page.keyboard.press('v')
      assert.equal(voices.length,count)
      await page.keyboard.press('r')
      await hearing('judge-night.wav')
    }
    if (i>=1 && i<=8) assert.equal(await el('#voice').getAttribute('src'),null)
    if (i===1) assert.equal(await el('.wolf-lines b').count(),2)
    if (i===16) await verifyThinking()
    if (i===20) assert.equal(await txt('.seat[data-id="3"] .exit'),'2天放逐')
    if (i===21) assert.equal(await txt('.seat[data-id="8"] .exit'),'1天枪决')
    const art={1:'wolf',2:'wolf',3:'guard',4:'witch',5:'seer',6:'seer',7:'witch',8:'witch',10:'witch',21:'hunter'}[i]
    if (art) assert.equal((await layers()).at(-1),art,scenes[i][0])
    if (i===1 || i===2) assert.deepEqual(await layers(),['wolf','wolf'])
    if (i!==22 && !f.result) await geometry()
    if (i===3 || i===23) {
      const coats=await page.evaluate(()=>window.drawn.filter(n=>n.startsWith('coat-')))
      assert.equal(new Set(coats).size,i===3?7:8)
      if (i===3) assert.ok(await page.evaluate(()=>window.drawn.includes('pose-guard')))
    }
    if (i===2) {
      await control('view')
      assert.equal(await effect(),'night')
      await hidden()
      assert.equal(await el('.seat.speaking').count(),0)
      assert.doesNotMatch(await txt('#stage'),/狼队|刀票|刀落|仅导演/)
      await control('next')
      assert.equal(await effect(),'dawn')
      await hearing('judge-dawn-loss.wav')
      await control('view')
    }
    if (i===10) {
      await page.waitForFunction(()=>document.querySelector('#voice').currentTime>=2.1 && document.querySelector('#surface').innerText.includes('女巫'))
      assert.match(await txt('#surface'),/女巫/)
      await click('#parts [data-part="3"]')
      await page.waitForFunction(()=>window.sprites.some(s=>s.seed===1 && s.reaction>0))
      assert.ok(await el('#voice').evaluate(v=>v.currentTime>=7.1 && v.currentTime<9))
      await click('#parts [data-part="0"]')
      assert.ok(await el('#voice').evaluate(v=>v.currentTime<1.5))
      await page.keyboard.press('v')
      assert.equal(await el('#voice').evaluate(v=>v.muted),true)
      assert.equal(await el('[data-do=effects]').getAttribute('aria-checked'),'true')
      await page.keyboard.press('m')
      assert.equal(await el('[data-do=effects]').getAttribute('aria-checked'),'false')
      await control('voice')
      assert.equal(await el('#voice').evaluate(v=>v.muted),false)
      assert.equal(await el('[data-do=effects]').getAttribute('aria-checked'),'false')
      await control('effects')
    }
    if (i===10) {
      await control('back')
      await page.waitForFunction(()=>window.sprites.some(s=>s.name==='pose-speak-scarlet' && s.alpha>.02 && s.alpha<.98))
      await geometry()
      await page.waitForFunction(()=>window.seenPoses.has('pose-speak-scarlet'))
    }
    if (i===20) {
      await control('next')
      await page.waitForFunction(()=>window.seenPoses.has('pose-last'))
      await geometry()
      await control('next')
      await page.waitForFunction(()=>window.sprites.some(s=>s.name==='empty' && s.seed===3 && s.alpha>.99))
    }
    if (i===17) {
      assert.equal(await el('.sheriff .plate [data-icon=冠]').count(),1)
      assert.match(await txt('.sheriff .state'),/→ .*号 ×1.5/)
      await page.waitForFunction(()=>Number(getComputedStyle(document.querySelector('.sheriff .state')).opacity)>.95)
    }
    if (i===19) assert.match(await txt('#scores'),/2号改投3号/)
    if (i===22) {
      await hidden()
      assert.equal(await el('.seat.legal').count(),6)
      await seat(5)
      assert.match(await txt('#error'),/守5号/)
      await control('view')
      await hidden()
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
      assert.match(await txt('#notice'),/规则定案.*空守/)
    }
    if(i===23) {
      assert.equal(await el('.seat').count(),12)
      await seat(12)
      assert.match(await txt('#sheet h2'),/12 号/)
      await control('close')
    }
    if (f.result) {
      assert.equal(await el('.role').count(),f.config.n)
      assert.match(await el('#report').textContent(),/逐夜行动与实际死因/)
      assert.equal(await txt('.declaration h2'),f.result)
      assert.deepEqual(await layers(),[])
      if (f.result==='狼人胜') {
        const pack=Object.values(f.roles).filter(role=>role==='狼人')
        await page.waitForFunction(n=>window.drawn.filter(name=>name==='wolf').length===n,pack.length)
        assert.ok(await el('.role').evaluateAll(list=>list.every(node=>Number(getComputedStyle(node).opacity)>.99)))
        assert.deepEqual(await layers(),pack.map(()=>'wolf'))
      }
    }
  }
  assert.deepEqual(await page.evaluate(()=>[...window.seenPoses].sort()),
    manifest.filter(a=>a.file.startsWith('pose-')).map(a=>a.file.split('.')[0]).sort())
  assert.deepEqual(await page.evaluate(()=>[...window.film].sort()),fxFiles)
  assert.deepEqual(await page.evaluate(()=>window.filmErrors),[])
  console.log('通过  核心动作逐幕实绘、11 张大特效本体和镜像双实例、四格粒子批绘、公开夜幕零特效')
  const pans=await page.evaluate(()=>window.panners.map(p=>p.pan.value))
  assert.ok(pans.some(x=>x<-.4) && pans.some(x=>x>.4) && pans.every(x=>Math.abs(x)<=.72))
  console.log('通过  清单全部解码、九种姿态实际绘制、双侧席位声像')
  console.log('通过  六种倒影实际绘制、双狼同幕、八种背影、盲猜与真人共屏/私屏零身份纹理绘制')
  console.log('通过  公开夜幕与真人私屏无震屏、闪帧、染色及行动定位，狼人胜全席翻牌后绘制狼群')
  console.log('通过  '+seen.length+' 个场景逐一点击、语音翻句、静音、改票、真人点选与三次纠错、三种终局')
  if (process.argv.includes('--fx')) return check()
  await page.waitForFunction(()=>Number(getComputedStyle(document.querySelector('#report')).opacity)>.95)
  await page.evaluate(()=>window.finishedClips=[])
  await control('restart')
  assert.equal(await effect(),'night')
  await page.waitForFunction(()=>document.querySelector('#stage').dataset.fx==='plot')
  assert.ok(await page.evaluate(()=>window.finishedClips.some(t=>Math.abs(t-3.44)<.05)))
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
  assert.equal(await el('[data-key=focus]').getAttribute('aria-checked'),'true')
  await click('[data-key=perspective][data-value=blind]')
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
  await page.goto(base+'?debug=1')
  await el('#sheet.debug [data-sim]').first().waitFor()
  await checkBar()
  assert.equal(await el('[data-sim]').count(),8)
  await control('scenes')
  await click('.audit summary')
  await page.keyboard.press('g')
  assert.match(await txt('.audit'),/绝对隔离通过/)
  assert.equal(await el('.audit .fail').count(),0)
  assert.equal(await el('#sheet [data-role][aria-disabled=true]').count(),6)
  await clickLocked('[data-role="狼人"]')
  assert.match(await txt('#notice'),/学生盲猜/)
  await control('debug')
  assert.equal(await el('#sheet [data-event="入夜"]').count(),3)
  await page.keyboard.press('g')
  await page.keyboard.press('b')
  assert.ok(await el('#stage').evaluate(b=>b.classList.contains('bright-board')))
  await control('bright')
  assert.ok(!await el('#stage').evaluate(b=>b.classList.contains('bright-board')))
  await click('#popover [data-speed="2"]')
  assert.equal(await el('#voice').evaluate(v=>v.playbackRate),2)
  await page.keyboard.press('d')
  for (const value of [.5,1,2]) {
    await click('#sheet [data-speed="'+value+'"]')
    assert.equal(await el('#voice').evaluate(v=>v.playbackRate),value)
  }
  await click('#sheet [data-do=pin]')
  await control('scenes')
  await click('#sheet [data-scene="10"]')
  await page.waitForFunction(()=>!document.querySelector('#voice').paused)
  assert.equal(await el('#voice').evaluate(v=>v.playbackRate),2)
  await click('#dock [data-speed="0.5"]')
  assert.equal(await el('#voice').evaluate(v=>v.playbackRate),.5)
  await click('#dock [data-speed="2"]')
  await el('#sheet').waitFor({state:'hidden'})
  await el('#dock').waitFor()
  await control('debug')
  const {simulations}=await import('../js/sim-scenarios.js')
  for (const [i,[mode]] of simulations.entries()) {
    await click('[data-sim="'+mode+'"]')
    assert.equal(await el('.seat').count(),i+5)
    assert.equal(await effect(),'night')
    assert.match(await txt('#dock output'),new RegExp('^1 / '+new Director(mode).frames.length+' 幕$'))
    if (mode==='split') await page.waitForFunction(()=>document.querySelector('#stage').dataset.fx==='plot')
    await page.keyboard.press('d')
    assert.equal(await el('#sheet .transport input').getAttribute('max'),String(new Director(mode).frames.length))
    if (mode==='full') {
      const reveal=new Director(mode).frames.find(f=>f.phase==='reveal' && f.kind==='vote')
      await el('#sheet .track input').fill(String(reveal.seq))
      await page.waitForFunction(()=>Number(getComputedStyle(document.querySelector('.seat .state:not(:empty)')).opacity)>.95)
      const clear=await page.evaluate(()=>['.plate','.state:not(:empty)'].every(selector=>{
        const boxes=[...document.querySelectorAll('.seat '+selector)].map(n=>n.getBoundingClientRect())
        return boxes.length && boxes.every((r,i)=>r.left>=0 && r.right<=innerWidth && (!i || boxes[i-1].right<=r.left))
      }))
      assert.ok(clear)
    }
    if (mode==='clash') {
      const long=new Director(mode).frames.find(f=>f.phase==='speak' && f.line.length>38)
      await el('#sheet .track input').fill(String(long.seq))
      await page.keyboard.press('Escape')
      const line=()=>el('#surface .lines [aria-current=true]').textContent()
      const first=await line()
      await click('#parts [data-part="1"]')
      assert.notEqual(await line(),first)
      await click('#parts [data-part="0"]')
      assert.equal(await line(),first)
      await page.keyboard.press('d')
    }
    await click('#sheet [data-event="终局"]')
    assert.equal(await effect(),'finale')
    assert.equal(await txt('.declaration h2'),new Director(mode).frames.at(-1).result)
  }
  const slider=el('#sheet .track input'),rect=await slider.boundingBox()
  await page.mouse.move(rect.x+rect.width-7,rect.y+rect.height/2)
  await page.mouse.down()
  await page.mouse.move(rect.x+rect.width*.4,rect.y+rect.height/2,{steps:8})
  await page.mouse.up()
  const pos=Number(await slider.inputValue())
  assert.ok(pos>25 && pos<32)
  assert.ok(await slider.evaluate(el=>parseFloat(el.style.getPropertyValue('--progress'))>30))
  assert.match(await txt('#sheet .preview'),/第 \d+ 幕 · .+/)
  await click('#sheet [data-event="开枪"]')
  assert.equal(await effect(),'shot')
  await click('#sheet [data-do=pin]')
  await page.keyboard.press('i')
  assert.equal(await button.getAttribute('aria-checked'),'false')
  await control('scenes')
  for (const [role,asset] of Object.entries({狼人:'wolf',预言家:'seer',女巫:'witch',猎人:'hunter',守卫:'guard',平民:'villager'})) {
    await click('#sheet [data-role="'+role+'"]')
    await page.waitForFunction(asset=>window.drawn.includes(asset),asset)
    await el('#sheet').waitFor({state:'hidden'})
    await page.keyboard.press('Tab')
  }
  await click('#sheet [data-scene="22"]')
  await page.keyboard.press('g')
  await checkBar()
  await control('scenes')
  await click('.audit summary')
  assert.match(await txt('.audit summary'),/真人共屏.*绝对隔离通过/)
  assert.equal(await el('.audit .fail').count(),0)
  await page.keyboard.press('Escape')
  await el('#sheet').waitFor({state:'hidden'})
  await page.keyboard.press('l')
  const moving=await page.evaluate(()=>{
    const sheet=document.querySelector('#sheet')
    const slide=sheet.getAnimations()[0]?.effect.getKeyframes()[0].transform
    document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}))
    const out=sheet.getAnimations()[0]?.effect.getKeyframes().at(-1).transform
    for (const key of ['d','l','s','Escape','l']) document.dispatchEvent(new KeyboardEvent('keydown',{key}))
    return [slide,out]
  })
  assert.ok(moving.every(x=>x?.includes('translateX')))
  await page.waitForTimeout(550)
  assert.ok(await el('#sheet.log').isVisible())
  await page.keyboard.press('s')
  await click('[data-key=n][data-value="5"]')
  await page.waitForTimeout(800)
  const changes=await page.evaluate(async()=>{
    const x=()=>parseFloat(document.querySelector('#seats [data-id="5"]').style.left)
    const measure=[x()]
    document.querySelector('[data-key=n][data-value="12"]').click()
    measure.push(x())
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
    measure.push(x())
    return measure
  })
  assert.equal(changes[0],changes[1])
  assert.ok(changes[2]<changes[0])
  await page.waitForTimeout(850)
  assert.ok(Math.abs(await el('#seats [data-id="5"]').evaluate(b=>parseFloat(b.style.left))-layout(12)[4])<1)
  await page.keyboard.press('Escape')
  check()
  console.log('通过  模拟剧场直开、八局首夜与终局、拖动和节点、停靠与三档倍速、六身份试映、隔离审计')
  console.log('通过  强光白板、双轨静音、分句回听、底栏单行、抽屉进退与快速连切、五至十二席重排')
  await previewBoard()
  await previewLong()
  await previewViews()
  await previewPanels()
  await page.goto(base+'?stream=/game/events&debug=1')
  await el('.seat').first().waitFor()
  assert.ok(await el('#human').isHidden())
  await control('view')
  await seat(5)
  await control('send')
  await page.waitForTimeout(250)
  await checkBar(true)
  assert.ok(await el('#script').isHidden())
  assert.equal(await el('#popover [data-speed],#popover [data-do=pin]').count(),0)
  assert.ok(await el('#sheet').isHidden())
  assert.deepEqual(submitted.choice,{action:'守',target:5})
  assert.equal(submitted.turn,turn.seat.turn.id)
  assert.equal(submitted.v,2)
  check()
  console.log('通过  同源模拟 EventSource 与 POST，浏览器控制台错误 0，页面异常 0')
}).catch(e=>{console.error(e);process.exitCode=1})
