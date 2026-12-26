import * as vscode from 'vscode';
import * as fs from 'fs';
import { PROVIDERS, getProviderById } from './providers';
import { parseBulkKeys, parseImportFile } from './importer';
import { routeChatWithAutoswitch, selectOrderedCandidates, testKeyConnection } from './router';
import { detectLocalServers, DetectedServer } from './autodetect';
import {
  buildSystemContextPrompt,
  collectWorkspaceContext,
  ContextFlags,
  WorkspaceContextSnapshot
} from './context';
import { unloadPreviousLocalModel } from './modelManager';
import { KeyStorage } from './storage';
import { ApiStyle, ChatMessage, KeyRecord } from './types';
import {
  applyFileActionsToWorkspace,
  parseFileActionsFromResponse
} from './workspaceActions';

function getNonce(): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let out = '';
  for (let i = 0; i < 32; i++) {
    out += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return out;
}

export class KeySwitchSidebarProvider implements vscode.WebviewViewProvider {
  public static readonly viewType = 'keyswitch.mainView';
  private view?: vscode.WebviewView;
  private detectedServers: DetectedServer[] = [];
  private contextSnapshot: WorkspaceContextSnapshot = {
    openFiles: [],
    diagnostics: [],
    gitStatus: [],
    capturedAt: 0
  };
  private contextFlags: ContextFlags = {
    includeActiveFile: true,
    includeGit: true,
    includeDiagnostics: true,
    includeOpenFiles: true,
    includeHandoffNote: true,
    customTaskNote: ''
  };

  constructor(
    private readonly context: vscode.ExtensionContext,
    private readonly storage: KeyStorage,
    private readonly onStateChanged: () => void
  ) { }

  resolveWebviewView(webviewView: vscode.WebviewView): void {
    this.view = webviewView;
    webviewView.webview.options = {
      enableScripts: true,
      localResourceRoots: [vscode.Uri.joinPath(this.context.extensionUri, 'media')]
    };
    webviewView.webview.html = this.getHtml(webviewView.webview);

    webviewView.webview.onDidReceiveMessage(async (msg) => {
      await this.handleMessage(msg);
    });
  }

  public postAction(action: 'openAddKey' | 'openGuide' | 'refresh'): void {
    if (!this.view) return;
    if (action === 'refresh') {
      this.pushState();
      return;
    }
    this.view.webview.postMessage({ type: action });
  }

  public getRouterConfig() {
    const cfg = vscode.workspace.getConfiguration('keyswitch');
    return {
      autoswitch: cfg.get<boolean>('autoswitch', true),
      cooldownSeconds: cfg.get<number>('cooldownSeconds', 60),
      requestTimeoutMs: cfg.get<number>('requestTimeoutMs', 30000)
    };
  }

  public pushState(extra?: { busy?: boolean; toast?: string; toastType?: 'ok' | 'err' }): void {
    this.onStateChanged();
    if (!this.view) return;
    const keys = this.storage.getKeys().sort((a, b) => a.priority - b.priority);
    const ordered = selectOrderedCandidates(keys);
    this.view.webview.postMessage({
      type: 'state',
      providers: PROVIDERS,
      keys,
      detectedServers: this.detectedServers.map((s) => ({
        ...s,
        // Never send raw discovered token to webview UI
        discoveredToken: undefined,
        hasDiscoveredToken: Boolean(s.discoveredToken)
      })),
      activeKeyId: this.storage.getActiveKeyId(),
      nextAutoKeyId: ordered[0]?.id,
      switchEvents: this.storage.getSwitchEvents().slice(0, 10),
      messages: this.storage.getChatHistory(),
      config: this.getRouterConfig(),
      contextSummary: {
        activeFile: this.contextSnapshot.activeFile,
        hasSelection: Boolean(this.contextSnapshot.selectionText),
        openFilesCount: this.contextSnapshot.openFiles.length,
        gitChangedCount: this.contextSnapshot.gitStatus.length,
        diagnosticsCount: this.contextSnapshot.diagnostics.length,
        hasHandoffFile: Boolean(this.contextSnapshot.handoffFileSnippet)
      },
      contextFlags: this.contextFlags,
      ...extra
    });
  }

  public async testAllKeys(): Promise<void> {
    const keys = this.storage.getKeys();
    for (const key of keys) {
      await this.testSingleKey(key.id, false);
    }
    this.pushState({ toast: `Tested ${keys.length} key(s).`, toastType: 'ok' });
  }

  private async testSingleKey(keyId: string, pushAfter = true): Promise<void> {
    const key = this.storage.getKeys().find((k) => k.id === keyId);
    if (!key) return;
    const secret = key.noKeyNeeded ? undefined : await this.storage.getSecret(key.id);
    const res = await testKeyConnection(key, secret, 10000);
    const updated: KeyRecord = {
      ...key,
      health: res.ok ? 'healthy' : 'error',
      lastStatus: res.status,
      lastError: res.ok ? undefined : res.message,
      lastCheckedAt: Date.now(),
      cooldownUntil: res.ok ? undefined : key.cooldownUntil,
      detectedModels: res.ok && res.models?.length ? res.models : key.detectedModels
    };
    await this.storage.updateKey(updated);
    if (pushAfter) {
      this.pushState({
        toast: res.ok ? `${key.label}: ${res.message}` : `${key.label}: ${res.message}`,
        toastType: res.ok ? 'ok' : 'err'
      });
    }
  }

  public async refreshContext(push = true, toast?: string): Promise<void> {
    this.contextSnapshot = await collectWorkspaceContext();
    if (push) {
      this.pushState(toast ? { toast, toastType: 'ok' } : undefined);
    }
  }

  public async handoffFromClipboard(): Promise<void> {
    const clip = (await vscode.env.clipboard.readText()).trim();
    this.contextSnapshot = await collectWorkspaceContext();
    if (clip) {
      this.contextFlags.customTaskNote = clip.slice(0, 4000);
      this.pushState({ toast: 'Loaded task from clipboard + workspace context.', toastType: 'ok' });
    } else {
      this.pushState({ toast: 'Workspace context refreshed (clipboard was empty).', toastType: 'ok' });
    }
  }

  public async runAutoDetect(): Promise<void> {
    this.detectedServers = await detectLocalServers();
    const msg = this.detectedServers.length
      ? `Found ${this.detectedServers.length} running local server(s).`
      : 'No running local AI servers found on default ports.';
    this.pushState({
      toast: msg,
      toastType: this.detectedServers.length ? 'ok' : 'err'
    });
  }

  private async handleMessage(msg: Record<string, unknown>): Promise<void> {
    const type = String(msg.type || '');

    if (type === 'ready') {
      await this.refreshContext(false);
      this.pushState();
      return;
    }

    if (type === 'refreshContext') {
      await this.refreshContext(true, 'Workspace context refreshed.');
      return;
    }

    if (type === 'handoffClipboard') {
      await this.handoffFromClipboard();
      return;
    }

    if (type === 'updateContextFlags' && msg.flags && typeof msg.flags === 'object') {
      const incoming = msg.flags as Partial<ContextFlags>;
      this.contextFlags = {
        ...this.contextFlags,
        ...incoming
      };
      this.pushState();
      return;
    }

    if (type === 'autoDetect') {
      await this.runAutoDetect();
      return;
    }

    if (type === 'connectDetected' && typeof msg.id === 'string') {
      const server = this.detectedServers.find((s) => s.id === msg.id);
      if (!server) return;
      const existing = this.storage
        .getKeys()
        .find((k) => k.baseUrl.replace(/\/+$/, '') === server.baseUrl.replace(/\/+$/, ''));
      if (existing) {
        await this.storage.setActiveKeyId(existing.id);
        await this.storage.updateKey({
          ...existing,
          health: server.status === 'online' ? 'healthy' : existing.health,
          detectedModels: server.models.length ? server.models : existing.detectedModels
        });
        this.pushState({ toast: `Already connected: ${existing.label}. Switched to active.`, toastType: 'ok' });
        return;
      }
      const noKeyNeeded = !server.discoveredToken;
      const added = await this.storage.addKey(
        {
          providerId: server.providerId,
          label: server.name,
          apiKey: server.discoveredToken || '',
          baseUrl: server.baseUrl,
          apiStyle: server.apiStyle,
          model: server.defaultModel,
          source: 'local'
        },
        noKeyNeeded
      );
      await this.storage.updateKey({
        ...added,
        health: server.status === 'online' ? 'healthy' : 'error',
        detectedModels: server.models
      });
      await this.storage.setActiveKeyId(added.id);
      this.pushState({
        toast: `Connected ${added.label} (${server.models.length} model(s) detected).`,
        toastType: 'ok'
      });
      return;
    }

    if (type === 'setKeyModel' && typeof msg.id === 'string' && typeof msg.model === 'string') {
      const existing = this.storage.getKeys().find((k) => k.id === msg.id);
      const oldModel = existing?.model || '';
      const newModel = msg.model.trim();
      await this.storage.updateKeyModel(msg.id, newModel);

      const autoUnload = vscode.workspace
        .getConfiguration('keyswitch')
        .get<boolean>('autoUnloadPreviousModel', true);

      let unloadNote = '';
      if (existing && autoUnload && oldModel && oldModel !== newModel) {
        const res = await unloadPreviousLocalModel(
          existing.providerId,
          existing.baseUrl,
          oldModel,
          newModel
        );
        if (res.unloaded.length) {
          unloadNote = ` · unloaded ${res.unloaded.join(', ')}`;
        }
      }
      this.pushState({ toast: `Model switched to ${newModel}${unloadNote}.`, toastType: 'ok' });
      return;
    }

    if (type === 'openExternal' && typeof msg.url === 'string') {
      const url = msg.url.trim();
      if (url.startsWith('https://') || url.startsWith('http://')) {
        await vscode.env.openExternal(vscode.Uri.parse(url));
      }
      return;
    }

    if (type === 'addProviderKey') {
      const providerId = String(msg.providerId || '');
      const prov = getProviderById(providerId);
      if (!prov) {
        this.pushState({ toast: 'Select a provider first.', toastType: 'err' });
        return;
      }
      const apiKey = String(msg.apiKey || '').trim();
      const bulk = Boolean(msg.bulk);
      const label = String(msg.label || '').trim();
      const model = String(msg.model || prov.defaultModel).trim();
      const baseUrl = String(msg.baseUrl || prov.baseUrl).trim();

      if (bulk && apiKey) {
        const entries = parseBulkKeys(apiKey, prov.id);
        if (!entries.length) {
          this.pushState({ toast: 'No valid keys found in pasted text.', toastType: 'err' });
          return;
        }
        for (const e of entries) {
          await this.storage.addKey({ ...e, model: e.providerId === prov.id ? model : e.model });
        }
        this.pushState({ toast: `Added ${entries.length} key(s).`, toastType: 'ok' });
        return;
      }

      if (!prov.noKeyNeeded && !apiKey) {
        this.pushState({ toast: 'Paste an API key or choose a local no-key provider.', toastType: 'err' });
        return;
      }

      const added = await this.storage.addKey(
        {
          providerId: prov.id,
          label: label || prov.name,
          apiKey,
          baseUrl,
          apiStyle: prov.apiStyle,
          model,
          source: prov.category === 'LOCAL' ? 'local' : 'provider'
        },
        Boolean(prov.noKeyNeeded && !apiKey)
      );
      await this.testSingleKey(added.id, false);
      this.pushState({ toast: `Added ${added.label}.`, toastType: 'ok' });
      return;
    }

    if (type === 'addCustomEndpoint') {
      const baseUrl = String(msg.baseUrl || '').trim();
      if (!baseUrl.startsWith('http://') && !baseUrl.startsWith('https://')) {
        this.pushState({ toast: 'Enter a valid http:// or https:// base URL.', toastType: 'err' });
        return;
      }
      const apiKey = String(msg.apiKey || '').trim();
      const label = String(msg.label || '').trim() || new URL(baseUrl).host;
      const model = String(msg.model || 'auto').trim();
      const apiStyle = (msg.apiStyle === 'anthropic' ? 'anthropic' : 'openai') as ApiStyle;

      const added = await this.storage.addKey(
        {
          providerId: 'custom',
          label,
          apiKey,
          baseUrl,
          apiStyle,
          model,
          source: 'custom'
        },
        !apiKey
      );
      await this.testSingleKey(added.id, false);
      this.pushState({ toast: `Added endpoint ${added.label}.`, toastType: 'ok' });
      return;
    }

    if (type === 'importFile') {
      const uris = await vscode.window.showOpenDialog({
        canSelectMany: false,
        title: 'Import API Keys (.env, .json, .txt)',
        filters: { 'Key files': ['env', 'json', 'txt'], 'All files': ['*'] }
      });
      if (!uris?.length) return;
      const filePath = uris[0].fsPath;
      const content = fs.readFileSync(filePath, 'utf8');
      const fallback = typeof msg.fallbackProviderId === 'string' ? msg.fallbackProviderId : undefined;
      const entries = parseImportFile(content, filePath, fallback);
      if (!entries.length) {
        this.pushState({ toast: 'No recognizable keys found in that file.', toastType: 'err' });
        return;
      }
      for (const entry of entries) {
        await this.storage.addKey(entry);
      }
      this.pushState({ toast: `Imported ${entries.length} key(s) from file.`, toastType: 'ok' });
      return;
    }

    if (type === 'testKey' && typeof msg.id === 'string') {
      await this.testSingleKey(msg.id, true);
      return;
    }

    if (type === 'testAll') {
      await this.testAllKeys();
      return;
    }

    if (type === 'toggleKey' && typeof msg.id === 'string') {
      await this.storage.toggleKey(msg.id);
      this.pushState();
      return;
    }

    if (type === 'deleteKey' && typeof msg.id === 'string') {
      await this.storage.deleteKey(msg.id);
      this.pushState({ toast: 'Key removed.', toastType: 'ok' });
      return;
    }

    if (type === 'setActiveKey') {
      const nextId = typeof msg.id === 'string' && msg.id.trim() ? msg.id.trim() : undefined;
      await this.storage.setActiveKeyId(nextId);
      this.pushState({
        toast: nextId ? 'Key selected.' : 'Auto mode enabled.',
        toastType: 'ok'
      });
      return;
    }

    if (type === 'copyFeedbackInfo') {
      const keysCount = this.storage.getKeys().length;
      const cfg = this.getRouterConfig();
      const info = [
        'KeyFlow Feedback / Debug Info',
        `IDE: ${vscode.env.appName} (${vscode.version})`,
        `Keys configured: ${keysCount}`,
        `Autoswitch: ${cfg.autoswitch ? 'ON' : 'OFF'}`,
        `Cooldown: ${cfg.cooldownSeconds}s`
      ].join('\n');
      await vscode.env.clipboard.writeText(info);
      this.pushState({ toast: 'Debug info copied to clipboard.', toastType: 'ok' });
      return;
    }

    if (type === 'moveKey' && typeof msg.id === 'string' && (msg.dir === 'up' || msg.dir === 'down')) {
      await this.storage.moveKey(msg.id, msg.dir);
      this.pushState();
      return;
    }

    if (type === 'resetCooldowns') {
      await this.storage.resetAllCooldowns();
      this.pushState({ toast: 'Cooldowns cleared.', toastType: 'ok' });
      return;
    }

    if (type === 'toggleAutoswitch') {
      const cfg = vscode.workspace.getConfiguration('keyswitch');
      const current = cfg.get<boolean>('autoswitch', true);
      await cfg.update('autoswitch', !current, vscode.ConfigurationTarget.Global);
      this.pushState({ toast: `Autoswitch ${!current ? 'enabled' : 'disabled'}.`, toastType: 'ok' });
      return;
    }

    if (type === 'applyFileActions' && typeof msg.index === 'number') {
      await this.applyActionsForMessage(msg.index);
      return;
    }

    if (type === 'clearChat') {
      await this.storage.clearChatHistory();
      this.pushState();
      return;
    }

    if (type === 'sendChat' && typeof msg.text === 'string') {
      const text = msg.text.trim();
      if (!text) return;

      const history = this.storage.getChatHistory();
      const userMsg: ChatMessage = { role: 'user', content: text, timestamp: Date.now() };
      history.push(userMsg);
      await this.storage.saveChatHistory(history);
      this.pushState({ busy: true });

      try {
        // Always refresh live workspace context so fallback AI knows the exact task
        this.contextSnapshot = await collectWorkspaceContext();
        const outboundMessages: ChatMessage[] = [
          {
            role: 'system',
            content: buildSystemContextPrompt(this.contextSnapshot, this.contextFlags),
            timestamp: Date.now()
          },
          ...history
        ];

        const result = await routeChatWithAutoswitch(
          this.storage.getKeys(),
          outboundMessages,
          this.getRouterConfig(),
          { getSecret: (id) => this.storage.getSecret(id) },
          {
            onKeyUpdated: (k) => this.storage.updateKey(k),
            onSwitchEvent: (ev) => this.storage.recordSwitchEvent(ev)
          },
          this.storage.getActiveKeyId()
        );

        await this.storage.setActiveKeyId(result.keyId);
        const fileActions = parseFileActionsFromResponse(result.content);
        const updatedHistory = this.storage.getChatHistory();
        const msgIndex = updatedHistory.length;
        updatedHistory.push({
          role: 'assistant',
          content: result.content,
          keyLabel: result.keyLabel,
          providerName: result.providerName,
          model: result.model,
          switchedFrom: result.switchedFrom,
          fileActionsCount: fileActions.length || undefined,
          fileActionsApplied: false,
          timestamp: Date.now()
        });
        await this.storage.saveChatHistory(updatedHistory);
        this.pushState({
          busy: false,
          toast: result.switchedFrom
            ? `Autoswitched: ${result.switchedFrom} → ${result.keyLabel}`
            : fileActions.length
              ? `Ready to apply ${fileActions.length} file/folder change(s).`
              : undefined,
          toastType: 'ok'
        });

        if (fileActions.length > 0) {
          const autoApply = vscode.workspace
            .getConfiguration('keyswitch')
            .get<boolean>('autoApplyFileActions', false);
          if (autoApply) {
            await this.applyActionsForMessage(msgIndex);
          } else {
            const pick = await vscode.window.showInformationMessage(
              `KeyFlow: AI suggested ${fileActions.length} folder/file change(s).`,
              'Apply Changes'
            );
            if (pick === 'Apply Changes') {
              await this.applyActionsForMessage(msgIndex);
            }
          }
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        const updatedHistory = this.storage.getChatHistory();
        updatedHistory.push({
          role: 'assistant',
          content: `Error: ${message}`,
          timestamp: Date.now()
        });
        await this.storage.saveChatHistory(updatedHistory);
        this.pushState({ busy: false, toast: 'Request failed.', toastType: 'err' });
      }
    }
  }

  private async applyActionsForMessage(index: number): Promise<void> {
    const folder = vscode.workspace.workspaceFolders?.[0];
    if (!folder || folder.uri.scheme !== 'file') {
      vscode.window.showErrorMessage('KeyFlow: Open a local workspace folder before applying file changes.');
      return;
    }

    const history = this.storage.getChatHistory();
    const target = history[index];
    if (!target || target.role !== 'assistant') return;

    const actions = parseFileActionsFromResponse(target.content);
    if (!actions.length) {
      this.pushState({ toast: 'No file/folder actions found in that message.', toastType: 'err' });
      return;
    }

    const res = await applyFileActionsToWorkspace(folder.uri.fsPath, actions);
    target.fileActionsCount = actions.length;
    target.fileActionsApplied = true;
    await this.storage.saveChatHistory(history);

    const summaryParts: string[] = [];
    if (res.createdDirs.length) summaryParts.push(`${res.createdDirs.length} folder(s)`);
    if (res.writtenFiles.length) summaryParts.push(`${res.writtenFiles.length} file(s)`);
    const summary = summaryParts.length ? `Created/updated ${summaryParts.join(' and ')}.` : 'No changes written.';
    const skippedNote = res.skipped.length ? ` Skipped ${res.skipped.length}.` : '';
    this.pushState({
      toast: `${summary}${skippedNote}`,
      toastType: res.skipped.length ? 'err' : 'ok'
    });
  }

  private getHtml(webview: vscode.Webview): string {
    const cssUri = webview.asWebviewUri(vscode.Uri.joinPath(this.context.extensionUri, 'media', 'webview.css'));
    const jsUri = webview.asWebviewUri(vscode.Uri.joinPath(this.context.extensionUri, 'media', 'webview.js'));
    const nonce = getNonce();

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}';">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <link rel="stylesheet" href="${cssUri}">
  <title>KeyFlow</title>
</head>
<body>
  <div id="app"></div>
  <script nonce="${nonce}" src="${jsUri}"></script>
</body>
</html>`;
  }
}
