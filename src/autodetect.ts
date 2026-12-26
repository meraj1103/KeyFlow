import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { ApiStyle } from './types';

export interface DetectedServer {
  id: string;
  providerId: string;
  name: string;
  baseUrl: string;
  apiStyle: ApiStyle;
  status: 'online' | 'needs_key';
  latencyMs: number;
  models: string[];
  defaultModel: string;
  /** Token automatically discovered from local tool config (e.g. ~/.claude/settings.json). */
  discoveredToken?: string;
  sourceNote?: string;
}

interface ProbeTarget {
  providerId: string;
  name: string;
  baseUrl: string;
  defaultModel: string;
  noKeyNeeded: boolean;
}

const DEFAULT_LOCAL_TARGETS: ProbeTarget[] = [
  {
    providerId: 'freellmapi',
    name: 'FreeLLMAPI',
    baseUrl: 'http://127.0.0.1:31415/v1',
    defaultModel: 'auto',
    noKeyNeeded: false
  },
  {
    providerId: 'ollama',
    name: 'Ollama',
    baseUrl: 'http://127.0.0.1:11434/v1',
    defaultModel: 'llama3.2',
    noKeyNeeded: true
  },
  {
    providerId: 'lm-studio',
    name: 'LM Studio',
    baseUrl: 'http://127.0.0.1:1234/v1',
    defaultModel: 'local-model',
    noKeyNeeded: true
  },
  {
    providerId: 'vllm',
    name: 'vLLM',
    baseUrl: 'http://127.0.0.1:8000/v1',
    defaultModel: 'default',
    noKeyNeeded: true
  },
  {
    providerId: 'jan',
    name: 'Jan',
    baseUrl: 'http://127.0.0.1:1337/v1',
    defaultModel: 'default',
    noKeyNeeded: true
  }
];

function readClaudeGatewayToken(): { baseUrl?: string; token?: string } {
  try {
    const settingsPath = path.join(os.homedir(), '.claude', 'settings.json');
    if (!fs.existsSync(settingsPath)) return {};
    const parsed = JSON.parse(fs.readFileSync(settingsPath, 'utf8')) as {
      env?: Record<string, string>;
    };
    const env = parsed.env || {};
    const rawBase = (env.ANTHROPIC_BASE_URL || '').trim().replace(/\/+$/, '');
    const token = (env.ANTHROPIC_AUTH_TOKEN || env.ANTHROPIC_API_KEY || '').trim();
    if (!rawBase || !token) return {};
    const baseUrl = rawBase.endsWith('/v1') ? rawBase : `${rawBase}/v1`;
    return { baseUrl, token };
  } catch {
    return {};
  }
}

async function fetchModelsWithTimeout(
  baseUrl: string,
  token: string | undefined,
  timeoutMs: number
): Promise<{ status: number; models: string[]; latencyMs: number } | undefined> {
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const headers: Record<string, string> = {};
    if (token) headers['Authorization'] = `Bearer ${token}`;
    const res = await fetch(`${baseUrl.replace(/\/+$/, '')}/models`, {
      method: 'GET',
      headers,
      signal: controller.signal
    });
    const latencyMs = Date.now() - started;
    if (res.ok) {
      const data = (await res.json().catch(() => ({}))) as { data?: Array<{ id?: string }> };
      const models = (data.data || [])
        .map((m) => m.id)
        .filter((id): id is string => Boolean(id));
      return { status: res.status, models, latencyMs };
    }
    return { status: res.status, models: [], latencyMs };
  } catch {
    return undefined;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Scan local AI servers concurrently and detect which ones are running
 * plus what models each server exposes.
 */
export async function detectLocalServers(
  customTargets?: ProbeTarget[],
  timeoutMs = 1500
): Promise<DetectedServer[]> {
  const targets = customTargets ?? DEFAULT_LOCAL_TARGETS;
  const claudeCfg = customTargets ? {} : readClaudeGatewayToken();

  const results = await Promise.all(
    targets.map(async (target): Promise<DetectedServer | undefined> => {
      const matchesClaude =
        claudeCfg.baseUrl &&
        claudeCfg.token &&
        target.baseUrl.replace(/\/+$/, '') === claudeCfg.baseUrl.replace(/\/+$/, '');

      const token = matchesClaude ? claudeCfg.token : undefined;
      const probe = await fetchModelsWithTimeout(target.baseUrl, token, timeoutMs);
      if (!probe) return undefined;

      if (probe.status >= 200 && probe.status < 300) {
        return {
          id: `${target.providerId}-${target.baseUrl}`,
          providerId: target.providerId,
          name: target.name,
          baseUrl: target.baseUrl,
          apiStyle: 'openai',
          status: 'online',
          latencyMs: probe.latencyMs,
          models: probe.models,
          defaultModel: probe.models.includes('auto')
            ? 'auto'
            : probe.models[0] || target.defaultModel,
          discoveredToken: token,
          sourceNote: matchesClaude ? 'Token detected from ~/.claude/settings.json' : undefined
        };
      }

      if (probe.status === 401 || probe.status === 403) {
        return {
          id: `${target.providerId}-${target.baseUrl}`,
          providerId: target.providerId,
          name: target.name,
          baseUrl: target.baseUrl,
          apiStyle: 'openai',
          status: 'needs_key',
          latencyMs: probe.latencyMs,
          models: [],
          defaultModel: target.defaultModel
        };
      }

      return undefined;
    })
  );

  return results.filter((r): r is DetectedServer => Boolean(r));
}
