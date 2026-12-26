import {validate} from '../../web/js/protocol.js'

export function audit(frame,view) {
  const {goal,errors}=validate(frame.config)
  const tests=[
    ['身份倒影',view.reflectionRole===null && view.reflectionSeat===null && view.observer.role===null],
    ['身份表',!view.identities && (!view.roles || view.phase==='end')],
    ['药瓶',!view.potions],['心声',!view.thoughts && !view.quote && !view.detail],
    ['私屏',!view.seat],
    ['暗投',view.phase!=='waiting' || (!view.ballots.some(b=>b.kind===view.kind) && !view.locked && !view.target)],
    ['夜行',frame.phase!=='night' || (view.fx==='night' && view.line==='天黑了。' &&
      (!view.audio && !view.cues || !frame.observer?.fx && view.audio===frame.audio && view.cues?.[0]?.[1]==='天黑了。') &&
      !['source','target','pack','dialogue','speaker','pair','inspectResult','clash','links','thinking'].some(k=>k in view))]
  ]
  return {goal,tests,valid:!errors.length,isolated:tests.every(([,ok])=>ok)}
}
