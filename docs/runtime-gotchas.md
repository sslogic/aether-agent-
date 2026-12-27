# Runtime & External Integration Gotchas

Non-obvious environment constraints discovered during development:

- **Hugging Face Repo IDs**: Never guess a Hugging Face GGUF repo ID; verify it against `https://huggingface.co/api/models?search=<q>&filter=gguf` before adding to `src/sections/ColabSetupPage.tsx`. Ollama requires the `hf.co/` prefix for Hugging Face GGUF repos.
- **ngrok v3.20+ in Colab**: `pyngrok`'s `domain`/`hostname` YAML options fail on ngrok v3.20+. Invoke the `ngrok` CLI directly with `--url=https://<domain> --host-header=localhost:11434`, and wrap `ngrok.set_auth_token(...)` in `try/except` for cell re-runs.
- **Remote LLM Streaming**: Remote ngrok/Colab endpoints time out at 300s (`503`) if `stream: false`. Always keep `stream: isRemote` in `server/llama.mjs`.
- **Electron `data:text/html` Popups**: `navigator.clipboard.writeText()` is blocked on `data:` origins; use a hidden `<textarea>` + `document.execCommand('copy')`.
- **Electron Embedded `<webview>`**: Google blocks sign-in in embedded webviews and Chrome does not share cookies with Electron. Launch Colab via `openChromeApp` (`chrome.exe --app=<url>`) paired with an `alwaysOnTop: true` Guide `BrowserWindow`.
