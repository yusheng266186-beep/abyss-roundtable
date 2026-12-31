import { createSerialGate, invokeCodeBuddy } from './common.js'

// 海外通道单独排队。子进程只使用经校验的独立主目录，不继承国内凭据。
const withIntlGate = createSerialGate({
  envKey: 'WEREWOLF_CODEBUDDY_INTL_COOLDOWN_MS',
  defaultCooldownMs: 1500
})

export function invoke(request) {
  return withIntlGate(request.signal, () => invokeCodeBuddy('codebuddy-intl', request))
}
