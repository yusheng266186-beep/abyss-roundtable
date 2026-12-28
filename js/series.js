import {ACTIONS,stripVoiceTags} from './protocol.js'
import {grade,nightRecords,protectedGood,currentRatings} from './scoring.js'

const round=value=>Math.round(value*10)/10
const rate=(hits,total)=>total?hits/total:null
const sum=list=>list.reduce((a,b)=>a+b,0)

function skillCounts(frame) {
  const {roles,history=[]}=frame
  const skills={witchSaves:0,saveUses:0,firstNightSaves:0,witchPoisonWolf:0,witchPoisonGood:0,
    hunterShotWolf:0,hunterShotGood:0,seerKills:0,seerGood:0,focusPairs:0}
  for (const n of nightRecords(frame)) {
    if (n.save) skills.saveUses++
    if (protectedGood(n,roles,'save')) {
      skills.witchSaves++
      if (n.day===1) skills.firstNightSaves++
    }
    if (roles[n.poison] && n.deaths?.some(d=>d.id===n.poison && d.cause==='毒死')) {
      skills[roles[n.poison]==='狼人'?'witchPoisonWolf':'witchPoisonGood']++
    }
    const target=n.check?.target
    if (roles[target]) skills[roles[target]==='狼人'?'seerKills':'seerGood']++
  }
  // 每天至多一对互邀，双方各有一条发言。平票对决不计入。
  const focusDays=new Set()
  for (const {shot,speaker,title,day} of history) {
    if (shot && roles[shot[1]]) skills[roles[shot[1]]==='狼人'?'hunterShotWolf':'hunterShotGood']++
    if (speaker && title?.includes(ACTIONS.focus[0])) focusDays.add(day)
  }
  skills.focusPairs=focusDays.size
  return skills
}

function period(rows) {
  const games=rows.length
  const count=result=>rows.filter(row=>row.result===result).length
  const poisonHits=sum(rows.map(row=>row.skills.witchPoisonWolf))
  const poisonUses=poisonHits+sum(rows.map(row=>row.skills.witchPoisonGood))
  return {games,goodWins:count('好人胜'),wolfWins:count('狼人胜'),draws:count('和局'),
    avgDays:games?round(sum(rows.map(row=>row.days))/games):null,
    poisonHits,poisonUses,poisonRate:rate(poisonHits,poisonUses)}
}

function overview(rows) {
  const split=Math.floor(rows.length/2)
  const skills=Object.fromEntries(Object.keys(rows[0].skills).map(key=>[key,sum(rows.map(row=>row.skills[key]))]))
  const duration=rows.map(row=>row.duration)
  return {...period(rows),totalAudio:sum(rows.map(row=>row.audioCount)),
    totalPostgame:sum(rows.map(row=>row.postgameCount)),
    ...(duration.every(ms=>ms>=0) && {totalDurationMin:round(sum(duration)/60000)}),
    skills,evolution:{first:period(rows.slice(0,split)),second:period(rows.slice(split))}}
}

function rankModels(performances,wolfRatio,memory,efforts) {
  const allWolves=performances.filter(s=>s.role==='狼人')
  const allGood=performances.filter(s=>s.role!=='狼人')
  if (!allGood.length || !allWolves.length || !(wolfRatio>0 && wolfRatio<1)) {
    throw new RangeError('缺少有效阵营或板子比例')
  }
  const total=seats=>sum(seats.map(s=>s.score))
  const globalGoodAvg=total(allGood)/allGood.length,globalWolfAvg=total(allWolves)/allWolves.length
  const models=Map.groupBy(performances,s=>s.model)
  const rows=Array.from(models,([model,seats])=>{
    const scores=seats.map(s=>s.score)
    const games=seats.length,wins=seats.filter(s=>s.won).length
    const wolves=seats.filter(s=>s.role==='狼人')
    const wolfGames=wolves.length,wolfWins=wolves.filter(s=>s.won).length
    const goodGames=games-wolfGames,goodWins=wins-wolfWins
    const tags=new Map()
    for (const seat of seats) for (const tag of seat.tags || []) tags.set(tag,(tags.get(tag) || 0)+1)
    const topTags=[...tags.keys()].sort((a,b)=>tags.get(b)-tags.get(a)).slice(0,3)
    const wolfSum=total(wolves),goodSum=sum(scores)-wolfSum
    const goodAvg=goodGames?round(goodSum/goodGames):null,wolfAvg=wolfGames?round(wolfSum/wolfGames):null
    // 各补一局本阵营的全场均分。保留中间精度，综合分只在最后取整到十分位。
    const goodSmooth=(goodSum+globalGoodAvg)/(goodGames+1)
    const wolfSmooth=(wolfSum+globalWolfAvg)/(wolfGames+1)
    const balanced=goodSmooth*(1-wolfRatio)+wolfSmooth*wolfRatio
    const mvp=seats.filter(s=>s.mvp).length,svp=seats.filter(s=>s.svp).length
    const honorBonus=(8*mvp+3*svp)/games
    const powerScore=round(balanced+honorBonus)
    return {model,effort:efforts[model] || '',games,wins,winRate:rate(wins,games),
      goodGames,goodWins,goodRate:rate(goodWins,goodGames),wolfGames,wolfWins,wolfRate:rate(wolfWins,wolfGames),
      powerScore,avgScore:powerScore,balancedScore:round(balanced),rawAvgScore:round((goodSum+wolfSum)/games),
      goodAvg,wolfAvg,honorBonus,grade:grade(powerScore),mvp,svp,
      maxScore:Math.max(...scores),minScore:Math.min(...scores),scores,topTags,
      lesson:memory[model]?.lessons?.at(-1) || seats.findLast(s=>s.lesson)?.lesson || ''}
  })
  return rows.sort((a,b)=>b.powerScore-a.powerScore || b.mvp-a.mvp || b.winRate-a.winRate ||
    b.maxScore-a.maxScore || a.model.localeCompare(b.model,'en')).map((row,i)=>({rank:i+1,...row}))
}

function honors(board,performances) {
  const best=(kind,title)=>{
    const value=Math.max(...board.map(row=>row[kind]))
    return {kind,title,value,holders:board.filter(row=>row[kind]===value).map(({model})=>({model}))}
  }
  // 全席取最高分，败方也可入选。同分保留全部局次与身份。
  const value=Math.max(...board.map(row=>row.maxScore))
  const holders=performances.filter(s=>s.score===value).map(({matchNo,model,role})=>({matchNo,model,role}))
  return [
    {kind:'champion',title:'总冠军',value:board[0].powerScore,holders:[{model:board[0].model}]},
    best('mvp','MVP 之王'),{kind:'peak',title:'单局最高分',value,holders},best('svp','败方 SVP 之王')
  ].filter(record=>record.value>0)
}

const award=seat=>seat?{id:seat.id,model:seat.model,role:seat.role,score:seat.score,grade:seat.grade}:null

// 仅消费已还原的终局与已发布计数。合集中按局次排列，模型随抽签换座。
export function summarizeSeries(meta,records,{memory={},efforts={}}={}) {
  if (!records.length) throw new RangeError('合集至少需要一局终局录像')
  const performances=[]
  const rows=records.toSorted((a,b)=>a.matchNo-b.matchNo).map(({matchNo,gameId,meta:m,endFrame:f})=>{
    const ratings=currentRatings(f,{createdAt:m?.createdAt})
    if (!ratings?.seats?.[ratings.mvp] || !['好人胜','狼人胜','和局'].includes(f.result)) {
      throw new RangeError('缺少终局判决或评分')
    }
    const {seats,mvp,svp}=ratings
    for (const seat of Object.values(seats)) {
      if (!seat?.model || !Number.isFinite(seat.score)) throw new RangeError('终局席位评分无效')
      const lesson=f.postgame?.find(item=>item.model===seat.model)?.lessons?.at(-1)
      performances.push({...seat,matchNo,mvp:seat.id===mvp,svp:seat.id===svp,lesson:stripVoiceTags(lesson)})
    }
    return {matchNo,gameId,createdAt:m.createdAt,result:f.result,days:f.day,audioCount:m.audioCount ?? 0,
      postgameCount:f.postgame?.length ?? m.postgameCount ?? 0,mvp:award(seats[mvp]),svp:award(seats[svp]),
      mvpComment:seats[mvp].comment,skills:skillCounts(f),duration:Date.parse(m.endedAt)-Date.parse(m.createdAt)}
  })
  const wolfRatio=sum(records.map(({endFrame:{config}})=>config?.wolves/config?.n))/records.length
  const leaderboard=rankModels(performances,wolfRatio,memory,efforts)
  return {meta,overview:overview(rows),leaderboard,records:honors(leaderboard,performances),
    matches:rows.map(({skills,duration,...match})=>match)}
}
