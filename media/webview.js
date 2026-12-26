(function () {
  const vscode = acquireVsCodeApi();

  const state = {
    view: 'chat', // 'chat' | 'keys' | 'guide' | 'feedback'
    settingsMenuOpen: false,
    moreMenuOpen: false,
    keyPickerOpen: false,
    modalOpen: false,
    modalTab: 'provider', // 'provider' | 'import' | 'custom'
    dropdownOpen: false,
    providerSearch: '',
    hideAdded: false,
    selectedProviderId: 'freellmapi',
    bulkPaste: false,
    busy: false,
    toast: '',
    toastType: 'ok',
    toastTimer: null,
    providers: [],
    keys: [],
    detectedServers: [],
    activeKeyId: undefined,
    nextAutoKeyId: undefined,
    switchEvents: [],
    messages: [],
    config: { autoswitch: true, cooldownSeconds: 60, requestTimeoutMs: 30000 },
    contextSummary: {
      activeFile: '',
      hasSelection: false,
      openFilesCount: 0,
      gitChangedCount: 0,
      diagnosticsCount: 0,
      hasHandoffFile: false
    },
    contextFlags: {
      includeActiveFile: true,
      includeGit: true,
      includeDiagnostics: true,
      includeOpenFiles: true,
      includeHandoffNote: true,
      customTaskNote: ''
    },
    handoffDrawerOpen: false,
    draftChat: '',
    draftKey: '',
    draftLabel: '',
    draftModel: '',
    draftCustomUrl: '',
    draftCustomStyle: 'openai',
    draftCustomModel: 'auto',
    draftCustomKey: '',
    draftCustomLabel: ''
  };

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function getProvider(id) {
    return state.providers.find((p) => p.id === id);
  }

  function isProviderAdded(id) {
    return state.keys.some((k) => k.providerId === id);
  }

  function getActiveKey() {
    return (
      state.keys.find((k) => k.id === state.activeKeyId && k.enabled) ||
      state.keys.find((k) => k.id === state.nextAutoKeyId) ||
      state.keys.find((k) => k.enabled)
    );
  }

  function showToast(text, type) {
    state.toast = text || '';
    state.toastType = type || 'ok';
    if (state.toastTimer) clearTimeout(state.toastTimer);
    if (state.toast) {
      state.toastTimer = setTimeout(() => {
        state.toast = '';
        render();
      }, 3200);
    }
  }

  function closeAllPopovers() {
    state.settingsMenuOpen = false;
    state.moreMenuOpen = false;
    state.keyPickerOpen = false;
  }

  function openAddModal() {
    closeAllPopovers();
    state.modalOpen = true;
    state.dropdownOpen = false;
    render();
  }

  function renderModal() {
    if (!state.modalOpen) return '';
    const prov = getProvider(state.selectedProviderId) || state.providers[0];
    const addedSet = new Set(state.keys.map((k) => k.providerId));
    const q = state.providerSearch.trim().toLowerCase();

    const filtered = state.providers.filter((p) => {
      if (state.hideAdded && addedSet.has(p.id)) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        (p.freeTierNote || '').toLowerCase().includes(q)
      );
    });

    const categories = ['LOCAL', 'LLM', 'SEARCH'];
    const dropdownItemsHtml = categories
      .map((cat) => {
        const group = filtered.filter((p) => p.category === cat);
        if (!group.length) return '';
        return `
          <div class="dropdown-cat">${cat}</div>
          ${group
            .map((p) => {
              const label = p.freeTierNote ? `${p.name} (${p.freeTierNote})` : p.name;
              const isAdded = addedSet.has(p.id);
              const isSel = prov && p.id === prov.id;
              return `
                <button class="dropdown-item ${isSel ? 'selected' : ''}" data-pick-provider="${esc(p.id)}">
                  <span>${esc(p.name)}${p.freeTierNote ? ` <span class="free-note">(${esc(p.freeTierNote)})</span>` : ''}</span>
                  ${isAdded ? '<span class="added-badge">Added</span>' : ''}
                </button>
              `;
            })
            .join('')}
        `;
      })
      .join('');

    let body = '';
    if (state.modalTab === 'provider') {
      const displayLabel = prov
        ? prov.freeTierNote
          ? `${prov.name} (${prov.freeTierNote})`
          : prov.name
        : 'Select a provider';

      body = `
        <div class="field">
          <label>Platform</label>
          <div class="dropdown">
            <button type="button" class="dropdown-trigger" id="btn-toggle-dropdown">
              <span class="dropdown-trigger-text">${esc(displayLabel)}</span>
              <span>⌄</span>
            </button>
            ${state.dropdownOpen
          ? `
              <div class="dropdown-menu">
                <div class="dropdown-search">
                  <input id="input-provider-search" type="text" placeholder="Filter providers or keys" value="${esc(state.providerSearch)}" />
                  <label class="checkbox-row">
                    <input id="chk-hide-added" type="checkbox" ${state.hideAdded ? 'checked' : ''} />
                    <span>Hide added providers</span>
                  </label>
                </div>
                <div class="dropdown-list">
                  ${dropdownItemsHtml || '<div class="muted" style="padding:10px">No matches.</div>'}
                </div>
              </div>
            `
          : ''
        }
          </div>
          ${prov && prov.keyUrl
          ? `<button type="button" class="link-btn" data-open-url="${esc(prov.keyUrl)}">Get API key ↗</button>`
          : prov && prov.noKeyNeeded
            ? `<span class="muted">No API key required for ${esc(prov.name)}.</span>`
            : prov && prov.notes
              ? `<span class="muted">${esc(prov.notes)}</span>`
              : ''
        }
        </div>

        <div class="field">
          <div class="field-header">
            <label>${prov && prov.noKeyNeeded ? 'API key (optional)' : 'API key'}</label>
            <button type="button" class="link-muted" id="btn-toggle-bulk">${state.bulkPaste ? 'Single key' : 'Paste several'}</button>
          </div>
          ${state.bulkPaste
          ? `<textarea id="input-key" class="mono" rows="4" placeholder="Paste one key per line or KEY=VALUE (.env lines)">${esc(state.draftKey)}</textarea>`
          : `<input id="input-key" class="mono" type="password" placeholder="${prov && prov.noKeyNeeded ? 'optional — leave empty' : 'paste key here'}" value="${esc(state.draftKey)}" />`
        }
        </div>

        <div class="row-inline">
          <div class="field">
            <label>Label</label>
            <input id="input-label" type="text" placeholder="optional" value="${esc(state.draftLabel)}" />
          </div>
          <div class="field">
            <label>Model</label>
            <input id="input-model" class="mono" type="text" placeholder="${esc(prov ? prov.defaultModel : 'auto')}" value="${esc(state.draftModel || (prov ? prov.defaultModel : ''))}" />
          </div>
        </div>

        <div style="display:flex;justify-content:flex-end;gap:8px;">
          <button type="button" class="btn-ghost" id="btn-close-modal-2">Cancel</button>
          <button type="button" class="btn-primary" id="btn-submit-provider">Add key</button>
        </div>
      `;
    } else if (state.modalTab === 'import') {
      body = `
        <div class="guide-card">
          <h3>Import keys from file</h3>
          <p>Choose a <code>.env</code>, <code>.json</code>, or <code>.txt</code> file. KeyFlow automatically detects providers from env variable names (like <code>GROQ_API_KEY</code>) and key prefixes (<code>gsk_</code>, <code>sk-ant-</code>, <code>sk-or-</code>, <code>AIza</code>, <code>tvly-</code>, <code>freellmapi-</code>).</p>
        </div>
        <div style="display:flex;justify-content:flex-end;gap:8px;">
          <button type="button" class="btn-ghost" id="btn-close-modal-2">Cancel</button>
          <button type="button" class="btn-primary" id="btn-pick-file">Choose file…</button>
        </div>
      `;
    } else {
      body = `
        <div class="field">
          <label>Base URL</label>
          <input id="input-custom-url" class="mono" type="text" placeholder="http://127.0.0.1:31415/v1" value="${esc(state.draftCustomUrl)}" />
        </div>
        <div class="row-inline">
          <div class="field">
            <label>API Style</label>
            <select id="input-custom-style">
              <option value="openai" ${state.draftCustomStyle === 'openai' ? 'selected' : ''}>OpenAI compatible</option>
              <option value="anthropic" ${state.draftCustomStyle === 'anthropic' ? 'selected' : ''}>Anthropic compatible</option>
            </select>
          </div>
          <div class="field">
            <label>Model</label>
            <input id="input-custom-model" class="mono" type="text" placeholder="auto" value="${esc(state.draftCustomModel)}" />
          </div>
        </div>
        <div class="field">
          <label>API key (optional)</label>
          <input id="input-custom-key" class="mono" type="password" placeholder="leave empty for local servers" value="${esc(state.draftCustomKey)}" />
        </div>
        <div class="field">
          <label>Label</label>
          <input id="input-custom-label" type="text" placeholder="e.g. Work Gateway or Local Box" value="${esc(state.draftCustomLabel)}" />
        </div>
        <div style="display:flex;justify-content:flex-end;gap:8px;">
          <button type="button" class="btn-ghost" id="btn-close-modal-2">Cancel</button>
          <button type="button" class="btn-primary" id="btn-submit-custom">Add endpoint</button>
        </div>
      `;
    }

    return `
      <div class="modal-backdrop" id="modal-backdrop">
        <div class="modal" role="dialog" aria-label="Add key">
          <div class="modal-header">
            <div class="modal-title">Add key</div>
            <button type="button" class="close-btn" id="btn-close-modal" aria-label="Close">×</button>
          </div>
          <div class="seg-tabs">
            <button type="button" class="seg-tab ${state.modalTab === 'provider' ? 'active' : ''}" data-modal-tab="provider">Provider key</button>
            <button type="button" class="seg-tab ${state.modalTab === 'import' ? 'active' : ''}" data-modal-tab="import">Import file</button>
            <button type="button" class="seg-tab ${state.modalTab === 'custom' ? 'active' : ''}" data-modal-tab="custom">Custom endpoint</button>
          </div>
          ${body}
        </div>
      </div>
    `;
  }

  function renderChat() {
    const active = getActiveKey();
    const isAutoMode = !state.activeKeyId;
    const pickerLabel = isAutoMode ? 'Auto' : active ? active.label : 'Auto';

    const msgHtml = state.messages
      .map((m, idx) => {
        const meta =
          m.role === 'assistant' && m.keyLabel
            ? `<div class="msg-meta">
                <span>${esc(m.providerName || m.keyLabel)}</span>
                <span class="pill-tag">${esc(m.model || 'auto')}</span>
                ${m.switchedFrom ? `<span class="pill-tag">autoswitched from ${esc(m.switchedFrom)}</span>` : ''}
              </div>`
            : '';
        const actionBtn =
          m.role === 'assistant' && m.fileActionsCount
            ? `<div style="margin-top:6px;">
                ${m.fileActionsApplied
                  ? `<span class="pill-tag">Applied ${m.fileActionsCount} change(s) ✓</span>`
                  : `<button type="button" class="btn-xs" data-apply-actions="${idx}">Apply ${m.fileActionsCount} file/folder change(s)</button>`}
              </div>`
            : '';
        return `<div class="msg ${m.role}">${esc(m.content)}${actionBtn}${meta}</div>`;
      })
      .join('');

    const pickerItems = state.keys
      .filter((k) => k.enabled)
      .map((k) => {
        const isSel = state.activeKeyId === k.id;
        return `
          <button type="button" class="menu-item ${isSel ? 'selected' : ''}" data-pick-key="${esc(k.id)}">
            <span class="menu-item-left">
              <span class="dot ${k.health}"></span>
              <span class="menu-item-label">${esc(k.label)}</span>
            </span>
            <span class="menu-item-sub">${esc(k.model)}${isSel ? ' ✓' : ''}</span>
          </button>
        `;
      })
      .join('');

    return `
      <div class="content">
        ${!state.keys.length
        ? `<div class="empty">
                <h3>Connect your first key or local server</h3>
                <div class="muted">Works with FreeLLMAPI, Ollama, LM Studio, OpenRouter, Groq, Gemini, OpenAI, Anthropic, and custom endpoints.</div>
                <div style="display:flex;gap:6px;flex-wrap:wrap;justify-content:center;">
                  <button type="button" class="btn-ghost" id="btn-autodetect-empty">Auto-detect local</button>
                  <button type="button" class="btn-primary" id="btn-open-add-empty">+ Add key</button>
                </div>
              </div>`
        : `<div class="chat-list" id="chat-list">${msgHtml ||
        `<div class="muted" style="text-align:center;padding:28px 8px;">Ask anything. KeyFlow picks the best healthy key automatically and switches on failure.</div>`
        }</div>`
      }
      </div>

      <div class="composer">
        <div class="handoff-bar">
          <button type="button" class="ctx-chip ${state.contextFlags.includeActiveFile ? 'on' : ''}" data-ctx-toggle="includeActiveFile" title="Include active file or selection">
            ${state.contextSummary.hasSelection ? 'Selection' : state.contextSummary.activeFile ? esc(state.contextSummary.activeFile.split('/').pop()) : 'File'}
          </button>
          <button type="button" class="ctx-chip ${state.contextFlags.includeGit ? 'on' : ''}" data-ctx-toggle="includeGit" title="Include git status & diff summary">
            Git${state.contextSummary.gitChangedCount ? ` (${state.contextSummary.gitChangedCount})` : ''}
          </button>
          <button type="button" class="ctx-chip ${state.contextFlags.includeDiagnostics ? 'on' : ''}" data-ctx-toggle="includeDiagnostics" title="Include IDE errors & warnings">
            Errors${state.contextSummary.diagnosticsCount ? ` (${state.contextSummary.diagnosticsCount})` : ''}
          </button>
          <button type="button" class="ctx-chip ${state.handoffDrawerOpen || state.contextFlags.customTaskNote ? 'on' : ''}" id="btn-toggle-handoff" title="Paste last Antigravity task or plan">
            ${state.contextFlags.customTaskNote ? 'Task attached' : '+ Task note'}
          </button>
          <button type="button" class="ctx-chip" id="btn-clipboard-handoff" title="Grab copied Antigravity prompt from clipboard">Clipboard</button>
          <button type="button" class="ctx-chip" id="btn-refresh-ctx" title="Refresh workspace context">↻</button>
        </div>
        ${state.handoffDrawerOpen
        ? `<div class="handoff-note-box">
                <div class="section-row">
                  <span class="muted">Paste the task/error from Antigravity IDE</span>
                  <button type="button" class="link-muted" id="btn-clear-note">Clear</button>
                </div>
                <textarea id="input-handoff-note" rows="3" placeholder="e.g. Finish adding auth middleware and fix the failing test in router.ts">${esc(state.contextFlags.customTaskNote)}</textarea>
              </div>`
        : ''
      }
        <div class="composer-row">
          <textarea id="chat-input" rows="2" placeholder="${state.busy ? 'Routing request…' : 'Ask anything (Enter to send, Shift+Enter for newline)'}" ${state.busy ? 'disabled' : ''}>${esc(state.draftChat)}</textarea>
          <button type="button" class="btn-primary" id="btn-send-chat" ${state.busy ? 'disabled' : ''}>${state.busy ? '…' : 'Send'}</button>
        </div>
        <div class="composer-footer">
          <div class="picker-wrap">
            <button type="button" class="picker-trigger" id="btn-toggle-key-picker" title="Choose Auto or a specific key">
              <span class="dot ${active?.health || ''}"></span>
              <span class="picker-trigger-label">${esc(pickerLabel)}</span>
              <span>^</span>
            </button>
            ${
              state.keyPickerOpen
                ? `<div class="popover-menu upward">
                    <button type="button" class="menu-item ${isAutoMode ? 'selected' : ''}" data-pick-key="">
                      <span class="menu-item-left">
                        <span class="dot healthy"></span>
                        <span class="menu-item-label"><strong>Auto</strong></span>
                      </span>
                      <span class="menu-item-sub">Best healthy${isAutoMode ? ' ✓' : ''}</span>
                    </button>
                    ${pickerItems ? '<div class="menu-sep"></div>' + pickerItems : '<div class="muted" style="padding:6px 9px;">No keys added yet.</div>'}
                  </div>`
                : ''
            }
          </div>
          ${state.toast ? `<span class="muted" style="color:${state.toastType === 'err' ? '#fca5a5' : 'var(--text-muted)'};overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(state.toast)}</span>` : ''}
        </div>
      </div>
    `;
  }

  function renderDetectedServers() {
    if (!state.detectedServers || !state.detectedServers.length) return '';
    return `
      <div class="guide-card">
        <h3>Detected local servers</h3>
        ${state.detectedServers
        .map((s) => {
          const modelsPreview = s.models && s.models.length
            ? `<div class="model-chips">${s.models.slice(0, 8).map((m) => `<span class="pill-tag">${esc(m)}</span>`).join('')}${s.models.length > 8 ? `<span class="muted">+${s.models.length - 8} more</span>` : ''}</div>`
            : s.status === 'needs_key'
              ? '<div class="muted">Running, but requires API key to list models.</div>'
              : '<div class="muted">No models returned by /v1/models yet.</div>';
          return `
              <div class="key-card" style="margin-top:4px;">
                <div class="key-top">
                  <div class="key-title">
                    <span class="dot ${s.status === 'online' ? 'healthy' : 'cooldown'}"></span>
                    <span>${esc(s.name)}</span>
                    <span class="pill-tag">${s.status === 'online' ? `online · ${s.latencyMs}ms` : 'needs key'}</span>
                  </div>
                  ${s.status === 'online' ? `<button type="button" class="btn-primary" data-connect-detected="${esc(s.id)}">Connect</button>` : `<button type="button" class="btn-ghost" data-pick-add="${esc(s.providerId)}">Add key</button>`}
                </div>
                <div class="key-meta"><span>${esc(s.baseUrl)}</span>${s.sourceNote ? `<span>· ${esc(s.sourceNote)}</span>` : ''}</div>
                ${modelsPreview}
              </div>
            `;
        })
        .join('')}
      </div>
    `;
  }

  function renderKeys() {
    const detectedHtml = renderDetectedServers();
    const eventsHtml = state.switchEvents.length
      ? `
        <div class="guide-card">
          <h3>Recent autoswitches</h3>
          <ul>
            ${state.switchEvents
        .slice(0, 5)
        .map(
          (ev) =>
            `<li><code>${esc(ev.fromLabel || '?')}</code> → <code>${esc(ev.toLabel)}</code> — ${esc(ev.reason.slice(0, 90))}</li>`
        )
        .join('')}
          </ul>
        </div>`
      : '';

    const keysHtml = state.keys.length
      ? state.keys
        .map((k, idx) => {
          const prov = getProvider(k.providerId);
          const isCooling = k.cooldownUntil && k.cooldownUntil > Date.now();
          const secsLeft = isCooling ? Math.ceil((k.cooldownUntil - Date.now()) / 1000) : 0;
          const isActive = k.id === state.activeKeyId;
          return `
              <div class="key-card ${isActive ? 'active' : ''} ${k.enabled ? '' : 'disabled'}">
                <div class="key-top">
                  <div class="key-title">
                    <span class="dot ${isCooling ? 'cooldown' : k.health}"></span>
                    <span>${esc(k.label)}</span>
                    ${isActive ? '<span class="pill-tag">Active</span>' : ''}
                    ${isCooling ? `<span class="pill-tag">cooldown ${secsLeft}s</span>` : ''}
                  </div>
                  <span class="muted">${esc(prov ? prov.category : 'CUSTOM')}</span>
                </div>
                <div class="key-meta">
                  ${k.detectedModels && k.detectedModels.length
              ? `<select class="model-select" data-model-select="${esc(k.id)}">
                          ${Array.from(new Set([k.model, ...k.detectedModels]))
                .map((m) => `<option value="${esc(m)}" ${m === k.model ? 'selected' : ''}>${esc(m)}</option>`)
                .join('')}
                        </select>
                        <span class="muted">${k.detectedModels.length} model(s)</span>`
              : `<span>${esc(k.model)}</span>`
            }
                  <span>·</span>
                  <span>${esc(k.maskedKey)}</span>
                  <span>·</span>
                  <span>${k.successCount || 0} ok / ${k.failureCount || 0} fail</span>
                </div>
                ${k.lastError ? `<div class="key-err">${esc(k.lastError)}</div>` : ''}
                <div class="key-actions">
                  ${!isActive && k.enabled ? `<button type="button" class="btn-ghost" data-use-key="${esc(k.id)}">Use</button>` : ''}
                  <button type="button" class="btn-ghost" data-test-key="${esc(k.id)}">Test</button>
                  <button type="button" class="btn-ghost" data-toggle-key="${esc(k.id)}">${k.enabled ? 'Disable' : 'Enable'}</button>
                  ${idx > 0 ? `<button type="button" class="btn-ghost" data-move-key="${esc(k.id)}" data-dir="up">↑</button>` : ''}
                  ${idx < state.keys.length - 1 ? `<button type="button" class="btn-ghost" data-move-key="${esc(k.id)}" data-dir="down">↓</button>` : ''}
                  <button type="button" class="btn-ghost" data-delete-key="${esc(k.id)}">Remove</button>
                </div>
              </div>
            `;
        })
        .join('')
      : `<div class="empty">
          <h3>No keys yet</h3>
          <div class="muted">Add a provider key, local server, or import a .env/.json file.</div>
          <button type="button" class="btn-primary" id="btn-open-add-empty">+ Add key</button>
        </div>`;

    return `
      <div class="content">
        <div class="section-row">
          <div class="muted">${state.keys.length} connection(s)</div>
          <div style="display:flex;gap:4px;flex-wrap:wrap;">
            <button type="button" class="btn-ghost" id="btn-autodetect">Auto-detect</button>
            <button type="button" class="btn-ghost" id="btn-test-all">Test all</button>
            <button type="button" class="btn-ghost" id="btn-reset-cooldowns">Reset</button>
            <button type="button" class="btn-primary" id="btn-open-add-keys">+ Add key</button>
          </div>
        </div>
        ${detectedHtml}
        ${keysHtml}
        ${eventsHtml}
      </div>
    `;
  }

  function renderGuide() {
    return `
      <div class="content">
        <div class="guide-card">
          <h3>1. Connect Local AI (Free & Private)</h3>
          <ol>
            <li>Click <strong>+ Add key</strong> → <strong>Provider key</strong>.</li>
            <li>Choose <code>FreeLLMAPI</code> (port <code>31415</code>), <code>Ollama</code> (<code>11434</code>), or <code>LM Studio</code> (<code>1234</code>).</li>
            <li>Make sure the local app is running, then click <strong>Add key</strong> — KeySwitch tests it automatically.</li>
          </ol>
        </div>

        <div class="guide-card">
          <h3>2. Add Cloud API Keys (with Shortcuts)</h3>
          <ol>
            <li>Select any provider (OpenRouter, Groq, Gemini, Cerebras, OpenAI, Anthropic, etc.).</li>
            <li>Click <strong>Get API key ↗</strong> right below the dropdown to jump straight to that provider's key page.</li>
            <li>Paste your key and click <strong>Add key</strong>. Keys are stored encrypted in your IDE's SecretStorage.</li>
          </ol>
        </div>

        <div class="guide-card">
          <h3>3. Bulk Paste or Import File</h3>
          <ul>
            <li>Click <strong>Paste several</strong> to paste raw keys or <code>.env</code> lines — providers are detected automatically by name or prefix.</li>
            <li>Use the <strong>Import file</strong> tab to load a <code>.env</code>, <code>.json</code>, or <code>.txt</code> file in one click.</li>
          </ul>
        </div>

        <div class="guide-card">
          <h3>4. Custom Endpoint</h3>
          <p>Use the <strong>Custom endpoint</strong> tab to connect any OpenAI-compatible or Anthropic-compatible gateway, proxy, or self-hosted server.</p>
        </div>

        <div class="guide-card">
          <h3>5. Automatic Selection & Autoswitch</h3>
          <ul>
            <li>KeySwitch automatically picks the top healthy key based on your priority order (<code>↑</code> / <code>↓</code> in the Keys tab).</li>
            <li>When a key hits <code>429</code> (rate limit), <code>401/403</code> (auth/quota), <code>5xx</code>, or timeout, it is placed on cooldown and KeySwitch retries the next healthy key seamlessly.</li>
          </ul>
        </div>

        <div class="guide-card">
          <h3>6. How KeySwitch Connects to Antigravity IDE</h3>
          <p>Install <code>keyflow-router-1.0.0.vsix</code> via Extensions → <code>…</code> → <strong>Install from VSIX…</strong> in <strong>Antigravity IDE</strong>, <strong>VS Code</strong>, <strong>Cursor</strong>, <strong>Windsurf</strong>, or <strong>VSCodium</strong>.</p>
          <p style="margin-top:4px;">KeyFlow opens as its own <strong>sidebar panel</strong> (it does not override Antigravity's built-in Gemini/Claude picker). Click <strong>Auto-detect</strong> in the <strong>Keys</strong> tab to find running local servers (FreeLLMAPI, Ollama, LM Studio) and view every model they expose.</p>
        </div>
      </div>
    `;
  }

  function renderFeedback() {
    return `
      <div class="content">
        <div class="guide-card">
          <h3>Feedback & Diagnostics</h3>
          <p>Copy your IDE and KeyFlow status details to paste into a bug report or feedback note.</p>
          <div style="display:flex;gap:6px;margin-top:6px;">
            <button type="button" class="btn-primary" id="btn-copy-debug">Copy debug info</button>
          </div>
        </div>
        <div class="guide-card">
          <h3>Current status</h3>
          <ul>
            <li>Keys configured: <strong>${state.keys.length}</strong></li>
            <li>Autoswitch on failure: <strong>${state.config.autoswitch ? 'ON' : 'OFF'}</strong></li>
            <li>Cooldown duration: <strong>${state.config.cooldownSeconds}s</strong></li>
          </ul>
        </div>
      </div>
    `;
  }

  function render() {
    const app = document.getElementById('app');
    if (!app) return;

    const backBar =
      state.view !== 'chat'
        ? `<div class="view-back-bar">
            <button type="button" class="link-muted" id="btn-back-chat">← Back to chat</button>
            <span class="view-back-title">${state.view === 'keys' ? `Keys (${state.keys.length})` : state.view === 'guide' ? 'Guide' : 'Feedback'}</span>
          </div>`
        : '';

    const mainView =
      state.view === 'chat'
        ? renderChat()
        : state.view === 'keys'
        ? renderKeys()
        : state.view === 'guide'
        ? renderGuide()
        : renderFeedback();

    const settingsMenu = state.settingsMenuOpen
      ? `<div class="popover-menu">
          <button type="button" class="menu-item" data-nav-view="keys">
            <span class="menu-item-label">Keys & models</span>
            <span class="menu-item-sub">${state.keys.length}</span>
          </button>
          <button type="button" class="menu-item" id="menu-autodetect">
            <span class="menu-item-label">Auto-detect local</span>
          </button>
          <button type="button" class="menu-item" id="menu-add-key">
            <span class="menu-item-label">Add key or endpoint</span>
          </button>
          <div class="menu-sep"></div>
          <button type="button" class="menu-item" id="menu-toggle-autoswitch">
            <span class="menu-item-label">Autoswitch on fail</span>
            <span class="menu-item-sub">${state.config.autoswitch ? 'ON' : 'OFF'}</span>
          </button>
          <button type="button" class="menu-item" id="menu-reset-cooldowns">
            <span class="menu-item-label">Reset cooldowns</span>
          </button>
          <div class="menu-sep"></div>
          <button type="button" class="menu-item" data-nav-view="guide">
            <span class="menu-item-label">Guide</span>
          </button>
          <button type="button" class="menu-item" data-nav-view="feedback">
            <span class="menu-item-label">Feedback</span>
          </button>
        </div>`
      : '';

    const moreMenu = state.moreMenuOpen
      ? `<div class="popover-menu">
          <button type="button" class="menu-item" id="menu-new-chat">
            <span class="menu-item-label">New chat</span>
          </button>
          <button type="button" class="menu-item" id="menu-refresh-ctx">
            <span class="menu-item-label">Refresh context</span>
          </button>
          <button type="button" class="menu-item" id="menu-test-all">
            <span class="menu-item-label">Test all keys</span>
          </button>
          <div class="menu-sep"></div>
          <button type="button" class="menu-item" id="menu-clear-chat">
            <span class="menu-item-label">Clear chat history</span>
          </button>
        </div>`
      : '';

    app.innerHTML = `
      <div class="topbar">
        <button type="button" class="brand" id="btn-brand-home" title="KeyFlow Chat">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <circle cx="7.5" cy="12" r="3.2"/>
            <path d="M10.7 12H20.5"/>
            <path d="M16.5 12V15"/>
            <path d="M19.5 12V14.5"/>
            <path d="M13 7.2H19.5L17.4 5.1"/>
            <path d="M11 16.8H4.5L6.6 18.9"/>
          </svg>
          <span>KeyFlow</span>
        </button>
        <div class="topbar-actions">
          <button type="button" class="btn-ghost" id="btn-top-add" style="padding:4px 8px;">+ Add key</button>
          <button type="button" class="icon-btn ${state.settingsMenuOpen ? 'active' : ''}" id="btn-settings-menu" title="Settings">⚙</button>
          <button type="button" class="icon-btn ${state.moreMenuOpen ? 'active' : ''}" id="btn-more-menu" title="More actions">⋯</button>
        </div>
        ${settingsMenu}
        ${moreMenu}
      </div>
      ${backBar}
      ${mainView}
      ${renderModal()}
    `;

    bindEvents();
    const chatList = document.getElementById('chat-list');
    if (chatList) chatList.scrollTop = chatList.scrollHeight;
  }

  function bindEvents() {
    const brandHome = document.getElementById('btn-brand-home');
    if (brandHome) brandHome.addEventListener('click', () => { closeAllPopovers(); state.view = 'chat'; render(); });

    const backChat = document.getElementById('btn-back-chat');
    if (backChat) backChat.addEventListener('click', () => { closeAllPopovers(); state.view = 'chat'; render(); });

    const settingsBtn = document.getElementById('btn-settings-menu');
    if (settingsBtn) {
      settingsBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const next = !state.settingsMenuOpen;
        closeAllPopovers();
        state.settingsMenuOpen = next;
        render();
      });
    }

    const moreBtn = document.getElementById('btn-more-menu');
    if (moreBtn) {
      moreBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const next = !state.moreMenuOpen;
        closeAllPopovers();
        state.moreMenuOpen = next;
        render();
      });
    }

    const keyPickerBtn = document.getElementById('btn-toggle-key-picker');
    if (keyPickerBtn) {
      keyPickerBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const next = !state.keyPickerOpen;
        closeAllPopovers();
        state.keyPickerOpen = next;
        render();
      });
    }

    document.querySelectorAll('[data-pick-key]').forEach((el) => {
      el.addEventListener('click', () => {
        const kid = el.getAttribute('data-pick-key') || '';
        state.activeKeyId = kid || undefined;
        closeAllPopovers();
        vscode.postMessage({ type: 'setActiveKey', id: kid });
        render();
      });
    });

    document.querySelectorAll('[data-nav-view]').forEach((el) => {
      el.addEventListener('click', () => {
        state.view = el.getAttribute('data-nav-view');
        closeAllPopovers();
        render();
      });
    });

    const menuAddKey = document.getElementById('menu-add-key');
    if (menuAddKey) menuAddKey.addEventListener('click', openAddModal);

    const menuDetect = document.getElementById('menu-autodetect');
    if (menuDetect) {
      menuDetect.addEventListener('click', () => {
        closeAllPopovers();
        state.view = 'keys';
        vscode.postMessage({ type: 'autoDetect' });
        render();
      });
    }

    const menuAuto = document.getElementById('menu-toggle-autoswitch');
    if (menuAuto) menuAuto.addEventListener('click', () => { closeAllPopovers(); vscode.postMessage({ type: 'toggleAutoswitch' }); });

    const menuReset = document.getElementById('menu-reset-cooldowns');
    if (menuReset) menuReset.addEventListener('click', () => { closeAllPopovers(); vscode.postMessage({ type: 'resetCooldowns' }); });

    const menuNewChat = document.getElementById('menu-new-chat');
    if (menuNewChat) {
      menuNewChat.addEventListener('click', () => {
        closeAllPopovers();
        state.view = 'chat';
        state.draftChat = '';
        vscode.postMessage({ type: 'clearChat' });
      });
    }

    const menuClearChat = document.getElementById('menu-clear-chat');
    if (menuClearChat) menuClearChat.addEventListener('click', () => { closeAllPopovers(); vscode.postMessage({ type: 'clearChat' }); });

    const menuRefreshCtx = document.getElementById('menu-refresh-ctx');
    if (menuRefreshCtx) menuRefreshCtx.addEventListener('click', () => { closeAllPopovers(); vscode.postMessage({ type: 'refreshContext' }); });

    const menuTestAll = document.getElementById('menu-test-all');
    if (menuTestAll) menuTestAll.addEventListener('click', () => { closeAllPopovers(); vscode.postMessage({ type: 'testAll' }); });

    const copyDebug = document.getElementById('btn-copy-debug');
    if (copyDebug) copyDebug.addEventListener('click', () => vscode.postMessage({ type: 'copyFeedbackInfo' }));

    const openAdd = (id) => {
      const btn = document.getElementById(id);
      if (btn) btn.addEventListener('click', openAddModal);
    };
    openAdd('btn-top-add');
    openAdd('btn-open-add-empty');
    openAdd('btn-open-add-keys');

    const closeModal = () => {
      state.modalOpen = false;
      state.dropdownOpen = false;
      render();
    };
    ['btn-close-modal', 'btn-close-modal-2'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.addEventListener('click', closeModal);
    });
    const backdrop = document.getElementById('modal-backdrop');
    if (backdrop) {
      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) closeModal();
      });
    }

    document.querySelectorAll('[data-modal-tab]').forEach((el) => {
      el.addEventListener('click', () => {
        state.modalTab = el.getAttribute('data-modal-tab');
        state.dropdownOpen = false;
        render();
      });
    });

    const ddBtn = document.getElementById('btn-toggle-dropdown');
    if (ddBtn) {
      ddBtn.addEventListener('click', () => {
        state.dropdownOpen = !state.dropdownOpen;
        render();
        if (state.dropdownOpen) {
          const si = document.getElementById('input-provider-search');
          if (si) si.focus();
        }
      });
    }

    const searchInput = document.getElementById('input-provider-search');
    if (searchInput) {
      searchInput.addEventListener('input', (e) => {
        state.providerSearch = e.target.value;
        const pos = e.target.selectionStart;
        render();
        const next = document.getElementById('input-provider-search');
        if (next) {
          next.focus();
          next.setSelectionRange(pos, pos);
        }
      });
    }

    const chkHide = document.getElementById('chk-hide-added');
    if (chkHide) {
      chkHide.addEventListener('change', (e) => {
        state.hideAdded = e.target.checked;
        render();
      });
    }

    document.querySelectorAll('[data-pick-provider]').forEach((el) => {
      el.addEventListener('click', () => {
        const pid = el.getAttribute('data-pick-provider');
        const prov = getProvider(pid);
        state.selectedProviderId = pid;
        state.draftModel = prov ? prov.defaultModel : '';
        state.dropdownOpen = false;
        render();
      });
    });

    document.querySelectorAll('[data-open-url]').forEach((el) => {
      el.addEventListener('click', () => {
        vscode.postMessage({ type: 'openExternal', url: el.getAttribute('data-open-url') });
      });
    });

    const bulkBtn = document.getElementById('btn-toggle-bulk');
    if (bulkBtn) {
      bulkBtn.addEventListener('click', () => {
        state.bulkPaste = !state.bulkPaste;
        render();
      });
    }

    const bindInput = (id, field) => {
      const el = document.getElementById(id);
      if (el) {
        el.addEventListener('input', (e) => {
          state[field] = e.target.value;
        });
      }
    };
    bindInput('input-key', 'draftKey');
    bindInput('input-label', 'draftLabel');
    bindInput('input-model', 'draftModel');
    bindInput('input-custom-url', 'draftCustomUrl');
    bindInput('input-custom-model', 'draftCustomModel');
    bindInput('input-custom-key', 'draftCustomKey');
    bindInput('input-custom-label', 'draftCustomLabel');
    bindInput('chat-input', 'draftChat');

    const styleSel = document.getElementById('input-custom-style');
    if (styleSel) {
      styleSel.addEventListener('change', (e) => {
        state.draftCustomStyle = e.target.value;
      });
    }

    const submitProv = document.getElementById('btn-submit-provider');
    if (submitProv) {
      submitProv.addEventListener('click', () => {
        vscode.postMessage({
          type: 'addProviderKey',
          providerId: state.selectedProviderId,
          apiKey: state.draftKey,
          bulk: state.bulkPaste,
          label: state.draftLabel,
          model: state.draftModel
        });
        state.draftKey = '';
        state.draftLabel = '';
        state.modalOpen = false;
        render();
      });
    }

    const submitCustom = document.getElementById('btn-submit-custom');
    if (submitCustom) {
      submitCustom.addEventListener('click', () => {
        vscode.postMessage({
          type: 'addCustomEndpoint',
          baseUrl: state.draftCustomUrl,
          apiStyle: state.draftCustomStyle,
          model: state.draftCustomModel,
          apiKey: state.draftCustomKey,
          label: state.draftCustomLabel
        });
        state.draftCustomKey = '';
        state.modalOpen = false;
        render();
      });
    }

    const pickFile = document.getElementById('btn-pick-file');
    if (pickFile) {
      pickFile.addEventListener('click', () => {
        vscode.postMessage({ type: 'importFile', fallbackProviderId: state.selectedProviderId });
        state.modalOpen = false;
        render();
      });
    }

    const sendChat = () => {
      const text = state.draftChat.trim();
      if (!text || state.busy) return;
      state.draftChat = '';
      vscode.postMessage({ type: 'sendChat', text });
    };
    const sendBtn = document.getElementById('btn-send-chat');
    if (sendBtn) sendBtn.addEventListener('click', sendChat);
    const chatInput = document.getElementById('chat-input');
    if (chatInput) {
      chatInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();
          sendChat();
        }
      });
    }

    const clearChat = document.getElementById('btn-clear-chat');
    if (clearChat) clearChat.addEventListener('click', () => vscode.postMessage({ type: 'clearChat' }));

    document.querySelectorAll('[data-apply-actions]').forEach((el) => {
      el.addEventListener('click', () => {
        const idx = Number(el.getAttribute('data-apply-actions'));
        if (Number.isInteger(idx)) {
          vscode.postMessage({ type: 'applyFileActions', index: idx });
        }
      });
    });

    const toggleAuto = document.getElementById('btn-toggle-autoswitch');
    if (toggleAuto) toggleAuto.addEventListener('click', () => vscode.postMessage({ type: 'toggleAutoswitch' }));

    document.querySelectorAll('[data-ctx-toggle]').forEach((el) => {
      el.addEventListener('click', () => {
        const key = el.getAttribute('data-ctx-toggle');
        state.contextFlags[key] = !state.contextFlags[key];
        vscode.postMessage({ type: 'updateContextFlags', flags: { [key]: state.contextFlags[key] } });
        render();
      });
    });

    const toggleHandoff = document.getElementById('btn-toggle-handoff');
    if (toggleHandoff) {
      toggleHandoff.addEventListener('click', () => {
        state.handoffDrawerOpen = !state.handoffDrawerOpen;
        render();
      });
    }

    const clipHandoff = document.getElementById('btn-clipboard-handoff');
    if (clipHandoff) {
      clipHandoff.addEventListener('click', () => {
        state.handoffDrawerOpen = true;
        vscode.postMessage({ type: 'handoffClipboard' });
      });
    }

    const refreshCtx = document.getElementById('btn-refresh-ctx');
    if (refreshCtx) refreshCtx.addEventListener('click', () => vscode.postMessage({ type: 'refreshContext' }));

    const noteInput = document.getElementById('input-handoff-note');
    if (noteInput) {
      noteInput.addEventListener('input', (e) => {
        state.contextFlags.customTaskNote = e.target.value;
        vscode.postMessage({ type: 'updateContextFlags', flags: { customTaskNote: e.target.value } });
      });
    }

    const clearNote = document.getElementById('btn-clear-note');
    if (clearNote) {
      clearNote.addEventListener('click', () => {
        state.contextFlags.customTaskNote = '';
        vscode.postMessage({ type: 'updateContextFlags', flags: { customTaskNote: '' } });
        render();
      });
    }

    const testAll = document.getElementById('btn-test-all');
    if (testAll) testAll.addEventListener('click', () => vscode.postMessage({ type: 'testAll' }));

    const runDetect = () => {
      state.view = 'keys';
      vscode.postMessage({ type: 'autoDetect' });
    };
    const detectBtn = document.getElementById('btn-autodetect');
    if (detectBtn) detectBtn.addEventListener('click', runDetect);
    const detectEmpty = document.getElementById('btn-autodetect-empty');
    if (detectEmpty) detectEmpty.addEventListener('click', runDetect);

    document.querySelectorAll('[data-connect-detected]').forEach((el) => {
      el.addEventListener('click', () =>
        vscode.postMessage({ type: 'connectDetected', id: el.getAttribute('data-connect-detected') })
      );
    });
    document.querySelectorAll('[data-pick-add]').forEach((el) => {
      el.addEventListener('click', () => {
        state.selectedProviderId = el.getAttribute('data-pick-add');
        state.modalTab = 'provider';
        openAddModal();
      });
    });
    document.querySelectorAll('[data-model-select]').forEach((el) => {
      el.addEventListener('change', (e) =>
        vscode.postMessage({
          type: 'setKeyModel',
          id: el.getAttribute('data-model-select'),
          model: e.target.value
        })
      );
    });

    const resetCd = document.getElementById('btn-reset-cooldowns');
    if (resetCd) resetCd.addEventListener('click', () => vscode.postMessage({ type: 'resetCooldowns' }));

    document.querySelectorAll('[data-use-key]').forEach((el) => {
      el.addEventListener('click', () =>
        vscode.postMessage({ type: 'setActiveKey', id: el.getAttribute('data-use-key') })
      );
    });
    document.querySelectorAll('[data-test-key]').forEach((el) => {
      el.addEventListener('click', () =>
        vscode.postMessage({ type: 'testKey', id: el.getAttribute('data-test-key') })
      );
    });
    document.querySelectorAll('[data-toggle-key]').forEach((el) => {
      el.addEventListener('click', () =>
        vscode.postMessage({ type: 'toggleKey', id: el.getAttribute('data-toggle-key') })
      );
    });
    document.querySelectorAll('[data-delete-key]').forEach((el) => {
      el.addEventListener('click', () =>
        vscode.postMessage({ type: 'deleteKey', id: el.getAttribute('data-delete-key') })
      );
    });
    document.querySelectorAll('[data-move-key]').forEach((el) => {
      el.addEventListener('click', () =>
        vscode.postMessage({
          type: 'moveKey',
          id: el.getAttribute('data-move-key'),
          dir: el.getAttribute('data-dir')
        })
      );
    });
  }

  window.addEventListener('message', (event) => {
    const msg = event.data;
    if (!msg) return;
    if (msg.type === 'state') {
      state.providers = msg.providers || [];
      state.keys = msg.keys || [];
      state.detectedServers = msg.detectedServers || [];
      state.activeKeyId = msg.activeKeyId;
      state.nextAutoKeyId = msg.nextAutoKeyId;
      state.switchEvents = msg.switchEvents || [];
      state.messages = msg.messages || [];
      state.config = msg.config || state.config;
      if (msg.contextSummary) state.contextSummary = msg.contextSummary;
      if (msg.contextFlags) state.contextFlags = msg.contextFlags;
      if (typeof msg.busy === 'boolean') state.busy = msg.busy;
      if (msg.toast !== undefined) {
        showToast(msg.toast, msg.toastType || 'ok');
      }
      if (!state.draftModel) {
        const prov = getProvider(state.selectedProviderId);
        if (prov) state.draftModel = prov.defaultModel;
      }
      render();
    } else if (msg.type === 'openAddKey') {
      openAddModal();
    } else if (msg.type === 'openGuide') {
      state.view = 'guide';
      render();
    }
  });

  document.addEventListener('click', (e) => {
    if (!state.settingsMenuOpen && !state.moreMenuOpen && !state.keyPickerOpen) return;
    const t = e.target;
    if (t && t.closest && (t.closest('.popover-menu') || t.closest('#btn-settings-menu') || t.closest('#btn-more-menu') || t.closest('#btn-toggle-key-picker'))) {
      return;
    }
    closeAllPopovers();
    render();
  });

  render();
  vscode.postMessage({ type: 'ready' });
})();
