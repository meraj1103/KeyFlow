import { ProviderDefinition } from './types';

export const PROVIDERS: ProviderDefinition[] = [
  // LOCAL
  {
    id: 'freellmapi',
    name: 'FreeLLMAPI',
    category: 'LOCAL',
    freeTierNote: 'local gateway · port 31415',
    baseUrl: 'http://127.0.0.1:31415/v1',
    apiStyle: 'openai',
    defaultModel: 'auto',
    keyPrefix: ['freellmapi-'],
    envNames: ['FREELLMAPI_KEY', 'FREELLMAPI_API_KEY'],
    notes: 'Connects directly to your running FreeLLMAPI Desktop app.'
  },
  {
    id: 'ollama',
    name: 'Ollama',
    category: 'LOCAL',
    freeTierNote: 'no key needed',
    baseUrl: 'http://127.0.0.1:11434/v1',
    apiStyle: 'openai',
    defaultModel: 'llama3.2',
    noKeyNeeded: true,
    notes: 'Runs local models via Ollama. Make sure Ollama is running.'
  },
  {
    id: 'lm-studio',
    name: 'LM Studio',
    category: 'LOCAL',
    freeTierNote: 'no key needed',
    baseUrl: 'http://127.0.0.1:1234/v1',
    apiStyle: 'openai',
    defaultModel: 'local-model',
    noKeyNeeded: true,
    notes: 'Start the Local Server tab in LM Studio (default port 1234).'
  },
  {
    id: 'vllm',
    name: 'vLLM',
    category: 'LOCAL',
    freeTierNote: 'local server · port 8000',
    baseUrl: 'http://127.0.0.1:8000/v1',
    apiStyle: 'openai',
    defaultModel: 'default',
    noKeyNeeded: true
  },
  {
    id: 'jan',
    name: 'Jan',
    category: 'LOCAL',
    freeTierNote: 'no key needed',
    baseUrl: 'http://127.0.0.1:1337/v1',
    apiStyle: 'openai',
    defaultModel: 'default',
    noKeyNeeded: true
  },

  // LLM APIs
  {
    id: 'openrouter',
    name: 'OpenRouter',
    category: 'LLM',
    freeTierNote: 'free models available',
    baseUrl: 'https://openrouter.ai/api/v1',
    apiStyle: 'openai',
    defaultModel: 'openrouter/auto',
    keyUrl: 'https://openrouter.ai/settings/keys',
    keyPrefix: ['sk-or-v1-', 'sk-or-'],
    envNames: ['OPENROUTER_API_KEY']
  },
  {
    id: 'groq',
    name: 'Groq',
    category: 'LLM',
    freeTierNote: 'fast free tier',
    baseUrl: 'https://api.groq.com/openai/v1',
    apiStyle: 'openai',
    defaultModel: 'llama-3.3-70b-versatile',
    keyUrl: 'https://console.groq.com/keys',
    keyPrefix: ['gsk_'],
    envNames: ['GROQ_API_KEY']
  },
  {
    id: 'gemini',
    name: 'Google Gemini',
    category: 'LLM',
    freeTierNote: 'free AI Studio tier',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    apiStyle: 'openai',
    defaultModel: 'gemini-2.5-flash',
    keyUrl: 'https://aistudio.google.com/apikey',
    keyPrefix: ['AIza'],
    envNames: ['GEMINI_API_KEY', 'GOOGLE_API_KEY']
  },
  {
    id: 'cerebras',
    name: 'Cerebras',
    category: 'LLM',
    freeTierNote: 'free tier',
    baseUrl: 'https://api.cerebras.ai/v1',
    apiStyle: 'openai',
    defaultModel: 'llama-3.3-70b',
    keyUrl: 'https://cloud.cerebras.ai/platform/',
    keyPrefix: ['csk-'],
    envNames: ['CEREBRAS_API_KEY']
  },
  {
    id: 'sambanova',
    name: 'SambaNova',
    category: 'LLM',
    freeTierNote: 'free developer tier',
    baseUrl: 'https://api.sambanova.ai/v1',
    apiStyle: 'openai',
    defaultModel: 'Meta-Llama-3.3-70B-Instruct',
    keyUrl: 'https://cloud.sambanova.ai/apis',
    envNames: ['SAMBANOVA_API_KEY']
  },
  {
    id: 'openai',
    name: 'OpenAI',
    category: 'LLM',
    baseUrl: 'https://api.openai.com/v1',
    apiStyle: 'openai',
    defaultModel: 'gpt-4o-mini',
    keyUrl: 'https://platform.openai.com/api-keys',
    keyPrefix: ['sk-proj-', 'sk-'],
    envNames: ['OPENAI_API_KEY']
  },
  {
    id: 'anthropic',
    name: 'Anthropic',
    category: 'LLM',
    baseUrl: 'https://api.anthropic.com/v1',
    apiStyle: 'anthropic',
    defaultModel: 'claude-3-5-sonnet-latest',
    keyUrl: 'https://console.anthropic.com/settings/keys',
    keyPrefix: ['sk-ant-'],
    envNames: ['ANTHROPIC_API_KEY']
  },
  {
    id: 'deepseek',
    name: 'DeepSeek',
    category: 'LLM',
    baseUrl: 'https://api.deepseek.com/v1',
    apiStyle: 'openai',
    defaultModel: 'deepseek-chat',
    keyUrl: 'https://platform.deepseek.com/api_keys',
    envNames: ['DEEPSEEK_API_KEY']
  },
  {
    id: 'mistral',
    name: 'Mistral',
    category: 'LLM',
    freeTierNote: 'free experiment tier',
    baseUrl: 'https://api.mistral.ai/v1',
    apiStyle: 'openai',
    defaultModel: 'mistral-small-latest',
    keyUrl: 'https://console.mistral.ai/api-keys/',
    envNames: ['MISTRAL_API_KEY']
  },
  {
    id: 'together',
    name: 'Together AI',
    category: 'LLM',
    baseUrl: 'https://api.together.xyz/v1',
    apiStyle: 'openai',
    defaultModel: 'meta-llama/Llama-3.3-70B-Instruct-Turbo',
    keyUrl: 'https://api.together.ai/settings/api-keys',
    envNames: ['TOGETHER_API_KEY']
  },
  {
    id: 'fireworks',
    name: 'Fireworks AI',
    category: 'LLM',
    baseUrl: 'https://api.fireworks.ai/inference/v1',
    apiStyle: 'openai',
    defaultModel: 'accounts/fireworks/models/llama-v3p3-70b-instruct',
    keyUrl: 'https://fireworks.ai/account/api-keys',
    keyPrefix: ['fw_'],
    envNames: ['FIREWORKS_API_KEY']
  },
  {
    id: 'cohere',
    name: 'Cohere',
    category: 'LLM',
    freeTierNote: 'free trial key',
    baseUrl: 'https://api.cohere.com/compatibility/v1',
    apiStyle: 'openai',
    defaultModel: 'command-r',
    keyUrl: 'https://dashboard.cohere.com/api-keys',
    envNames: ['COHERE_API_KEY']
  },
  {
    id: 'huggingface',
    name: 'Hugging Face',
    category: 'LLM',
    freeTierNote: 'free inference credits',
    baseUrl: 'https://router.huggingface.co/v1',
    apiStyle: 'openai',
    defaultModel: 'meta-llama/Llama-3.3-70B-Instruct',
    keyUrl: 'https://huggingface.co/settings/tokens',
    keyPrefix: ['hf_'],
    envNames: ['HF_TOKEN', 'HUGGINGFACE_API_KEY']
  },
  {
    id: 'nvidia',
    name: 'NVIDIA NIM',
    category: 'LLM',
    freeTierNote: 'free credits',
    baseUrl: 'https://integrate.api.nvidia.com/v1',
    apiStyle: 'openai',
    defaultModel: 'meta/llama-3.3-70b-instruct',
    keyUrl: 'https://build.nvidia.com/settings/api-keys',
    keyPrefix: ['nvapi-'],
    envNames: ['NVIDIA_API_KEY']
  },
  {
    id: 'github-models',
    name: 'GitHub Models',
    category: 'LLM',
    freeTierNote: 'free with GitHub PAT',
    baseUrl: 'https://models.inference.ai.azure.com',
    apiStyle: 'openai',
    defaultModel: 'gpt-4o-mini',
    keyUrl: 'https://github.com/settings/tokens',
    keyPrefix: ['ghp_', 'github_pat_'],
    envNames: ['GITHUB_TOKEN']
  },
  {
    id: 'xai',
    name: 'xAI (Grok)',
    category: 'LLM',
    baseUrl: 'https://api.x.ai/v1',
    apiStyle: 'openai',
    defaultModel: 'grok-2-latest',
    keyUrl: 'https://console.x.ai/',
    keyPrefix: ['xai-'],
    envNames: ['XAI_API_KEY']
  },
  {
    id: 'perplexity',
    name: 'Perplexity',
    category: 'LLM',
    baseUrl: 'https://api.perplexity.ai',
    apiStyle: 'openai',
    defaultModel: 'sonar',
    keyUrl: 'https://www.perplexity.ai/settings/api',
    keyPrefix: ['pplx-'],
    envNames: ['PERPLEXITY_API_KEY']
  },

  // SEARCH (stored & managed cleanly alongside LLM keys)
  {
    id: 'tavily',
    name: 'Tavily',
    category: 'SEARCH',
    freeTierNote: '1,000 searches/month',
    baseUrl: 'https://api.tavily.com',
    apiStyle: 'custom',
    defaultModel: 'search',
    keyUrl: 'https://app.tavily.com/home',
    keyPrefix: ['tvly-'],
    envNames: ['TAVILY_API_KEY'],
    isSearch: true
  },
  {
    id: 'exa',
    name: 'Exa',
    category: 'SEARCH',
    freeTierNote: '$10 search credits/month',
    baseUrl: 'https://api.exa.ai',
    apiStyle: 'custom',
    defaultModel: 'search',
    keyUrl: 'https://dashboard.exa.ai/api-keys',
    envNames: ['EXA_API_KEY'],
    isSearch: true
  },
  {
    id: 'firecrawl',
    name: 'Firecrawl',
    category: 'SEARCH',
    freeTierNote: '1,000 credits/month',
    baseUrl: 'https://api.firecrawl.dev',
    apiStyle: 'custom',
    defaultModel: 'search',
    keyUrl: 'https://www.firecrawl.dev/app/api-keys',
    keyPrefix: ['fc-'],
    envNames: ['FIRECRAWL_API_KEY'],
    isSearch: true
  },
  {
    id: 'linkup',
    name: 'Linkup',
    category: 'SEARCH',
    freeTierNote: '€5 credits/month',
    baseUrl: 'https://api.linkup.so',
    apiStyle: 'custom',
    defaultModel: 'search',
    keyUrl: 'https://app.linkup.so/api-keys',
    envNames: ['LINKUP_API_KEY'],
    isSearch: true
  },
  {
    id: 'brave-search',
    name: 'Brave Search',
    category: 'SEARCH',
    freeTierNote: 'free monthly credits',
    baseUrl: 'https://api.search.brave.com/res/v1',
    apiStyle: 'custom',
    defaultModel: 'search',
    keyUrl: 'https://api-dashboard.search.brave.com/app/keys',
    keyPrefix: ['BSA'],
    envNames: ['BRAVE_API_KEY'],
    isSearch: true
  },
  {
    id: 'parallel',
    name: 'Parallel',
    category: 'SEARCH',
    freeTierNote: 'no key needed',
    baseUrl: 'https://api.parallel.ai',
    apiStyle: 'custom',
    defaultModel: 'search',
    noKeyNeeded: true,
    isSearch: true
  }
];

export function getProviderById(id: string): ProviderDefinition | undefined {
  return PROVIDERS.find((p) => p.id === id);
}

export function detectProviderFromEnvName(envName: string): ProviderDefinition | undefined {
  const upper = envName.trim().toUpperCase();
  return PROVIDERS.find((p) => p.envNames?.some((n) => upper === n || upper.startsWith(n)));
}

export function detectProviderFromKey(rawKey: string): ProviderDefinition | undefined {
  const key = rawKey.trim();
  if (!key) return undefined;
  // Longest prefix first so sk-or-v1- and sk-ant- match before sk-
  const candidates: Array<{ prefix: string; provider: ProviderDefinition }> = [];
  for (const p of PROVIDERS) {
    for (const prefix of p.keyPrefix ?? []) {
      candidates.push({ prefix, provider: p });
    }
  }
  candidates.sort((a, b) => b.prefix.length - a.prefix.length);
  return candidates.find((c) => key.startsWith(c.prefix))?.provider;
}

export function maskSecret(secret: string): string {
  const s = secret.trim();
  if (!s) return 'no key';
  if (s.length <= 8) return '••••' + s.slice(-2);
  return `${s.slice(0, 4)}••••${s.slice(-4)}`;
}
