import { readFileSync } from 'node:fs'
import { judgeClip, minimum } from '../web/js/cues.js'

const manifest = JSON.parse(readFileSync(new URL('../web/assets/audio/judge-manifest.json', import.meta.url)))
const lengths = new Map(manifest.map(({ file, duration }) => [file, duration]))

// 只控制已结清画面的停留时间，绝不为行动设定时限。
export function displayMs(frame, duration = 0) {
  const { dialogue, quote, line } = frame.observer || {}
  const text = dialogue ? dialogue.map(d => d.text).join('') : line || frame.line
  const reading = Math.max(text.length, quote?.length || 0) / 6 + 0.6
  const clip = judgeClip(frame, true)?.split('/').at(-1)
  return Math.max(minimum[frame.observer?.fx || frame.fx] || 1600,
    1000 * Math.max(duration, reading, lengths.get(clip) || 0))
}

export class DirectorPace {
  constructor({ mode = 'manual', speed = 1, measure = displayMs } = {}) {
    this.measure = measure
    this.stopped = this.paused = false
    this.setMode(mode)
    this.setSpeed(speed)
  }

  get state() {
    return { mode: this.mode, speed: this.speed, paused: this.paused,
      waiting: !!this.gate, buffered: !!this.buffer, stopped: this.stopped }
  }

  // 更改倍速或暂停时按旧速扣掉已经展示的部分。
  reschedule() {
    clearTimeout(this.timer)
    if (!this.gate) return
    const now = performance.now()
    if (this.clock) this.remaining -= (now - this.clock.start) * this.clock.speed
    this.clock = null
    if (!this.paused && this.mode === 'auto') {
      this.clock = { start: now, speed: this.speed }
      this.timer = setTimeout(() => this.advance(), Math.max(0, this.remaining) / this.speed)
    }
  }

  advance() {
    clearTimeout(this.timer)
    this.clock = null
    this.gate?.resolve()
    this.gate = null
  }

  step() {
    this.stepping = this.paused && !this.buffer
    this.advance()
  }
  pause() { this.paused = true; this.reschedule() }
  resume() {
    this.paused = false
    if (this.held) this.advance()
    else this.reschedule()
  }
  setMode(mode) {
    if (!['auto', 'manual'].includes(mode)) throw new RangeError('节奏模式无效')
    this.mode = mode
    this.reschedule()
  }
  setSpeed(speed) {
    if (![0.5, 1, 2].includes(speed)) throw new RangeError('倍速无效')
    this.speed = speed
    this.reschedule()
  }
  stop() {
    this.stopped = true
    this.advance()
  }

  // 普通幕由生产者等待放行。允许预演时仅提前计算一幕，发布仍须等前幕放行。
  async show(frame, publish, { duration, preload = false, silent = false } = {}) {
    if (this.stopped) return
    if (frame.thinking || frame.seat?.turn || silent) return publish()
    if (this.paused && !this.gate && !this.stepping) {
      this.held = true
      this.gate = Promise.withResolvers()
    }
    if (this.gate) {
      this.buffer = frame
      await this.gate.promise
      this.held = false
      this.buffer = null
      if (this.stopped) return
    }
    this.stepping = false
    if (frame.phase === 'end') return publish()
    this.remaining = this.measure(frame, duration)
    this.gate = Promise.withResolvers()
    const wait = this.gate.promise
    publish()
    this.reschedule()
    if (!preload) await wait
  }
}
