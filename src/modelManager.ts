import { execFile } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

export interface UnloadResult {
  unloaded: string[];
  message: string;
}

function resolveLmsBinary(): string {
  const winCandidate = path.join(os.homedir(), '.lmstudio', 'bin', 'lms.exe');
  if (fs.existsSync(winCandidate)) return winCandidate;
  const unixCandidate = path.join(os.homedir(), '.lmstudio', 'bin', 'lms');
  if (fs.existsSync(unixCandidate)) return unixCandidate;
  return 'lms';
}

function execLms(args: string[], timeoutMs = 15000): Promise<{ ok: boolean; stdout: string; stderr: string }> {
  const bin = resolveLmsBinary();
  return new Promise((resolve) => {
    execFile(bin, args, { timeout: timeoutMs, windowsHide: true }, (err, stdout, stderr) => {
      if (err) {
        resolve({ ok: false, stdout: String(stdout || ''), stderr: String(stderr || err.message) });
        return;
      }
      resolve({ ok: true, stdout: String(stdout || ''), stderr: String(stderr || '') });
    });
  });
}

/**
 * Pure parser for `lms ps` output so it can be unit-tested without LM Studio running.
 * Returns the list of loaded model identifiers.
 */
export function parseLmsPsOutput(stdout: string): string[] {
  const lines = stdout
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const identifiers: string[] = [];
  for (const line of lines) {
    if (line.startsWith('IDENTIFIER') || line.startsWith('---') || line.startsWith('No models')) {
      continue;
    }
    const id = line.split(/\s{2,}/)[0]?.trim();
    if (id) identifiers.push(id);
  }
  return identifiers;
}

function getOrigin(baseUrl: string): string {
  try {
    return new URL(baseUrl).origin;
  } catch {
    return baseUrl.replace(/\/v1\/?$/, '').replace(/\/+$/, '');
  }
}

export function isLmStudio(providerId: string, baseUrl: string): boolean {
  return providerId === 'lm-studio' || baseUrl.includes(':1234');
}

export function isOllama(providerId: string, baseUrl: string): boolean {
  return providerId === 'ollama' || baseUrl.includes(':11434');
}

/**
 * Automatically unload the previous local model when switching to a new one
 * so RAM/VRAM is not wasted holding multiple models loaded at once.
 */
export async function unloadPreviousLocalModel(
  providerId: string,
  baseUrl: string,
  oldModel: string,
  newModel: string
): Promise<UnloadResult> {
  if (!oldModel || oldModel === newModel) {
    return { unloaded: [], message: '' };
  }

  // LM Studio: unload every loaded model that is NOT the newly selected model
  if (isLmStudio(providerId, baseUrl)) {
    const ps = await execLms(['ps'], 8000);
    const loaded = ps.ok ? parseLmsPsOutput(ps.stdout) : [oldModel];
    const toUnload = loaded.filter((id) => id !== newModel && id !== 'local-model');

    // If oldModel wasn't matched verbatim but differs from newModel, include it
    if (toUnload.length === 0 && oldModel !== 'local-model') {
      toUnload.push(oldModel);
    }

    const unloaded: string[] = [];
    for (const modelId of toUnload) {
      const res = await execLms(['unload', modelId], 15000);
      if (res.ok) unloaded.push(modelId);
    }

    return {
      unloaded,
      message: unloaded.length
        ? `Unloaded ${unloaded.join(', ')}`
        : 'Could not unload old LM Studio model automatically.'
    };
  }

  // Ollama: set keep_alive: 0 on the old model to immediately free VRAM
  if (isOllama(providerId, baseUrl)) {
    try {
      const origin = getOrigin(baseUrl);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      try {
        const res = await fetch(`${origin}/api/generate`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ model: oldModel, keep_alive: 0 }),
          signal: controller.signal
        });
        if (res.ok) {
          return { unloaded: [oldModel], message: `Unloaded ${oldModel}` };
        }
      } finally {
        clearTimeout(timer);
      }
    } catch {
      // fall through
    }
    return { unloaded: [], message: 'Could not unload old Ollama model automatically.' };
  }

  return { unloaded: [], message: '' };
}
