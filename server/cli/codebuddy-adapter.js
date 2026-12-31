import { domesticKey, createSerialGate, invokeCodeBuddy } from './common.js'

// 微信登录模式复用单次轮换的 refreshToken，串行调用并附带冷却以防并发刷新吊销与风控；
// 显式启用静态 API Key（WEREWOLF_CODEBUDDY_USE_API_KEY=1）时直接并发。
const withWeChatSerial = createSerialGate({
  envKey: 'WEREWOLF_CODEBUDDY_COOLDOWN_MS',
  defaultCooldownMs: 1500,
  bypass: domesticKey
})

export function invoke(request) {
  return withWeChatSerial(request.signal, () => invokeCodeBuddy('codebuddy', request))
}
