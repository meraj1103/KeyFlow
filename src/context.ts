import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';
import { execFile } from 'child_process';
import { WorkspaceContextSnapshot, ContextFlags, buildSystemContextPrompt } from './contextPrompt';

export { WorkspaceContextSnapshot, ContextFlags, buildSystemContextPrompt };

function runGit(cwd: string, args: string[], timeoutMs = 2000): Promise<string> {
  return new Promise((resolve) => {
    execFile('git', args, { cwd, timeout: timeoutMs, windowsHide: true }, (err, stdout) => {
      if (err) {
        resolve('');
        return;
      }
      resolve(stdout.trim());
    });
  });
}

function relativeToWorkspace(uri: vscode.Uri, rootPath?: string): string {
  if (!rootPath) return path.basename(uri.fsPath);
  const rel = path.relative(rootPath, uri.fsPath);
  return rel.startsWith('..') ? path.basename(uri.fsPath) : rel.replace(/\\/g, '/');
}

export async function collectWorkspaceContext(): Promise<WorkspaceContextSnapshot> {
  const folder = vscode.workspace.workspaceFolders?.[0];
  const rootPath = folder?.uri.fsPath;
  const editor = vscode.window.activeTextEditor;

  let activeFile: string | undefined;
  let activeLanguage: string | undefined;
  let selectionText: string | undefined;
  let cursorSnippet: string | undefined;

  if (editor) {
    activeFile = relativeToWorkspace(editor.document.uri, rootPath);
    activeLanguage = editor.document.languageId;
    if (!editor.selection.isEmpty) {
      selectionText = editor.document.getText(editor.selection).slice(0, 4000);
    } else {
      // Grab a compact window around the cursor (max 60 lines)
      const line = editor.selection.active.line;
      const startLine = Math.max(0, line - 25);
      const endLine = Math.min(editor.document.lineCount - 1, line + 35);
      const range = new vscode.Range(startLine, 0, endLine, editor.document.lineAt(endLine).text.length);
      cursorSnippet = editor.document.getText(range).slice(0, 3000);
    }
  }

  const openFiles = Array.from(
    new Set(
      vscode.window.tabGroups.all
        .flatMap((g) => g.tabs)
        .map((t) => {
          const input = t.input as { uri?: vscode.Uri } | undefined;
          return input?.uri ? relativeToWorkspace(input.uri, rootPath) : undefined;
        })
        .filter((f): f is string => Boolean(f))
    )
  ).slice(0, 15);

  const diagnostics: string[] = [];
  for (const [uri, list] of vscode.languages.getDiagnostics()) {
    for (const d of list) {
      if (d.severity !== vscode.DiagnosticSeverity.Error && d.severity !== vscode.DiagnosticSeverity.Warning) {
        continue;
      }
      const sev = d.severity === vscode.DiagnosticSeverity.Error ? 'ERROR' : 'WARN';
      const file = relativeToWorkspace(uri, rootPath);
      diagnostics.push(`${sev} ${file}:${d.range.start.line + 1} — ${d.message}`);
      if (diagnostics.length >= 15) break;
    }
    if (diagnostics.length >= 15) break;
  }

  let gitStatus: string[] = [];
  let gitDiffStat = '';
  if (rootPath) {
    const statusRaw = await runGit(rootPath, ['status', '--short']);
    if (statusRaw) {
      gitStatus = statusRaw.split(/\r?\n/).slice(0, 20);
    }
    gitDiffStat = (await runGit(rootPath, ['diff', '--stat'])).slice(0, 1200);
  }

  let handoffFileSnippet: string | undefined;
  if (rootPath) {
    for (const candidate of ['.keyswitch-handoff.md', 'HANDOFF.md']) {
      const full = path.join(rootPath, candidate);
      if (fs.existsSync(full)) {
        try {
          handoffFileSnippet = fs.readFileSync(full, 'utf8').slice(0, 2500);
          break;
        } catch {
          // ignore read error
        }
      }
    }
  }

  return {
    workspaceName: folder?.name,
    activeFile,
    activeLanguage,
    selectionText,
    cursorSnippet,
    openFiles,
    diagnostics,
    gitStatus,
    gitDiffStat: gitDiffStat || undefined,
    handoffFileSnippet,
    capturedAt: Date.now()
  };
}
