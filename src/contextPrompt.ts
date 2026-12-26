export interface WorkspaceContextSnapshot {
  workspaceName?: string;
  activeFile?: string;
  activeLanguage?: string;
  selectionText?: string;
  cursorSnippet?: string;
  openFiles: string[];
  diagnostics: string[];
  gitStatus: string[];
  gitDiffStat?: string;
  handoffFileSnippet?: string;
  capturedAt: number;
}

export interface ContextFlags {
  includeActiveFile: boolean;
  includeGit: boolean;
  includeDiagnostics: boolean;
  includeOpenFiles: boolean;
  includeHandoffNote: boolean;
  customTaskNote: string;
}

/**
 * Pure helper (unit-testable without VS Code API): builds a concise system
 * prompt describing the user's current IDE task & workspace state.
 */
export function buildSystemContextPrompt(
  snapshot: WorkspaceContextSnapshot,
  flags: ContextFlags
): string {
  const parts: string[] = [
    'You are continuing a coding task inside KeyFlow (an IDE assistant). Use the workspace context below to answer accurately and concisely.',
    [
      'When the user asks you to create folders, create files, or write/update code in the workspace, emit structured tags so KeyFlow can apply them directly:',
      '- To create a folder: <mkdir path="relative/folder/path" />',
      '- To create or overwrite a file (include full file contents, no markdown fences inside the tag):',
      '<file path="relative/path/to/file.ext">',
      'full file content here',
      '</file>',
      'Always use relative paths inside the workspace (never absolute paths or "..").'
    ].join('\n')
  ];

  if (snapshot.workspaceName) {
    parts.push(`Workspace: ${snapshot.workspaceName}`);
  }

  if (flags.customTaskNote.trim()) {
    parts.push(`Current Task / Handoff Note:\n${flags.customTaskNote.trim()}`);
  }

  if (flags.includeHandoffNote && snapshot.handoffFileSnippet) {
    parts.push(`Workspace Handoff File:\n${snapshot.handoffFileSnippet}`);
  }

  if (flags.includeOpenFiles && snapshot.openFiles.length) {
    parts.push(`Open Files: ${snapshot.openFiles.join(', ')}`);
  }

  if (flags.includeGit && (snapshot.gitStatus.length || snapshot.gitDiffStat)) {
    const gitLines = snapshot.gitStatus.length ? snapshot.gitStatus.join('\n') : '';
    const diffLine = snapshot.gitDiffStat ? `\nDiff summary:\n${snapshot.gitDiffStat}` : '';
    parts.push(`Recent Git Changes:\n${gitLines}${diffLine}`.trim());
  }

  if (flags.includeDiagnostics && snapshot.diagnostics.length) {
    parts.push(`Active Errors/Warnings:\n${snapshot.diagnostics.join('\n')}`);
  }

  if (flags.includeActiveFile && snapshot.activeFile) {
    const label = snapshot.selectionText
      ? `Selected Code in ${snapshot.activeFile}`
      : `Active File Context (${snapshot.activeFile})`;
    const body = snapshot.selectionText || snapshot.cursorSnippet || '';
    if (body) {
      parts.push(
        `${label} (${snapshot.activeLanguage || 'text'}):\n\`\`\`${snapshot.activeLanguage || ''}\n${body}\n\`\`\``
      );
    } else {
      parts.push(`Active File: ${snapshot.activeFile}`);
    }
  }

  return parts.join('\n\n');
}
