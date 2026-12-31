// 本机离线回归。AGENT_BROWSER 指向已授权的浏览器助手，所有资源均取本地文件。
const withPage = require(process.env.AGENT_BROWSER || 'agent-browser')
const assert = require('node:assert/strict')
const path = require('node:path')

withPage(async page => {
  const { decisionMatch } = await import('../../tests/fixtures/decision-match.js')
  const { director, guard } = await decisionMatch()
  const frames = director.filter(f => f.observer.decisionNotes?.length || f.observer.action)
  // 用无空格的长句和两个上限长度的标签压测换行，保持真实裁判幕次。
  const stress = { quote:'核对'.repeat(125),tags:['交叉核对昨日发言票型','留意临时改票立场变化'] }
  for (const f of frames.filter(f=>f.day===2)) {
    if (f.phase==='transfer') Object.assign(f.observer,stress)
    if (f.phase==='reveal') Object.assign(f.observer.decisionNotes[0],stress)
  }
  const archiveFrame=frames.find(f=>f.observer.action==='撕徽')
  Object.assign(archiveFrame.observer.nights[0].reasons.knife[0],stress)
  Object.assign(archiveFrame.observer.thoughts.find(t=>t.id===guard && t.kind==='vote'),stress)
  const { game,config } = frames[0]
  const archive = { game,config,status:'stopped',createdAt:Date.now(),frames:{director:frames.length},audioCount:0 }
  const origin = 'http://127.0.0.1:3900/'
  const errors = []
  page.on('pageerror',e => errors.push(e.message))
  page.setDefaultTimeout(10000)
  await page.emulateMedia({reducedMotion:'reduce'})
  await page.addInitScript(() => localStorage.setItem('arena.prefs.v1',JSON.stringify({voiceMuted:true,effectsMuted:true})))
  await page.route('**/*',route => {
    const url = new URL(route.request().url())
    if (url.origin + '/' !== origin) return route.abort()
    const file = url.pathname
    const json = data => route.fulfill({json:data})
    if (file === '/api/auth/bootstrap') return json({csrfToken:'test'})
    if (file === '/api/state') return json({status:'idle',links:{}})
    if (file === '/api/replays') return json([archive])
    if (file === '/api/replays/'+game) return json({frames})
    if (file === '/api/series') return json([])
    if (file === '/cloud-config.json' || file === '/api/health') return json({})
    return route.fulfill({path:path.resolve(__dirname,'..','.'+(file==='/'?'/index.html':file))})
  })
  const click = selector => page.locator(selector).first().click()
  const seek = async find => {
    const index = frames.findIndex(find)
    assert.ok(index>=0)
    await page.locator('#dock .track input').evaluate((input,value) => {
      input.value=value
      input.dispatchEvent(new Event('input',{bubbles:true}))
      input.dispatchEvent(new Event('pointerup',{bubbles:true}))
    },index+1)
  }
  // 在允许滚动的卷面内检查横向越界，文字和各席记录不得穿出本项或互相覆盖。
  const measure = async label => {
    const violations = await page.evaluate(() => {
      const all = (sel,root=document) => [...root.querySelectorAll(sel)].filter(n=>n.getClientRects().length)
      const box = n => n.getBoundingClientRect()
      const id = n => n.id || n.className || n.tagName
      const out=[]
      const overlap = (n,m) => {
        const a=box(n),b=box(m)
        if (Math.min(a.right,b.right)-Math.max(a.left,b.left)>1 && Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>1)
          out.push(['重叠',id(n),id(m)])
      }
      const panel = document.querySelector('#sheet:not([hidden])')
      const root = panel || document.querySelector('#below')
      if (!panel) {
        for (const n of all('#dock,#bar,#surface,#seats .plate,#seats .exit,#seats .vote-tally,#seats .state,#report')) overlap(root,n)
        if (box(root).top<0 || box(root).bottom>innerHeight) out.push(['卷面越界'])
        if (root.scrollHeight>root.clientHeight+1) out.push(['卷外纵溢',root.scrollHeight-root.clientHeight])
        const first=root.querySelector('.decision-item p')
        if (first && first.textContent.length<100 && box(first).top+parseFloat(getComputedStyle(first).lineHeight)>box(root).bottom)
          out.push(['首条正文不可读',box(root).bottom-box(first).top])
      }
      for (const n of [root,...all('#scroll,.decision-grid,.decision-detail,.decision-item,.mind,.mind-heading,.night-reasons,.vote-reasons,.secret,.thought-filters,header,.ballot,.atlas,table',root)]) {
        if (n.scrollWidth>n.clientWidth+1) out.push(['横溢',id(n),n.scrollWidth-n.clientWidth])
        if (n.matches('.decision-grid,.mind') && n.clientHeight<30 && n.scrollHeight>n.clientHeight+1)
          out.push(['卷面过矮',n.clientHeight])
        if (!n.matches('.mind-heading,.decision-item,.decision-grid,.night-reasons,.secret,.thought-filters,header,.vote-reasons .fold-body')) continue
        const children=all(':scope > *',n)
        for (const [i,child] of children.entries()) {
          const r=box(child),p=box(n)
          if (r.left<p.left-1 || r.right>p.right+1 || (!n.matches('.decision-grid') && (r.top<p.top-1 || r.bottom>p.bottom+1)))
            out.push(['穿出',id(n),id(child)])
          for (const sibling of children.slice(i+1)) overlap(child,sibling)
        }
      }
      return out.slice(0,8)
    })
    assert.deepEqual(violations,[],label+JSON.stringify(violations))
  }
  await page.setViewportSize({width:1440,height:900})
  await page.goto(origin+'?boot=test')
  await page.locator('#lake[data-renderer]').waitFor()
  await click('#idle [data-do=live]')
  await click('[data-watch=director]')
  await page.locator('#dock .track input').waitFor()
  for (const [width,height] of [[1440,900],[1024,768],[1280,720],[1920,1080]]) {
    await page.setViewportSize({width,height})
    for (const kind of ['knife','run','stay','elect','vote','revote','guard','inspect','save','shot','transfer','speak']) {
      await seek(f => (f.observer.decisionKind || f.observer.fx || f.phase)===kind)
      await measure(width+kind)
      if (kind==='knife') assert.match(await page.locator('.decision-detail').textContent(),/加时重投.*裁决顺序/)
      if (kind==='vote') assert.equal(await page.locator('.decision-item').count(),12)
      if (process.env.ARENA_SHOTS && ['vote','knife','inspect'].includes(kind))
        await page.screenshot({path:path.join(process.env.ARENA_SHOTS,width+kind+'.png')})
      await click('#below [data-do=thought]')
      await measure(width+kind+'全思')
      if (kind==='vote') {
        await page.locator('.decision-item').last().scrollIntoViewIfNeeded()
        assert.ok(await page.locator('.decision-grid').evaluate(n => n.scrollTop>0))
        if (process.env.ARENA_SHOTS) await page.screenshot({path:path.join(process.env.ARENA_SHOTS,width+'all.png')})
      }
      await click('#below [data-do=thought]')
    }
    await seek(f=>f.day===2 && f.phase==='reveal')
    await measure(width+'长票据')
    await seek(f => f.observer.action==='撕徽')
    await measure(width+'长心声')
    await click('#bar [data-do=log]')
    await page.locator('.night-reasons').first().waitFor()
    await page.locator('#sheet').evaluate(n=>Promise.all(n.getAnimations().map(a=>a.finished)))
    await measure(width+'逐夜暗战')
    if (process.env.ARENA_SHOTS) await page.screenshot({path:path.join(process.env.ARENA_SHOTS,width+'night.png')})
    await click('[data-tab="1"]')
    await page.locator('.vote-reasons').first().waitFor()
    await page.locator('.ballot,.breakdown').evaluateAll(items=>items.forEach(n=>n.open=true))
    await measure(width+'历轮票型')
    await page.locator('.vote-reasons').first().scrollIntoViewIfNeeded()
    if (process.env.ARENA_SHOTS) await page.screenshot({path:path.join(process.env.ARENA_SHOTS,width+'votes.png')})
    await click('#sheet [data-profile="'+guard+'"]')
    await page.locator('.thought-filters').scrollIntoViewIfNeeded()
    await measure(width+'心声轨迹')
    if (process.env.ARENA_SHOTS) await page.screenshot({path:path.join(process.env.ARENA_SHOTS,width+'profile.png')})
    await page.evaluate(()=>{window.outerScroll=document.querySelector('#scroll')})
    for (const filter of ['speech','vote','skill','all']) {
      await click('[data-thought-filter="'+filter+'"]')
      assert.ok(await page.evaluate(group=>{
        const visible=[...document.querySelectorAll('.secret:not([hidden])')]
        return outerScroll===document.querySelector('#scroll') && outerScroll.scrollTop>0 && visible.length &&
          visible.every(n=>group==='all' || n.dataset.thoughtGroup===group)
      },filter))
    }
    await click('#bar [data-do=view]')
    assert.doesNotMatch(await page.locator('body').textContent(),/私措|隐秘取舍|心声轨迹|夜间决策依据|投票依据/)
    await click('#bar [data-do=view]')
    await seek(f=>f.observer.decisionKind==='vote')
    await click('#bar [data-do=thoughts]')
    assert.equal(await page.locator('#below').textContent(),'')
    await click('#bar [data-do=thoughts]')
    await click('#below [data-do=matrix]')
    await page.locator('.vote-reasons').first().waitFor()
    await click('#bar [data-do=view]')
    assert.equal(await page.locator('.vote-reasons,.decision-item,.night-reasons,[data-thought-group]').count(),0)
    await click('#bar [data-do=view]')
    console.log(width+'×'+height+' 舞台收展、夜报、票型、档案筛选与盲猜清场通过')
  }
  assert.deepEqual(errors,[])
}).catch(error=>{console.error(error);process.exitCode=1})
