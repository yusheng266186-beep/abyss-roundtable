import { invokeCLI } from './common.js'

export function invoke(request) {
  return invokeCLI('codebuddy', request, ({ exec, model, effort, schema, systemPrompt, userPrompt }) =>
    exec(['-p', '--model', model, '--effort', effort, '--tools', 'StructuredOutput', '--max-turns', '5',
      '--no-session-persistence', '--output-format', 'json', '--json-schema', schema,
      '--system-prompt', systemPrompt], userPrompt))
}
