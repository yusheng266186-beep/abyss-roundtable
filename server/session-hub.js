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

// 一条完整快照即可重连。慢连接尚未排空又遇到新幕时关闭，禁止无限堆积。
function write(res, message) {
  if (res.writableNeedDrain) {
    res.destroy()
    return false
  }
  res.write(message)
  return true
}

function disconnect(channel) {
  // 主动收回本轨时立即通知播放器清场，普通网络中断仍由浏览器重连。
  for (const client of channel.clients) client.end('event: closed\ndata: {}\n\n')
  channel.clients.clear()
  channel.token = null
}

export class SessionHub {
  constructor({ game, human = 0, pace, directorExpected = false, getSeat, atBoundary, onFrame }) {
    this.game = game
    this.human = human
    this.getSeat = getSeat
    this.atBoundary = atBoundary
    this.onFrame = onFrame
    this.directorExpected = directorExpected && !human
    this.directorPeeked = false
    this.firstDirector = Promise.withResolvers()
    this.locked = new Set()
    this.channels = { director: stream(!human), public: stream(true), seat: stream(human) }
    if (pace) this.setPace(pace)
  }

  // 单独的只读控制事件不占用快照序号，不透露推演、缓冲或交卷状态。
  setPace({ speed, paused }) {
    const event = 'event: pace\ndata: ' + JSON.stringify({ speed, paused }) + '\n\n'
    if (event === this.paceEvent) return
    this.paceEvent = event
    for (const channel of Object.values(this.channels)) {
      for (const client of channel.clients) write(client, event)
    }
  }

  get directorConnected() { return this.channels.director.clients.size > 0 }
  waitForDirector() {
    if (this.directorExpected && !this.directorPeeked && !this.closed) return this.firstDirector.promise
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
    const channel = this.channels[view]
    res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store, no-transform', 'X-Accel-Buffering': 'no', Connection: 'keep-alive' })
    res.flushHeaders?.()
    const clients = channel.clients
    clients.add(res)
    const heartbeat = setInterval(() => write(res, ': keepalive\n\n'), 15000)
    heartbeat.unref()
    res.once('close', () => {
      clearInterval(heartbeat)
      clients.delete(res)
    })
    if (this.paceEvent) write(res, this.paceEvent)
    if (channel.latest && write(res, packet(channel.latest)) && view === 'director') this.peek()
    return true
  }

  peek() {
    this.directorPeeked = true
    this.firstDirector.resolve()
  }

  send(view, data, archive = true) {
    const channel = this.channels[view]
    const frame = { ...data, seq: ++channel.seq }
    channel.latest = frame
    if (archive && view !== 'seat') this.onFrame?.(view, frame)
    if (!channel.clients.size) return
    const message = packet(frame)
    for (const res of channel.clients) {
      if (write(res, message) && view === 'director') this.peek()
    }
  }

  // 在各自已授权的终局快照上追加同一份公开复盘，不把导演内容复制给其他轨。
  publishPostgame(postgame, archive = true) {
    if (this.closed) return
    for (const [view, channel] of Object.entries(this.channels)) {
      if (channel.latest?.phase === 'end') this.send(view, { ...channel.latest, postgame }, archive)
    }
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

  refreshNight(frame) {
    this.sendSeat(publicFrame(frame))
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
    this.pending = { turn, fields, record, submissions: new Set(), resolve: pending.resolve }
    this.sendSeat(fields, turn)
    return pending.promise
  }

  submit(key, body) {
    if (!key || key !== this.seatToken || body?.seat !== this.human) return 403
    if (body.v !== 2 || body.game !== this.game || (body.version !== undefined && body.version !== 2)) return 409
    if (this.locked.has(body.turn)) return 204
    const p = this.pending
    if (!p || p.turn.id !== body.turn) return 409
    // 会话固定局号与席位，当前回合只保留至多三次收件记录。
    const { submissionId } = body
    if (submissionId !== undefined) {
      if (typeof submissionId !== 'string' || !submissionId.trim() || submissionId.length > 128) return 400
      if (p.submissions.has(submissionId)) return 204
      p.submissions.add(submissionId)
    }
    const result = submit(p.turn, body.choice, p.turn.attempts)
    if (result.error) {
      p.turn = { ...p.turn, ...result }
      this.sendSeat(p.fields, p.turn)
      return 204
    }
    this.pending = null
    this.locked.add(body.turn)
    p.record(result.choice, typeof body.note === 'string' ? body.note : '', result.fallback)
    // 不回滚到上一位的发言或播报。共同选择继续展示完整资格名单。
    const latest = this.channels.public.latest
    const receipt = p.fields.phase === 'night' ? p.fields :
      latest.thinking || latest.phase === 'waiting' ? latest :
        { ...p.fields, phase: 'ready', line: '已定案。' }
    const { audio, cues, ...ack } = receipt
    this.sendSeat(ack)
    p.resolve(result)
    return 204
  }

  get canTakeover() {
    const frame = this.channels.public.latest
    return !!(frame && !this.closed && !this.human && !this.directorExpected && !this.directorPeeked && !this.pending &&
      frame.phase !== 'end' && this.atBoundary())
  }

  takeover(id) {
    if (!this.canTakeover || !this.channels.public.latest.alive.includes(id)) return false
    disconnect(this.channels.director)
    this.human = id
    this.channels.seat.token = token()
    const { audio, cues, ...current } = this.channels.public.latest
    current.human = id
    // 入夜不重发暗幕。后续重连和私屏沿用夜色，不重复播报前一幕。
    if (current.phase === 'night') {
      this.channels.public.latest = current
      this.sendSeat(current)
    } else {
      const seating = publicFrame({ ...current, phase: 'ready', title: '真人入席', line: id + '号已接管。' })
      this.send('public', seating)
      this.sendSeat(seating)
    }
    return this.links.seat
  }

  close() {
    this.closed = true
    this.firstDirector.resolve()
    this.pending?.resolve()
    this.pending = null
    for (const channel of Object.values(this.channels)) disconnect(channel)
  }
}
