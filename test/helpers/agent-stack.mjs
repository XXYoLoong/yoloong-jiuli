import { AgentRuntime } from '../../src/agent-center/runtime/agent-runtime.mjs'
import { AgentRouter } from '../../src/agent-center/router/agent-router.mjs'
import { ConversationMemory } from '../../src/agent-center/memory/conversation-memory.mjs'
import { MessagePipeline } from '../../src/core/pipeline.mjs'

export function buildAgentStack({ platformStore, stateStore, gateway, logger = console }) {
  const memory = new ConversationMemory(stateStore)
  const agentRuntime = new AgentRuntime({ modelGateway: gateway, memory, store: platformStore })
  const agentRouter = new AgentRouter({ store: platformStore, runtime: agentRuntime, logger })
  const pipeline = new MessagePipeline({ store: platformStore, agentRouter, logger })
  return { agentRuntime, agentRouter, pipeline, memory }
}
