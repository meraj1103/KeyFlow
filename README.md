# KeyFlow — Universal AI Router & Autoswitch

A minimalist, production VS Code extension that works in **Antigravity IDE, VS Code, Cursor, Windsurf, and VSCodium**.

## Features
- **Local, API & Custom Endpoints:** Connect FreeLLMAPI (`127.0.0.1:31415`), Ollama (`11434`), LM Studio (`1234`), vLLM, Jan, OpenRouter, Groq, Google Gemini, Cerebras, SambaNova, OpenAI, Anthropic, DeepSeek, Mistral, Together AI, Fireworks, Cohere, Hugging Face, NVIDIA NIM, GitHub Models, xAI, Perplexity, search keys (Tavily, Exa, Firecrawl, Linkup, Brave Search, Parallel), or any custom OpenAI/Anthropic-compatible endpoint.
- **`Get API key ↗` Shortcut:** Right below the platform dropdown when adding any provider key.
- **Bulk Paste & File Import:** Click `Paste several` for multi-line keys/`.env` text, or use the `Import file` tab for `.env`, `.json`, and `.txt` files with automatic provider detection.
- **Automatic Selection & Autoswitch:** Picks the top healthy key automatically. On `429`, `401/403`, `402`, `5xx`, timeout, or network error, it puts that key on cooldown and retries the next healthy key seamlessly.
- **Encrypted Storage:** API keys are stored via VS Code's built-in `SecretStorage`.
- **Built-in Guide Tab:** Step-by-step setup instructions right inside the extension.

## Install in Any VS Code-Based IDE
1. Open Extensions panel (`Ctrl+Shift+X`)
2. Click `…` → **Install from VSIX…**
3. Select `keyflow-router-1.0.0.vsix`
4. Click the **KeyFlow** key icon in the Activity Bar

## Development
```bash
npm install
npm test
npm run package
```
