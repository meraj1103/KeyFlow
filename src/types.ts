export type ProviderCategory = 'LOCAL' | 'LLM' | 'SEARCH' | 'CUSTOM';

export type ApiStyle = 'openai' | 'anthropic' | 'custom';

export interface ProviderDefinition {
  id: string;
  name: string;
  category: ProviderCategory;
  freeTierNote?: string;
  baseUrl: string;
  apiStyle: ApiStyle;
  defaultModel: string;
  keyUrl?: string;
  keyPrefix?: string[];
  envNames?: string[];
  noKeyNeeded?: boolean;
  isSearch?: boolean;
  notes?: string;
}

export type KeyHealth = 'unknown' | 'healthy' | 'cooldown' | 'error';

export interface KeyRecord {
  id: string;
  providerId: string;
  label: string;
  source: 'provider' | 'local' | 'custom' | 'import';
  baseUrl: string;
  apiStyle: ApiStyle;
  model: string;
  enabled: boolean;
  noKeyNeeded: boolean;
  priority: number;
  health: KeyHealth;
  lastError?: string;
  lastStatus?: number;
  lastCheckedAt?: number;
  lastUsedAt?: number;
  cooldownUntil?: number;
  detectedModels?: string[];
  successCount: number;
  failureCount: number;
  /** Safe masked preview stored in metadata (never the full secret). */
  maskedKey: string;
  createdAt: number;
}

export interface SwitchEvent {
  timestamp: number;
  fromKeyId?: string;
  fromLabel?: string;
  toKeyId: string;
  toLabel: string;
  reason: string;
}

export interface ChatMessage {
  role: 'user' | 'assistant' | 'system';
  content: string;
  keyLabel?: string;
  providerName?: string;
  model?: string;
  switchedFrom?: string;
  fileActionsCount?: number;
  fileActionsApplied?: boolean;
  timestamp: number;
}

export interface RouteResult {
  content: string;
  keyId: string;
  keyLabel: string;
  providerId: string;
  providerName: string;
  model: string;
  switchedFrom?: string;
  attempts: number;
}

export interface TestResult {
  ok: boolean;
  status?: number;
  latencyMs: number;
  models?: string[];
  message: string;
}
