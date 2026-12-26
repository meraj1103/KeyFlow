import { getProviderById } from './providers';
import { ChatMessage, KeyRecord, RouteResult, SwitchEvent, TestResult } from './types';

export interface RouterOptions {
  autoswitch: boolean;
  cooldownSeconds: number;
  requestTimeoutMs: number;
}

export interface SecretResolver {
  getSecret(keyId: string): Promise<string | undefined>;
}

export interface RouterStateCallbacks {
  onKeyUpdated(key: KeyRecord): Promise<void> | void;
  onSwitchEvent(event: SwitchEvent): Promise<void> | void;
}

function normalizeBaseUrl(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

function isRetryableStatus(status: number): boolean {
  return status === 401 || status === 402 || status === 403 || status === 408 || status === 429 || status >= 500;
}

function shortError(err: unknown): string {
  if (err instanceof Error) return err.message;
  return String(err);
}

function formatStatusReason(status: number, bodyText: string): string {
  const snippet = bodyText.replace(/\s+/g, ' ').trim().slice(0, 140);
  if (status === 429) return `HTTP 429 Rate limited${snippet ? `: ${snippet}` : ''}`;
  if (status === 401 || status === 403) return `HTTP ${status} Auth/Quota error${snippet ? `: ${snippet}` : ''}`;
  if (status === 402) return `HTTP 402 Insufficient credits`;
  return `HTTP ${status}${snippet ? `: ${snippet}` : ''}`;
}

export function selectOrderedCandidates(keys: KeyRecord[], now = Date.now(), includeSearch = false): KeyRecord[] {
  const eligible = keys.filter((k) => {
    if (!k.enabled) return false;
    if (!includeSearch && k.apiStyle === 'custom') {
      const prov = getProviderById(k.providerId);
      if (prov?.isSearch) return false;
    }
    return true;
  });

  const healthy: KeyRecord[] = [];
  const unknown: KeyRecord[] = [];
  const cooling: KeyRecord[] = [];

  for (const key of eligible) {
    const isCooling = typeof key.cooldownUntil === 'number' && key.cooldownUntil > now;
    if (isCooling) {
      cooling.push(key);
    } else if (key.health === 'healthy') {
      healthy.push(key);
    } else {
      unknown.push(key);
    }
  }

  const byOrder = (a: KeyRecord, b: KeyRecord) => {
    if (a.priority !== b.priority) return a.priority - b.priority;
    if ((a.failureCount || 0) !== (b.failureCount || 0)) return (a.failureCount || 0) - (b.failureCount || 0);
    return a.createdAt - b.createdAt;
  };

  healthy.sort(byOrder);
  unknown.sort(byOrder);
  // Put soonest-expiring cooldown keys first as a last resort if everything is cooling down
  cooling.sort((a, b) => (a.cooldownUntil || 0) - (b.cooldownUntil || 0));

  return [...healthy, ...unknown, ...cooling];
}

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export async function testKeyConnection(key: KeyRecord, secret: string | undefined, timeoutMs = 10000): Promise<TestResult> {
  const started = Date.now();
  const base = normalizeBaseUrl(key.baseUrl);
  const prov = getProviderById(key.providerId);

  if (prov?.isSearch) {
    return {
      ok: Boolean(secret || key.noKeyNeeded),
      latencyMs: Date.now() - started,
      message: secret || key.noKeyNeeded ? 'Search key saved (validated on use).' : 'Missing API key.'
    };
  }

  try {
    if (key.apiStyle === 'anthropic') {
      const headers: Record<string, string> = {
        'content-type': 'application/json',
        'anthropic-version': '2023-06-01'
      };
      if (secret) headers['x-api-key'] = secret;
      const res = await fetchWithTimeout(`${base}/models`, { method: 'GET', headers }, timeoutMs);
      const latencyMs = Date.now() - started;
      if (res.ok) {
        const data = (await res.json().catch(() => ({}))) as { data?: Array<{ id?: string }> };
        const models = (data.data || []).map((m) => m.id).filter((id): id is string => Boolean(id)).slice(0, 12);
        return { ok: true, status: res.status, latencyMs, models, message: `Connected (${latencyMs}ms)` };
      }
      const txt = await res.text().catch(() => '');
      return { ok: false, status: res.status, latencyMs, message: formatStatusReason(res.status, txt) };
    }

    // OpenAI-compatible (Local + Cloud + Custom)
    const headers: Record<string, string> = {};
    if (secret && !key.noKeyNeeded) {
      headers['Authorization'] = `Bearer ${secret}`;
    }
    const res = await fetchWithTimeout(`${base}/models`, { method: 'GET', headers }, timeoutMs);
    const latencyMs = Date.now() - started;

    if (res.ok) {
      const data = (await res.json().catch(() => ({}))) as { data?: Array<{ id?: string }> };
      const models = (data.data || []).map((m) => m.id).filter((id): id is string => Boolean(id)).slice(0, 20);
      return {
        ok: true,
        status: res.status,
        latencyMs,
        models,
        message: models.length ? `Connected · ${models.length} model(s) (${latencyMs}ms)` : `Connected (${latencyMs}ms)`
      };
    }

    const txt = await res.text().catch(() => '');
    return { ok: false, status: res.status, latencyMs, message: formatStatusReason(res.status, txt) };
  } catch (err) {
    return {
      ok: false,
      latencyMs: Date.now() - started,
      message: shortError(err)
    };
  }
}

async function sendSingleRequest(
  key: KeyRecord,
  secret: string | undefined,
  messages: ChatMessage[],
  timeoutMs: number
): Promise<string> {
  const base = normalizeBaseUrl(key.baseUrl);
  const apiMessages = messages.map((m) => ({ role: m.role, content: m.content }));

  if (key.apiStyle === 'anthropic') {
    const systemText = apiMessages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');
    const nonSystem = apiMessages.filter((m) => m.role !== 'system');
    const headers: Record<string, string> = {
      'content-type': 'application/json',
      'anthropic-version': '2023-06-01'
    };
    if (secret) headers['x-api-key'] = secret;

    const payload: Record<string, unknown> = {
      model: key.model || 'claude-3-5-sonnet-latest',
      max_tokens: 2048,
      messages: nonSystem
    };
    if (systemText) payload.system = systemText;

    const res = await fetchWithTimeout(
      `${base}/messages`,
      { method: 'POST', headers, body: JSON.stringify(payload) },
      timeoutMs
    );

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      const err = new Error(formatStatusReason(res.status, text)) as Error & { status?: number };
      err.status = res.status;
      throw err;
    }

    const data = (await res.json()) as { content?: Array<{ type?: string; text?: string }> };
    const text = (data.content || [])
      .filter((part) => part.type === 'text' && part.text)
      .map((part) => part.text)
      .join('');
    return text || '(empty response)';
  }

  // OpenAI-compatible (Local FreeLLMAPI/Ollama/LM Studio + Cloud + Custom)
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (secret && !key.noKeyNeeded) {
    headers['Authorization'] = `Bearer ${secret}`;
  }

  const endpoint = base.endsWith('/chat/completions') ? base : `${base}/chat/completions`;
  const res = await fetchWithTimeout(
    endpoint,
    {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: key.model || 'auto',
        messages: apiMessages,
        stream: false
      })
    },
    timeoutMs
  );

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    const err = new Error(formatStatusReason(res.status, text)) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }

  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string }; text?: string }>;
  };
  const first = data.choices?.[0];
  return first?.message?.content ?? first?.text ?? '(empty response)';
}

export async function routeChatWithAutoswitch(
  keys: KeyRecord[],
  messages: ChatMessage[],
  options: RouterOptions,
  secrets: SecretResolver,
  callbacks: RouterStateCallbacks,
  preferredKeyId?: string
): Promise<RouteResult> {
  const ordered = selectOrderedCandidates(keys);
  if (ordered.length === 0) {
    throw new Error('No enabled AI keys or local endpoints configured. Click "+ Add key" to add one.');
  }

  // If user explicitly picked a preferred key, try it first while still allowing autoswitch on failure
  if (preferredKeyId) {
    const idx = ordered.findIndex((k) => k.id === preferredKeyId);
    if (idx > 0) {
      const [picked] = ordered.splice(idx, 1);
      ordered.unshift(picked);
    }
  }

  const candidates = options.autoswitch ? ordered : [ordered[0]];
  const errors: string[] = [];
  let previousFailedKey: KeyRecord | undefined;
  let lastReason = '';

  for (let i = 0; i < candidates.length; i++) {
    const key = candidates[i];
    const secret = key.noKeyNeeded ? undefined : await secrets.getSecret(key.id);

    try {
      const content = await sendSingleRequest(key, secret, messages, options.requestTimeoutMs);
      const updated: KeyRecord = {
        ...key,
        health: 'healthy',
        lastError: undefined,
        lastStatus: 200,
        lastUsedAt: Date.now(),
        lastCheckedAt: Date.now(),
        cooldownUntil: undefined,
        successCount: (key.successCount || 0) + 1
      };
      await callbacks.onKeyUpdated(updated);

      let switchedFrom: string | undefined;
      if (previousFailedKey) {
        switchedFrom = previousFailedKey.label;
        await callbacks.onSwitchEvent({
          timestamp: Date.now(),
          fromKeyId: previousFailedKey.id,
          fromLabel: previousFailedKey.label,
          toKeyId: updated.id,
          toLabel: updated.label,
          reason: lastReason
        });
      }

      const prov = getProviderById(updated.providerId);
      return {
        content,
        keyId: updated.id,
        keyLabel: updated.label,
        providerId: updated.providerId,
        providerName: prov?.name || 'Custom',
        model: updated.model,
        switchedFrom,
        attempts: i + 1
      };
    } catch (err) {
      const status = (err as { status?: number })?.status;
      const reason = shortError(err);
      const cooldownMs = Math.max(5, options.cooldownSeconds) * 1000;
      const shouldCooldown = status === undefined || isRetryableStatus(status);

      const updated: KeyRecord = {
        ...key,
        health: shouldCooldown ? 'cooldown' : 'error',
        lastError: reason,
        lastStatus: status,
        lastCheckedAt: Date.now(),
        cooldownUntil: shouldCooldown ? Date.now() + cooldownMs : undefined,
        failureCount: (key.failureCount || 0) + 1
      };
      await callbacks.onKeyUpdated(updated);

      previousFailedKey = updated;
      lastReason = reason;
      errors.push(`${key.label}: ${reason}`);

      if (!options.autoswitch) {
        break;
      }
    }
  }

  throw new Error(`All configured keys failed.\n${errors.map((e) => `• ${e}`).join('\n')}`);
}
