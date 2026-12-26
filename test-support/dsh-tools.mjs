/**
 * Minimal stand-in for `@deepseek-ai/dsh-tools`: `defineTool` keeps the
 * declared options so tests can read the schema, invoke `execute` with parsed
 * arguments, and exercise `output.render` / `output.presentationMeta`.
 */
export function defineTool(options) {
  return {
    ...options,
    __isTestTool: true,
    parametersJsonSchema: options.parameters,
    output: {
      ...options.output,
      render: options.output?.render ?? (() => []),
      presentationMeta: options.output?.presentationMeta,
    },
  }
}
