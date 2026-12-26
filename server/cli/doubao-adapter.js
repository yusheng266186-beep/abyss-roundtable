import { invokeCLI } from './common.js'

export function invoke(request) {
  return invokeCLI('doubao', request, ({ exec, model, effort, prompt, schema }) =>
    exec(['--model', model, '--effort', effort, '--output-format', 'json', '-p', '-'],
      prompt + '\n请只返回一份符合以下结构的 JSON，不加围栏或解释。\n' + schema,
      { DOUBAO_CLI_NO_UPDATE_CHECK: '1' }))
}
