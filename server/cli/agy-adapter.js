import { invokeCLI } from './common.js'

export function invoke(request) {
  return invokeCLI('agy', request, ({ exec, model, effort, prompt, schemaFile, timeoutMs }) => {
    return exec(['-p', '-', '--model', model, '--effort', effort,
      '--output-format', 'json', '--json-schema', schemaFile, '--disable-slash-commands',
      '--print-timeout', Math.ceil(timeoutMs / 1000) + 's'], prompt)
  })
}
