// 在可访问 Metal 与本机回环端口的环境运行 node server/tests/smoke-tts.js。
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { health, stop, synthesize } from '../tts-client.js'

const outputPath = '/tmp/test-tts-stage1.wav'
const text = '[Sigh]1号和12号先别着急，警长手里的1.5票能够左右今天的投票结果。' +
  '[Question-huh]要是最后真的打成1v1，那我想先请昨天临时改票的人解释一下，到底为什么突然转向？'
try {
  const status = await health()
  console.log(status)
  assert.equal(status.ready, true, '本机语音服务未就绪')
  assert.equal(status.model, 'mlx-community/Ming-3.0-tts-0.5B-bf16')
  const result = await synthesize({ text, outputPath, voice: '灵阅川', emotion: '生气' })
  console.log(result)
  assert.equal(result.ok, true)
  assert.equal(result.sampleRate, 44100)
  const { cues, duration } = result
  assert.equal(cues[0][0], 0)
  assert.ok(cues.length >= 2 && cues.length <= 3)
  assert.equal(cues.map(c => c[1]).join(''), text.replace(/\[[\w-]+\]/g, ''))
  for (const [i, [start, caption]] of cues.entries()) {
    assert.ok(start < duration && (!i || start > cues[i - 1][0]) && caption.length)
    assert.ok(Math.abs(start * 44100 - Math.round(start * 44100)) < 1e-6)
  }
  const wav = JSON.parse(execFileSync('python3', ['-c', `
import json, sys, wave
with wave.open(sys.argv[1], 'rb') as f:
    n = f.getnframes()
    samples = f.readframes(n)
    assert len(samples) == n * 2 and any(samples)
    assert f.getnchannels() == 1 and f.getsampwidth() == 2 and f.getcomptype() == 'NONE'
    print(json.dumps(dict(frames=n, sampleRate=f.getframerate(), format="PCM_16")))
`, outputPath]))
  assert.equal(wav.sampleRate, 44100)
  assert.equal(wav.frames / wav.sampleRate, duration)
  console.log(outputPath, wav)
} finally {
  await stop()
}
