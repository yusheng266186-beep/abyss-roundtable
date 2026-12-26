import { invokeCLI } from './common.js'

export function invoke(request) {
  return invokeCLI('agy', request, ({ exec, model, effort, prompt, schemaFile, timeoutMs }) => {
    const pipe = Buffer.byteLength(prompt) > 96 * 1024
    return exec(['-p', pipe ? '-' : prompt, '--model', model, '--effort', effort,
      '--output-format', 'json', '--json-schema', schemaFile, '--disable-slash-commands',
      '--print-timeout', Math.ceil(timeoutMs / 1000) + 's'], pipe ? prompt : '')
  })
}
