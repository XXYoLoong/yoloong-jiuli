import { decryptSecret } from '../infrastructure/crypto/secret-box.mjs'
import { OpenAICompatibleGateway } from './openai-compatible-gateway.mjs'
import { DeepSeekResponsesGateway, isDeepSeekProvider } from './deepseek-responses-gateway.mjs'

function webSearchEnabledFor(provider) {
  if (provider) return provider.webSearchEnabled !== false
  return String(process.env.DEEPSEEK_WEB_SEARCH || 'true').toLowerCase() !== 'false'
}

export class ModelGatewayRouter {
  constructor({ platformStore, secret, envFallback = {} }) {
    this.platformStore = platformStore
    this.secret = secret
    this.envFallback = envFallback
  }

  get model() {
    const provider = this.platformStore.listModelProviders().find((item) => item.enabled)
    return provider?.defaultModel || this.envFallback.model || 'deepseek-v4-pro'
  }

  get configured() {
    if (this.envFallback.apiKey) return true
    return this.platformStore.listModelProviders().some((item) => item.enabled && item.apiKeyEnc)
  }

  resolveProvider(modelName) {
    const providers = this.platformStore.listModelProviders().filter((item) => item.enabled)
    const target = String(modelName || '').trim()
    if (target) {
      const matched = providers.find((item) => (
        item.defaultModel === target
        || (Array.isArray(item.models) && item.models.includes(target))
        || item.providerId === target
      ))
      if (matched) return matched
    }
    return providers[0] || null
  }

  credentialsFor(provider) {
    if (provider?.apiKeyEnc) {
      return {
        apiKey: decryptSecret(provider.apiKeyEnc, this.secret),
        baseUrl: provider.baseUrl,
        model: provider.defaultModel,
      }
    }
    if (!provider && this.envFallback.apiKey) {
      return {
        apiKey: this.envFallback.apiKey,
        baseUrl: this.envFallback.baseUrl,
        model: this.envFallback.model,
      }
    }
    return null
  }

  async generate(options) {
    const provider = this.resolveProvider(options.model)
    const credentials = this.credentialsFor(provider)
    const useResponses = isDeepSeekProvider(provider, credentials) && webSearchEnabledFor(provider)

    if (useResponses) {
      const gateway = new DeepSeekResponsesGateway({
        apiKey: credentials?.apiKey || '',
        baseUrl: credentials?.baseUrl || 'https://api.deepseek.com',
        model: options.model || credentials?.model,
      })
      try {
        return await gateway.generate({
          ...options,
          webSearchEnabled: true,
        })
      } catch (error) {
        if (error.code !== 'model_upstream_error') throw error
      }
    }

    const gateway = new OpenAICompatibleGateway({
      apiKey: credentials?.apiKey || '',
      baseUrl: credentials?.baseUrl || 'https://api.deepseek.com',
      model: options.model || credentials?.model,
    })
    return gateway.generate(options)
  }
}
