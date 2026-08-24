import test from 'node:test'
import assert from 'node:assert/strict'
import { extractResponsesOutputText, DeepSeekResponsesGateway } from '../src/model-gateway/deepseek-responses-gateway.mjs'

test('extractResponsesOutputText reads message output_text parts', () => {
  const text = extractResponsesOutputText({
    output: [
      { type: 'web_search_call', status: 'completed' },
      {
        type: 'message',
        content: [{ type: 'output_text', text: 'Python 3.13 is the latest stable release.' }],
      },
    ],
  })
  assert.match(text, /Python 3\.13/)
})

test('DeepSeekResponsesGateway sends web_search tool by default', async () => {
  let capturedBody = null
  const gateway = new DeepSeekResponsesGateway({
    apiKey: 'test-key',
    baseUrl: 'https://api.deepseek.com/v1',
    model: 'deepseek-v4-pro',
    fetchImpl: async (url, options) => {
      capturedBody = JSON.parse(options.body)
      return {
        ok: true,
        json: async () => ({
          status: 'completed',
          model: 'deepseek-v4-pro',
          output: [{ type: 'message', content: [{ type: 'output_text', text: 'hello' }] }],
        }),
      }
    },
  })
  const result = await gateway.generate({
    systemPrompt: 'You are helpful',
    messages: [{ role: 'user', content: 'hi' }],
  })
  assert.equal(result.content, 'hello')
  assert.equal(capturedBody.tools?.[0]?.type, 'web_search')
  assert.equal(capturedBody.tool_choice, 'auto')
})
