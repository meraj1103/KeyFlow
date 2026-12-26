import * as vscode from 'vscode';
import * as crypto from 'crypto';
import { ChatMessage, KeyRecord, SwitchEvent } from './types';
import { ParsedImportEntry, buildKeyRecord } from './importer';
import { getProviderById } from './providers';

const KEYS_META_KEY = 'keyswitch.keysMeta.v1';
const ACTIVE_KEY_ID_KEY = 'keyswitch.activeKeyId.v1';
const SWITCH_EVENTS_KEY = 'keyswitch.switchEvents.v1';
const CHAT_HISTORY_KEY = 'keyswitch.chatHistory.v1';
const SECRET_PREFIX = 'keyswitch.secret.';

export class KeyStorage {
  constructor(private readonly context: vscode.ExtensionContext) {}

  getKeys(): KeyRecord[] {
    const raw = this.context.globalState.get<KeyRecord[]>(KEYS_META_KEY, []);
    return Array.isArray(raw) ? raw : [];
  }

  private async saveKeys(keys: KeyRecord[]): Promise<void> {
    await this.context.globalState.update(KEYS_META_KEY, keys);
  }

  async getSecret(keyId: string): Promise<string | undefined> {
    return this.context.secrets.get(`${SECRET_PREFIX}${keyId}`);
  }

  async addKey(entry: ParsedImportEntry, noKeyNeeded = false): Promise<KeyRecord> {
    const keys = this.getKeys();
    const id = crypto.randomUUID();
    const prov = getProviderById(entry.providerId);
    const effectiveNoKey = noKeyNeeded || Boolean(prov?.noKeyNeeded && !entry.apiKey.trim());
    const nextPriority = keys.length;
    const record = buildKeyRecord(id, entry, nextPriority, effectiveNoKey);

    if (!effectiveNoKey && entry.apiKey.trim()) {
      await this.context.secrets.store(`${SECRET_PREFIX}${id}`, entry.apiKey.trim());
    }
    keys.push(record);
    await this.saveKeys(keys);

    if (!this.getActiveKeyId()) {
      await this.setActiveKeyId(record.id);
    }
    return record;
  }

  async updateKey(updated: KeyRecord): Promise<void> {
    const keys = this.getKeys();
    const idx = keys.findIndex((k) => k.id === updated.id);
    if (idx === -1) return;
    keys[idx] = updated;
    await this.saveKeys(keys);
  }

  async updateKeyModel(keyId: string, model: string): Promise<void> {
    const keys = this.getKeys();
    const target = keys.find((k) => k.id === keyId);
    if (!target) return;
    target.model = model.trim() || target.model;
    await this.saveKeys(keys);
  }

  async deleteKey(keyId: string): Promise<void> {
    const keys = this.getKeys().filter((k) => k.id !== keyId);
    await this.saveKeys(keys);
    await this.context.secrets.delete(`${SECRET_PREFIX}${keyId}`);
    if (this.getActiveKeyId() === keyId) {
      await this.setActiveKeyId(keys[0]?.id);
    }
  }

  async toggleKey(keyId: string): Promise<KeyRecord | undefined> {
    const keys = this.getKeys();
    const target = keys.find((k) => k.id === keyId);
    if (!target) return undefined;
    target.enabled = !target.enabled;
    await this.saveKeys(keys);
    return target;
  }

  async moveKey(keyId: string, direction: 'up' | 'down'): Promise<void> {
    const keys = this.getKeys().sort((a, b) => a.priority - b.priority);
    const idx = keys.findIndex((k) => k.id === keyId);
    if (idx === -1) return;
    const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (swapIdx < 0 || swapIdx >= keys.length) return;
    const tmp = keys[idx];
    keys[idx] = keys[swapIdx];
    keys[swapIdx] = tmp;
    keys.forEach((k, i) => (k.priority = i));
    await this.saveKeys(keys);
  }

  async resetAllCooldowns(): Promise<void> {
    const keys = this.getKeys().map((k) => ({
      ...k,
      cooldownUntil: undefined,
      health: k.health === 'cooldown' ? ('unknown' as const) : k.health,
      lastError: k.health === 'cooldown' ? undefined : k.lastError
    }));
    await this.saveKeys(keys);
  }

  getActiveKeyId(): string | undefined {
    return this.context.globalState.get<string>(ACTIVE_KEY_ID_KEY);
  }

  async setActiveKeyId(keyId: string | undefined): Promise<void> {
    await this.context.globalState.update(ACTIVE_KEY_ID_KEY, keyId);
  }

  getSwitchEvents(): SwitchEvent[] {
    return this.context.globalState.get<SwitchEvent[]>(SWITCH_EVENTS_KEY, []);
  }

  async recordSwitchEvent(event: SwitchEvent): Promise<void> {
    const events = this.getSwitchEvents();
    events.unshift(event);
    await this.context.globalState.update(SWITCH_EVENTS_KEY, events.slice(0, 30));
  }

  getChatHistory(): ChatMessage[] {
    return this.context.globalState.get<ChatMessage[]>(CHAT_HISTORY_KEY, []);
  }

  async saveChatHistory(messages: ChatMessage[]): Promise<void> {
    await this.context.globalState.update(CHAT_HISTORY_KEY, messages.slice(-60));
  }

  async clearChatHistory(): Promise<void> {
    await this.context.globalState.update(CHAT_HISTORY_KEY, []);
  }
}
