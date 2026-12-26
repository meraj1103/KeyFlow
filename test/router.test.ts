import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { AddressInfo } from 'node:net';
import { parseBulkKeys, parseImportFile } from '../src/importer';
import { detectProviderFromKey, maskSecret, PROVIDERS } from '../src/providers';
import { routeChatWithAutoswitch, selectOrderedCandidates, testKeyConnection } from '../src/router';
import { detectLocalServers } from '../src/autodetect';
import { buildSystemContextPrompt } from '../src/contextPrompt';
import { parseLmsPsOutput } from '../src/modelManager';
import {
  applyFileActionsToWorkspace,
  normalizeSafeRelativePath,
  parseFileActionsFromResponse
} from '../src/workspaceActions';
import { KeyRecord, SwitchEvent } from '../src/types';

function makeKey(overrides: Partial<KeyRecord> & { id: string; baseUrl: string }): KeyRecord {
  return {
    providerId: 'custom',
    label: overrides.id,
    source: 'custom',
    apiStyle: 'openai',
    model: 'auto',
    enabled: true,
    noKeyNeeded: false,
    priority: 0,
    health: 'unknown',
    successCount: 0,
    failureCount: 0,
    maskedKey: 'test••••1234',
    createdAt: Date.now(),
    ...overrides
  };
}

describe('Provider detection & bulk/file import', () => {
  it('every cloud LLM & search provider with a key has a Get API key URL', () => {
    for (const p of PROVIDERS) {
      if (p.category !== 'LOCAL' && !p.noKeyNeeded) {
        assert.ok(p.keyUrl && p.keyUrl.startsWith('https://'), `Missing keyUrl for ${p.id}`);
      }
    }
  });

  it('detects provider from key prefixes accurately (longest prefix wins)', () => {
    assert.equal(detectProviderFromKey('sk-or-v1-abc123')?.id, 'openrouter');
    assert.equal(detectProviderFromKey('sk-ant-api03-xyz')?.id, 'anthropic');
    assert.equal(detectProviderFromKey('gsk_123456')?.id, 'groq');
    assert.equal(detectProviderFromKey('AIzaSyABCDEF')?.id, 'gemini');
    assert.equal(detectProviderFromKey('freellmapi-9ba900')?.id, 'freellmapi');
    assert.equal(detectProviderFromKey('tvly-abc123')?.id, 'tavily');
  });

  it('masks secrets safely', () => {
    assert.equal(maskSecret('sk-proj-1234567890abcd'), 'sk-p••••abcd');
    assert.equal(maskSecret(''), 'no key');
  });

  it('parses bulk .env and raw keys', () => {
    const text = `
      # comment
      GROQ_API_KEY=gsk_test123
      sk-ant-api03-secret
      TAVILY_API_KEY="tvly-searchkey"
    `;
    const entries = parseBulkKeys(text);
    assert.equal(entries.length, 3);
    assert.equal(entries[0].providerId, 'groq');
    assert.equal(entries[1].providerId, 'anthropic');
    assert.equal(entries[2].providerId, 'tavily');
  });

  it('parses JSON key arrays and env objects', () => {
    const json = JSON.stringify({
      env: {
        OPENROUTER_API_KEY: 'sk-or-v1-demo',
        GEMINI_API_KEY: 'AIzaSyDemo'
      }
    });
    const entries = parseImportFile(json, 'keys.json');
    assert.equal(entries.length, 2);
    assert.equal(entries[0].providerId, 'openrouter');
    assert.equal(entries[1].providerId, 'gemini');
  });
});

describe('Autoswitch router against real local HTTP server', () => {
  const servers: http.Server[] = [];

  after(async () => {
    for (const s of servers) {
      await new Promise<void>((resolve) => s.close(() => resolve()));
    }
  });

  async function startMockServer(handler: http.RequestListener): Promise<string> {
    const server = http.createServer(handler);
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address() as AddressInfo;
    return `http://127.0.0.1:${addr.port}/v1`;
  }

  it('automatically selects healthy key and skips cooldown key', () => {
    const now = Date.now();
    const keys = [
      makeKey({ id: 'cooling', baseUrl: 'http://x', priority: 0, health: 'healthy', cooldownUntil: now + 30000 }),
      makeKey({ id: 'healthy', baseUrl: 'http://y', priority: 1, health: 'healthy' }),
      makeKey({ id: 'disabled', baseUrl: 'http://z', priority: 0, enabled: false, health: 'healthy' })
    ];
    const ordered = selectOrderedCandidates(keys, now);
    assert.deepEqual(ordered.map((k) => k.id), ['healthy', 'cooling']);
  });

  it('autoswitches from 429 rate-limited key to healthy OpenAI-compatible key', async () => {
    const url429 = await startMockServer((req, res) => {
      res.writeHead(429, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: { message: 'rate limit exceeded' } }));
    });
    const urlOk = await startMockServer((req, res) => {
      if (req.url === '/v1/models') {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ data: [{ id: 'auto' }] }));
        return;
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ choices: [{ message: { content: 'Hello from fallback!' } }] }));
    });

    const keys = [
      makeKey({ id: 'k1', label: 'Primary (429)', baseUrl: url429, priority: 0 }),
      makeKey({ id: 'k2', label: 'Backup (OK)', baseUrl: urlOk, priority: 1 })
    ];
    const updatedMap = new Map<string, KeyRecord>();
    const switches: SwitchEvent[] = [];

    const testRes = await testKeyConnection(keys[1], 'tok-2', 5000);
    assert.equal(testRes.ok, true);
    assert.deepEqual(testRes.models, ['auto']);

    const res = await routeChatWithAutoswitch(
      keys,
      [{ role: 'user', content: 'hi', timestamp: Date.now() }],
      { autoswitch: true, cooldownSeconds: 60, requestTimeoutMs: 5000 },
      { getSecret: async (id) => (id === 'k1' ? 'tok-1' : 'tok-2') },
      {
        onKeyUpdated: (k) => { updatedMap.set(k.id, k); },
        onSwitchEvent: (ev) => { switches.push(ev); }
      }
    );

    assert.equal(res.content, 'Hello from fallback!');
    assert.equal(res.keyId, 'k2');
    assert.equal(res.switchedFrom, 'Primary (429)');
    assert.equal(res.attempts, 2);
    assert.equal(updatedMap.get('k1')?.health, 'cooldown');
    assert.ok((updatedMap.get('k1')?.cooldownUntil || 0) > Date.now());
    assert.equal(updatedMap.get('k2')?.health, 'healthy');
    assert.equal(switches.length, 1);
    assert.equal(switches[0].toKeyId, 'k2');
  });

  it('supports Anthropic-compatible endpoints', async () => {
    const urlAnthropic = await startMockServer((req, res) => {
      assert.equal(req.headers['x-api-key'], 'sk-ant-test');
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ content: [{ type: 'text', text: 'Anthropic reply' }] }));
    });
    const key = makeKey({ id: 'ant', label: 'Anthropic', baseUrl: urlAnthropic, apiStyle: 'anthropic', model: 'claude-3-5-sonnet-latest' });
    const res = await routeChatWithAutoswitch(
      [key],
      [{ role: 'user', content: 'ping', timestamp: Date.now() }],
      { autoswitch: true, cooldownSeconds: 60, requestTimeoutMs: 5000 },
      { getSecret: async () => 'sk-ant-test' },
      { onKeyUpdated: () => {}, onSwitchEvent: () => {} }
    );
    assert.equal(res.content, 'Anthropic reply');
  });

  it('auto-detects running local servers and lists their models', async () => {
    const onlineUrl = await startMockServer((req, res) => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ data: [{ id: 'auto' }, { id: 'fusion' }, { id: 'llama3.2' }] }));
    });
    const authUrl = await startMockServer((req, res) => {
      res.writeHead(401, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'unauthorized' }));
    });
    const found = await detectLocalServers([
      { providerId: 'ollama', name: 'Ollama', baseUrl: onlineUrl, defaultModel: 'llama3.2', noKeyNeeded: true },
      { providerId: 'freellmapi', name: 'FreeLLMAPI', baseUrl: authUrl, defaultModel: 'auto', noKeyNeeded: false }
    ]);
    assert.equal(found.length, 2);
    const ollama = found.find((s) => s.providerId === 'ollama');
    const free = found.find((s) => s.providerId === 'freellmapi');
    assert.equal(ollama?.status, 'online');
    assert.deepEqual(ollama?.models, ['auto', 'fusion', 'llama3.2']);
    assert.equal(ollama?.defaultModel, 'auto');
    assert.equal(free?.status, 'needs_key');
  });

  it('builds a concise handoff system prompt with active file, git, errors, and task note', () => {
    const prompt = buildSystemContextPrompt(
      {
        workspaceName: 'my-app',
        activeFile: 'src/auth.ts',
        activeLanguage: 'typescript',
        selectionText: 'export function login() {}',
        openFiles: ['src/auth.ts', 'src/index.ts'],
        diagnostics: ['ERROR src/auth.ts:12 — Missing return type'],
        gitStatus: ['M src/auth.ts'],
        gitDiffStat: 'src/auth.ts | 12 +++++++++---',
        capturedAt: Date.now()
      },
      {
        includeActiveFile: true,
        includeGit: true,
        includeDiagnostics: true,
        includeOpenFiles: true,
        includeHandoffNote: true,
        customTaskNote: 'Finish JWT refresh handling after IDE hit rate limit'
      }
    );
    assert.ok(prompt.includes('Workspace: my-app'));
    assert.ok(prompt.includes('Finish JWT refresh handling'));
    assert.ok(prompt.includes('M src/auth.ts'));
    assert.ok(prompt.includes('ERROR src/auth.ts:12'));
    assert.ok(prompt.includes('export function login() {}'));
  });

  it('parses lms ps output to find loaded LM Studio models for unloading', () => {
    const sample = [
      'IDENTIFIER                                   MODEL                                        STATUS    SIZE',
      'qwen2.5-coder-3b-instruct                    qwen2.5-coder-3b-instruct                    IDLE      2.10 GB',
      'qwen3.5-2b-uncensored-hauhaucs-aggressive    qwen3.5-2b-uncensored-hauhaucs-aggressive    IDLE      1.94 GB'
    ].join('\n');
    assert.deepEqual(parseLmsPsOutput(sample), [
      'qwen2.5-coder-3b-instruct',
      'qwen3.5-2b-uncensored-hauhaucs-aggressive'
    ]);
  });

  it('parses and safely applies <mkdir> and <file> workspace actions', async () => {
    assert.equal(normalizeSafeRelativePath('../secret.txt'), null);
    assert.equal(normalizeSafeRelativePath('/etc/passwd'), null);
    assert.equal(normalizeSafeRelativePath('C:\\Windows\\foo.txt'), null);
    assert.equal(normalizeSafeRelativePath('.git/config'), null);
    assert.equal(normalizeSafeRelativePath('./src/utils/a.ts'), 'src/utils/a.ts');

    const reply = [
      'Sure! Creating your folder and file:',
      '<mkdir path="src/components" />',
      '<file path="src/components/Hello.ts">',
      '```ts',
      'export const hello = "world";',
      '```',
      '</file>',
      '<file path="../escape.txt">nope</file>'
    ].join('\n');

    const actions = parseFileActionsFromResponse(reply);
    assert.equal(actions.length, 2);
    assert.equal(actions[0].type, 'mkdir');
    assert.equal(actions[1].type, 'write');
    if (actions[1].type === 'write') {
      assert.equal(actions[1].content, 'export const hello = "world";');
    }

    const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'kf-actions-'));
    try {
      const res = await applyFileActionsToWorkspace(tmpDir, actions);
      assert.deepEqual(res.createdDirs, ['src/components']);
      assert.deepEqual(res.writtenFiles, ['src/components/Hello.ts']);
      assert.equal(res.skipped.length, 0);
      const saved = await fs.promises.readFile(path.join(tmpDir, 'src/components/Hello.ts'), 'utf8');
      assert.equal(saved, 'export const hello = "world";');
    } finally {
      await fs.promises.rm(tmpDir, { recursive: true, force: true });
    }
  });
});
