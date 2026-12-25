// 共用 24 格刻线。所有色彩随所在画面继承，实心小刻痕只用于药液与星心。
const star='M12 2 14 10 22 12 14 14 12 22 10 14 2 12 10 10Z'
const shield='M12 2 21 6 19 15 12 22 5 15 3 6Z'
const flask='M8 3h8v3H8zM10 6v4l-5 6a3.5 3.5 0 0 0 3 5h8a3.5 3.5 0 0 0 3-5l-5-6V6'
const vial='M9 2h6v3H9zM10 5v4l-4 3v6l6 4 6-4v-6l-4-3V5'
const marks={
  狼人:'M2 4 8 7 12 5 16 7 22 4 19 12 21 14 15 18 12 22 9 18 3 14 5 12ZM6 10 10 13 8 13M18 10 14 13 16 13M10 17h4l-2 2ZM12 5l-1 4',
  预言家:'M1 12Q12 0 23 12 12 24 1 12ZM8 12a4 4 0 1 0 8 0 4 4 0 1 0-8 0M12 1v4m0 14v4M4 5l2 2m12 0 2-2M12 10v4m-2-2h4',
  女巫:'M4 3h6M5 4v5l-3 5v4l5 3 4-2M9 4v5l2 3M4 14h5M14 7h6m-5 1v4l-3 4v3l5 3 5-3v-3l-3-4V8M15 17l4-1M15 1v3m-1-1h3',
  猎人:'M6 15a7.5 7.5 0 1 1 4 4M12 1v6m0 10v6M1 12h6m10 0h6M3 22l-1-2 6-6 2 2-2 3-2-1ZM9 15 20 4M10 13 19 4',
  守卫:shield+'M3 6l9 4 9-4M12 3v18M12 6l-5 6 5 5 5-5Z',
  平民:'M9 7V5a3 3 0 0 1 6 0v2M5 10l4-3h6l4 3ZM7 10l1 9h8l1-9M6 21h12M12 12q-4 5 0 5 3 0 0-5M2 12l2 1m16 0 2-1',
  解药:flask+'M7 15q2-2 5 0t5 0M12 16v3m-1.5-1.5h3',
  解药已用:flask+'M3 22 21 4',
  毒药:vial+'M6 14l6-2 6 2M10 15l4 3m0-3-4 3',
  毒药已用:vial+'M3 22 21 4',
  金水:star+'M5 5l2 2M17 7l2-2M5 19l2-2m10 0 2 2',
  查杀:'M3 3l8 5-2 4 3 9-8-8 2-2ZM21 3l-6 9 3 1-4 6M12 2l1 4',
  结界:shield+'M12 6 9 12l3 5 3-5ZM2 14q10 5 20 0',
  奶穿:'M10 3 3 6l2 9 5 5-1-6 3-4-3-1ZM15 3l6 3-2 9-6 6 3-9-3-1ZM2 19l2-1m16-14 2-2',
  警徽:'M12 1 15 7 22 8 17 13 18 21 12 17 6 21 7 13 2 8 9 7ZM12 8l3 4-3 3-3-3Z',
  撕徽:'M12 2 9 8 2 9l5 5-1 7 5-4-2-4 4-3ZM16 6l6 2-5 5 1 7-5-3 3-5-2-2ZM3 17l-1 2m16-15 2-2',
  遗言:'M12 2q1 3-2 5t2 4q5-1 0-9ZM8 13h8v8H8ZM5 22h14M12 11v3M7 6 5 4m12 2 2-2',
  弃票:'M4 3h12l4 4v13H5V7M16 3v5h4M8 9h4m-4 4h1m5 3h2M2 22 22 2',
  改票:'M3 8h17l-5-5m5 5-4 3M21 16H4l5 5m-5-5 4-3',
  真人:'M8 7a4 4 0 1 1 8 0 4 4 0 1 1-8 0ZM3 21q0-7 9-7t9 7M9 16l3 5 3-5',
  轮次:'M14 3a9 9 0 1 0 7 12A8 8 0 0 1 14 3ZM19 4v6m-3-3h6',
  在场:'M2 13h5l3-8 4 14 3-9 2 3h3',
  屠边:'M4 3v18m16-18v18M9 6h6l-3 6 3 6H9l3-6Z',
  屠城:'M3 21V5h4v4h3V4h4v5h3V5h4v16H3Zm6 0v-5l3-3 3 3v5',
  空轮:'M3 12a9 9 0 1 0 18 0 9 9 0 0 0-18 0ZM12 7v6m0 3v1',
  离场:'M4 6l16 12M20 6 4 18',
  auto:'M7 4 20 12 7 20Z',pause:'M8 5v14M16 5v14',
  back:'M20 12H4m7-7-7 7 7 7',next:'M4 12h16m-7-7 7 7-7 7',
  replay:'M4 11a8 8 0 1 1 2 6M4 5v6h6',
  mute:'M3 9v6h4l5 4V5L7 9ZM16 9q3 3 0 6M19 5q6 7 0 14',
  muted:'M3 9v6h4l5 4V5L7 9ZM16 9l6 6m0-6-6 6',
  view:'M2 12Q12-3 22 12 12 27 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  reflection:'M2 12h20M6 9l6-7 6 7M6 15l6 7 6-7M10 15l2 3 2-3',
  log:'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14',
  setup:'M4 6h16M4 12h16M4 18h16M8 4v4M16 10v4M10 16v4',
  scenes:star+'M17 4h4m-2-2v4',
  debug:'M3 6h18v14H3zM3 10h18M6 6l4-4m2 4 4-4M10 13l5 2-5 2z',
  pin:'M7 3h10M8 3v7l-3 4h14l-3-4V3M12 14v8',
  bright:'M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0M12 1v3m0 16v3M1 12h3m16 0h3M4 4l2 2m12 12 2 2M4 20l2-2M18 6l2-2',
  voice:'M9 6a3 3 0 1 1 6 0v6a3 3 0 1 1-6 0ZM5 11a7 7 0 0 0 14 0M12 18v4m-4 0h8',
  effects:'M2 10v4m4-8v12m4-15v18m4-14v10m4-12v14m4-9v4',
  full:'M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6',fold:'M5 9l7 7 7-7'
}

export function icon(key) {
  if (!Object.hasOwn(marks,key)) return ''
  return '<svg class="etch" data-icon="'+key+'" viewBox="0 0 24 24" aria-hidden="true"><path d="'+marks[key]+'"/></svg>'
}
export function bottles(potions) {
  return ['解药','毒药'].map((name,i)=>{
    const full=i?potions.poison:potions.heal
    const state=name+(full?'一瓶':'已用')
    return '<span class="bottle '+(full?'lit':'spent')+'" title="'+state+'" aria-label="'+state+'">'+
      icon(full?name:state)+'<span>'+state+'</span></span>'
  }).join('')
}

// 外圈二十四道刻纹与内圈日月分层，存活弧只显示已公告的席数。
export function astrolabe(day,dark,alive,n) {
  const face=dark?marks.轮次:marks.bright
  return '<span class="cycle"><svg viewBox="0 0 40 40" aria-hidden="true">'+
    '<circle cx="20" cy="20" r="18.8"/><circle class="dial" cx="20" cy="20" r="16" pathLength="96" stroke-dasharray="1 3"/>'+
    '<path transform="translate(8 8)" d="'+face+'"/></svg>第 '+day+(dark?' 夜':' 天')+'</span>'+
    '<span class="alive"><svg viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="16"/>'+
    '<circle cx="20" cy="20" r="16" pathLength="100" stroke-dasharray="'+alive*100/n+' 100" transform="rotate(-90 20 20)"/>'+
    '<path transform="translate(8 8)" d="'+marks.在场+'"/></svg>存活 '+alive+'/'+n+'</span>'
}
