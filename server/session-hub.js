import { randomBytes } from 'node:crypto'
import { project, submit } from '../web/js/protocol.js'

export const token = () => randomBytes(32).toString('base64url')
const stream = enabled => ({ token: enabled ? token() : null, seq: 0, clients: new Set() })

// 复用协议的分阶段白名单。投影产生的倒影状态只属于播放器。
function publicFrame(frame) {
  const { observer, reflectionRole, reflectionSeat, ...fields } = project(frame)
  return fields
}

function packet(frame) {
  return 'id: ' + frame.game + '-' + frame.seq + '\ndata: ' + JSON.stringify(frame) + '\n\n'
}

function disconnect(channel) {
  for (const client of channel.clients) client.end()
  channel.clients.clear()
  channel.token = null
}

export class SessionHub {
  constructor({ game, human = 0, getSeat, atBoundary, onFrame }) {
    this.game = game
    this.human = human
    this.getSeat = getSeat
    this.atBoundary = atBoundary
    this.onFrame = onFrame
    this.directorPeeked = false
    this.locked = new Set()
    this.channels = { director: stream(!human), public: stream(true), seat: stream(human) }
  }

  get directorToken() { return this.channels.director.token }
  get publicToken() { return this.channels.public.token }
  get seatToken() { return this.channels.seat.token }
  get links() {
    const links = {}
    for (const [view, channel] of Object.entries(this.channels)) {
      if (channel.token) links[view] = '/game/events?s=' + channel.token
    }
    return links
  }
  authorize(key) {
    if (key) return Object.keys(this.channels).find(view => this.channels[view].token === key)
  }
  subscribe(key, res) {
    const view = this.authorize(key)
    if (!view) return false
    if (view === 'director') this.directorPeeked = true
    const channel = this.channels[view]
    res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store, no-transform', 'X-Accel-Buffering': 'no', Connection: 'keep-alive' })
    res.flushHeaders?.()
    const clients = channel.clients
    clients.add(res)
    const heartbeat = setInterval(() => res.write(': keepalive\n\n'), 15000)
    heartbeat.unref()
    res.once('close', () => {
      clearInterval(heartbeat)
      clients.delete(res)
    })
    if (channel.latest) res.write(packet(channel.latest))
    return true
  }

  send(view, data) {
    const channel = this.channels[view]
    const frame = { ...data, seq: ++channel.seq }
    channel.latest = frame
    if (view !== 'seat') this.onFrame?.(view, frame)
    if (!channel.clients.size) return
    const message = packet(frame)
    for (const res of channel.clients) res.write(message)
  }

  publish(frame) {
    if (this.closed || frame.game !== this.game) return
    const fields = publicFrame({ ...frame, human: this.human })
    // 真人局仅归档导演轨，永不为它签发直播凭证。
    this.send('director', { ...fields, human: 0, observer: frame.observer })
    if (frame.phase === 'night' && this.nightDay === frame.day) return
    if (frame.phase === 'night') this.nightDay = frame.day
    this.send('public', fields)
    if (this.human) this.sendSeat(fields)
  }

  sendSeat(base, turn) {
    const seat = this.getSeat(this.human, base, turn)
    this.send('seat', { ...base, seat })
  }

  // 白天 turn 只存在于私屏，夜间始终复用同一份入夜暗幕。
  request(turn, base, record) {
    const pending = Promise.withResolvers()
    const fields = publicFrame(base)
    if (base.phase === 'turn') Object.assign(fields, { title: base.title, line: base.line })
    this.pending = { turn, fields, record, resolve: pending.resolve }
    this.sendSeat(fields, turn)
    return pending.promise
  }

  submit(key, body) {
    if (!key || key !== this.seatToken || body?.seat !== this.human) return 403
    if (body.v !== 2 || body.game !== this.game || (body.version !== undefined && body.version !== 2)) return 409
    if (this.locked.has(body.turn)) return 204
    const p = this.pending
    if (!p || p.turn.id !== body.turn) return 409
    const result = submit(p.turn, body.choice, p.turn.attempts)
    if (result.error) {
      p.turn = { ...p.turn, ...result }
      this.sendSeat(p.fields, p.turn)
      return 204
    }
    this.pending = null
    this.locked.add(body.turn)
    p.record(result.choice, typeof body.note === 'string' ? body.note : '')
    // 不回滚到上一位的发言或播报。共同选择继续展示完整资格名单。
    const latest = this.channels.public.latest
    const receipt = p.fields.phase === 'night' ? p.fields :
      latest.thinking || latest.phase === 'waiting' ? latest :
        { ...p.fields, phase: 'ready', line: '已定案。' }
    this.sendSeat(receipt)
    p.resolve(result)
    return 204
  }

  get canTakeover() {
    const frame = this.channels.public.latest
    return !!(frame && !this.closed && !this.human && !this.directorPeeked && !this.pending &&
      frame.phase !== 'end' && this.atBoundary())
  }

  takeover(id) {
    if (!this.canTakeover || !this.channels.public.latest.alive.includes(id)) return false
    disconnect(this.channels.director)
    this.human = id
    this.channels.seat.token = token()
    const current = { ...this.channels.public.latest, human: id }
    // 入夜边界换席只更新落座信息，不再发布第二个入夜事件。
    if (current.phase === 'night') {
      const { fx, ...seating } = current
      this.send('public', { ...seating, phase: 'ready', title: '真人入席', line: id + '号已接管。' })
    } else this.send('public', current)
    this.sendSeat(current)
    return this.links.seat
  }

  // 连续放映时只交接已打开的共屏。旧凭证失效，透视与私屏须按新局重新授权。
  carryPublic(next) {
    next.channels.public.clients = this.channels.public.clients
    this.channels.public.clients = new Set()
  }

  close() {
    this.closed = true
    this.pending?.resolve()
    this.pending = null
    for (const channel of Object.values(this.channels)) disconnect(channel)
  }
}
