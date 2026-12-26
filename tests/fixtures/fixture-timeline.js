import {timeline as replayTimeline} from '../../web/js/replay-transport.js'

// 自定义盲猜夹具只允许回看已经过的幕。
export function timeline(d,observer,privateSeat=false) {
  const visible=!observer && d.mode==='custom'?d.frames.slice(0,d.furthest+1):d.frames
  return replayTimeline({frames:visible},observer,privateSeat)
}
