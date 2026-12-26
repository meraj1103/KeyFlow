import {
  detectProviderFromEnvName,
  detectProviderFromKey,
  getProviderById,
  maskSecret
} from './providers';
import { ApiStyle, KeyRecord } from './types';

export interface ParsedImportEntry {
  providerId: string;
  label: string;
  apiKey: string;
  baseUrl: string;
  apiStyle: ApiStyle;
  model: string;
  source: 'import' | 'custom' | 'local' | 'provider';
}

function unquote(value: string): string {
  const trimmed = value.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

/**
 * Parse bulk pasted text:
 * - KEY=VALUE (.env lines)
 * - provider:key or label=key
 * - Raw API keys one per line (auto-detected by prefix)
 */
export function parseBulkKeys(text: string, fallbackProviderId?: string): ParsedImportEntry[] {
  const results: ParsedImportEntry[] = [];
  const lines = text.split(/\r?\n/);

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || line.startsWith('//')) continue;

    let label = '';
    let key = '';
    let detected = undefined;

    const eqIdx = line.indexOf('=');
    if (eqIdx > 0 && !line.startsWith('http://') && !line.startsWith('https://')) {
      const envName = line.slice(0, eqIdx).trim().replace(/^export\s+/i, '');
      key = unquote(line.slice(eqIdx + 1));
      if (!key) continue;
      detected = detectProviderFromEnvName(envName) || detectProviderFromKey(key);
      label = envName;
    } else {
      key = unquote(line);
      detected = detectProviderFromKey(key);
    }

    const provider =
      detected || (fallbackProviderId ? getProviderById(fallbackProviderId) : undefined);
    if (!provider) continue;

    results.push({
      providerId: provider.id,
      label: label || provider.name,
      apiKey: key,
      baseUrl: provider.baseUrl,
      apiStyle: provider.apiStyle,
      model: provider.defaultModel,
      source: 'import'
    });
  }

  return results;
}

/**
 * Parse an imported file (.json or .env/.txt).
 */
export function parseImportFile(content: string, filename: string, fallbackProviderId?: string): ParsedImportEntry[] {
  const lower = filename.toLowerCase();
  const trimmed = content.trim();

  if (lower.endsWith('.json') || trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed);
      const entries: ParsedImportEntry[] = [];

      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (typeof item === 'string') {
            entries.push(...parseBulkKeys(item, fallbackProviderId));
          } else if (item && typeof item === 'object') {
            const rawKey = String(item.apiKey || item.api_key || item.key || '').trim();
            if (!rawKey && !item.noKeyNeeded) continue;
            const prov =
              (item.providerId ? getProviderById(String(item.providerId)) : undefined) ||
              (item.provider ? getProviderById(String(item.provider)) : undefined) ||
              detectProviderFromKey(rawKey) ||
              (fallbackProviderId ? getProviderById(fallbackProviderId) : undefined);
            entries.push({
              providerId: prov?.id || 'custom',
              label: String(item.label || item.name || prov?.name || 'Imported'),
              apiKey: rawKey,
              baseUrl: String(item.baseUrl || item.base_url || prov?.baseUrl || '').trim(),
              apiStyle: (item.apiStyle || prov?.apiStyle || 'openai') as ApiStyle,
              model: String(item.model || prov?.defaultModel || 'auto'),
              source: prov ? 'import' : 'custom'
            });
          }
        }
        return entries.filter((e) => Boolean(e.baseUrl));
      }

      if (parsed && typeof parsed === 'object') {
        const obj = parsed as Record<string, unknown>;
        // Handle { keys: [...] } or { env: { ... } }
        if (Array.isArray(obj.keys)) {
          return parseImportFile(JSON.stringify(obj.keys), 'keys.json', fallbackProviderId);
        }
        if (obj.env && typeof obj.env === 'object') {
          const lines = Object.entries(obj.env as Record<string, unknown>)
            .filter(([, v]) => typeof v === 'string')
            .map(([k, v]) => `${k}=${v}`);
          return parseBulkKeys(lines.join('\n'), fallbackProviderId);
        }
        const lines = Object.entries(obj)
          .filter(([, v]) => typeof v === 'string')
          .map(([k, v]) => `${k}=${v}`);
        return parseBulkKeys(lines.join('\n'), fallbackProviderId);
      }
    } catch {
      // Fall through to .env line parser if JSON is malformed
    }
  }

  return parseBulkKeys(content, fallbackProviderId);
}

export function buildKeyRecord(
  id: string,
  entry: ParsedImportEntry,
  priority: number,
  noKeyNeeded = false
): KeyRecord {
  return {
    id,
    providerId: entry.providerId,
    label: entry.label.trim() || 'Key',
    source: entry.source,
    baseUrl: entry.baseUrl.replace(/\/+$/, ''),
    apiStyle: entry.apiStyle,
    model: entry.model.trim() || 'auto',
    enabled: true,
    noKeyNeeded,
    priority,
    health: 'unknown',
    successCount: 0,
    failureCount: 0,
    maskedKey: noKeyNeeded ? 'no key' : maskSecret(entry.apiKey),
    createdAt: Date.now()
  };
}
