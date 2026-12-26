import * as fs from 'fs';
import * as path from 'path';

export type WorkspaceFileAction =
  | { type: 'mkdir'; path: string }
  | { type: 'write'; path: string; content: string };

export interface ApplyActionsResult {
  createdDirs: string[];
  writtenFiles: string[];
  skipped: Array<{ path: string; reason: string }>;
}

/**
 * Validate and normalize a relative workspace path.
 * Blocks absolute paths, Windows drive letters, path traversal (`..`), and `.git/`.
 */
export function normalizeSafeRelativePath(raw: string): string | null {
  const cleaned = raw.trim().replace(/\\/g, '/').replace(/^\.\//, '');
  if (!cleaned) return null;
  if (cleaned.startsWith('/') || /^[A-Za-z]:/.test(cleaned)) return null;
  const parts = cleaned.split('/').filter((p) => p.length > 0);
  if (parts.length === 0) return null;
  if (parts.some((p) => p === '..' || p === '.')) return null;
  if (parts[0] === '.git') return null;
  return parts.join('/');
}

function stripOuterCodeFence(raw: string): string {
  const trimmed = raw.replace(/^\r?\n/, '').replace(/\r?\n$/, '');
  const fence = trimmed.match(/^```[^\r\n]*\r?\n([\s\S]*?)\r?\n```$/);
  if (fence) return fence[1];
  return trimmed;
}

/**
 * Extract structured `<mkdir path="..." />` and `<file path="...">...</file>`
 * actions from an AI assistant response. Works universally across all models
 * without requiring provider-specific tool-calling APIs.
 */
export function parseFileActionsFromResponse(text: string): WorkspaceFileAction[] {
  const actions: WorkspaceFileAction[] = [];

  // Match both <mkdir path="..." /> and <mkdir path="..."></mkdir>
  const mkdirRe = /<mkdir\s+path=["']([^"']+)["']\s*(?:\/>|>\s*<\/mkdir>)/gi;
  let m: RegExpExecArray | null;
  while ((m = mkdirRe.exec(text)) !== null) {
    const rel = normalizeSafeRelativePath(m[1]);
    if (rel) {
      actions.push({ type: 'mkdir', path: rel });
    }
  }

  // Match <file path="...">...</file>
  const fileRe = /<file\s+path=["']([^"']+)["']\s*>([\s\S]*?)<\/file>/gi;
  while ((m = fileRe.exec(text)) !== null) {
    const rel = normalizeSafeRelativePath(m[1]);
    if (rel) {
      actions.push({
        type: 'write',
        path: rel,
        content: stripOuterCodeFence(m[2]),
      });
    }
  }

  return actions;
}

/**
 * Apply parsed file/folder actions inside `workspaceRoot`.
 */
export async function applyFileActionsToWorkspace(
  workspaceRoot: string,
  actions: WorkspaceFileAction[]
): Promise<ApplyActionsResult> {
  const result: ApplyActionsResult = {
    createdDirs: [],
    writtenFiles: [],
    skipped: [],
  };
  const rootResolved = path.resolve(workspaceRoot);

  for (const action of actions) {
    const rel = normalizeSafeRelativePath(action.path);
    if (!rel) {
      result.skipped.push({ path: action.path, reason: 'Unsafe or invalid path' });
      continue;
    }

    const fullPath = path.resolve(rootResolved, rel);
    if (fullPath !== rootResolved && !fullPath.startsWith(rootResolved + path.sep)) {
      result.skipped.push({ path: action.path, reason: 'Path escapes workspace root' });
      continue;
    }

    try {
      if (action.type === 'mkdir') {
        await fs.promises.mkdir(fullPath, { recursive: true });
        result.createdDirs.push(rel);
      } else {
        await fs.promises.mkdir(path.dirname(fullPath), { recursive: true });
        await fs.promises.writeFile(fullPath, action.content, 'utf8');
        result.writtenFiles.push(rel);
      }
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      result.skipped.push({ path: rel, reason });
    }
  }

  return result;
}
