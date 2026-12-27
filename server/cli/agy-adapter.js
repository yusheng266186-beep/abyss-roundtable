import { invokeCLI } from './common.js'

export function invoke(request) {
  return invokeCLI('agy', request, ({ exec, model, effort, prompt, schemaFile, timeoutMs }) => {
    const line = JSON.stringify({ event: 'user', message: { content: prompt } }) + '\n'
    return exec(['--model', model, '--effort', effort, '--input-format', 'stream-json',
      '--output-format', 'stream-json', '--json-schema', schemaFile, '--disable-slash-commands',
      '--print-timeout', timeoutMs > 0 ? Math.ceil(timeoutMs / 1000) + 's' : '0s'], line)
  })
}
