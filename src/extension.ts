import * as vscode from 'vscode';
import { KeyStorage } from './storage';
import { KeySwitchSidebarProvider } from './sidebarProvider';
import { selectOrderedCandidates } from './router';
import { getProviderById } from './providers';

export function activate(context: vscode.ExtensionContext): void {
  const storage = new KeyStorage(context);

  const statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 90);
  statusBar.command = 'keyswitch.open';
  statusBar.tooltip = 'KeyFlow AI Router — Click to open panel';
  context.subscriptions.push(statusBar);

  const updateStatusBar = () => {
    const keys = storage.getKeys();
    const ordered = selectOrderedCandidates(keys);
    const activeId = storage.getActiveKeyId();
    const current = keys.find((k) => k.id === activeId && k.enabled) || ordered[0];
    const autoswitch = vscode.workspace.getConfiguration('keyswitch').get<boolean>('autoswitch', true);

    if (!current) {
      statusBar.text = '$(key) KeyFlow: Add key';
    } else {
      const prov = getProviderById(current.providerId);
      const name = prov?.name || current.label;
      statusBar.text = `$(key) ${name}${autoswitch ? ' · Auto' : ''}`;
      statusBar.tooltip = `KeyFlow: ${current.label} (${current.model})\nAutoswitch: ${autoswitch ? 'ON' : 'OFF'}\nHealthy/Ready: ${ordered.length}/${keys.length}`;
    }
    statusBar.show();
  };

  const provider = new KeySwitchSidebarProvider(context, storage, updateStatusBar);
  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider(KeySwitchSidebarProvider.viewType, provider, {
      webviewOptions: { retainContextWhenHidden: true }
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('keyswitch.open', async () => {
      await vscode.commands.executeCommand('workbench.view.extension.keyswitch-sidebar');
    }),
    vscode.commands.registerCommand('keyswitch.addKey', async () => {
      await vscode.commands.executeCommand('workbench.view.extension.keyswitch-sidebar');
      setTimeout(() => provider.postAction('openAddKey'), 120);
    }),
    vscode.commands.registerCommand('keyswitch.autoDetect', async () => {
      await vscode.commands.executeCommand('workbench.view.extension.keyswitch-sidebar');
      await provider.runAutoDetect();
    }),
    vscode.commands.registerCommand('keyswitch.handoff', async () => {
      await vscode.commands.executeCommand('workbench.view.extension.keyswitch-sidebar');
      await provider.handoffFromClipboard();
    }),
    vscode.commands.registerCommand('keyswitch.openGuide', async () => {
      await vscode.commands.executeCommand('workbench.view.extension.keyswitch-sidebar');
      setTimeout(() => provider.postAction('openGuide'), 120);
    }),
    vscode.commands.registerCommand('keyswitch.testAll', async () => {
      await provider.testAllKeys();
    }),
    vscode.commands.registerCommand('keyswitch.switchNext', async () => {
      const ordered = selectOrderedCandidates(storage.getKeys());
      if (ordered.length < 2) {
        vscode.window.showInformationMessage('KeyFlow: Add at least 2 enabled keys to switch.');
        return;
      }
      const currentId = storage.getActiveKeyId();
      const idx = ordered.findIndex((k) => k.id === currentId);
      const next = ordered[(idx + 1) % ordered.length];
      await storage.setActiveKeyId(next.id);
      provider.postAction('refresh');
      vscode.window.showInformationMessage(`KeyFlow: Switched to ${next.label}`);
    }),
    vscode.commands.registerCommand('keyswitch.resetCooldowns', async () => {
      await storage.resetAllCooldowns();
      provider.postAction('refresh');
      vscode.window.showInformationMessage('KeyFlow: All key cooldowns reset.');
    })
  );

  updateStatusBar();
}

export function deactivate(): void {}
