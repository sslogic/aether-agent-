# aether-agent-

this is a agentic harness that allows you do choose any model, over your hardware, google silicon, or by api. its geared for users with minimal understanding of llms and software. but has features most people will want. coding with tools calls, and skills preconfigured. it has a new feature integration , book and story writing, including location naming and descriptions so the model can use specific features in the location, character descriptions so the model can write according to the personality you want the charcter to play, lets you state the plot, and chapter goals, alomg with other enviromental factors that could effect the story, roleplaying with any model you want, and sending that roleplay into a section of the book if you want to push the story or interaction between the model the character in a specific way, characters can be loaded from lonelytavern character cards, scriptwriting, including emotions the actor should displa , image and movie can be used to skin some characters in other games, or create storyboards for new skins, and osint research that can search the internet, webpages, and any part of the web for info about anyone publically available. it can also delelope facial recognition database and scan images for known and unkown people and compair them to other known people it finds from a internet image search. this harness does not restrict what model you use, or how you use it. please dont use this for nefarious purposes. any use of this software is at your own risk. i am not responsible for the actions of the agents, the ai or you. only you are.

---

## What's Included in Aether Agentic Studio

### Model Flexibility & Hardware
- **Run Any Model Anywhere**: Local `llama.cpp` GGUF models on your CPU/GPU, Google Colab cloud GPU ("Google silicon"), SSH remote GPU/Ollama tunnels, or any OpenAI-compatible external API (`Authorization: Bearer` key support for OpenRouter, OpenAI, Gemini, Anthropic, Ollama, LM Studio).
- **Hardware Scanner & Oversized-VRAM Recommender**: Automatically inspects your GPU VRAM, CPU, and RAM, and recommends quantized models and MoE CPU-offloading flags.
- **Multi-Source Model Hub & Downloader**: Browse and download models directly inside the app from Hugging Face, Civitai, Ollama, ModelScope, GitHub, and Unsloth.

### Creative Writing, Roleplay & Scriptwriting
- **Book Publishing Studio**: Full chapter manager, word counter, AI Co-Author Continue, and Markdown/HTML export.
- **Story Bible**: Structured locations (names + visual descriptions), characters (descriptions + personality), overall plot, chapter goals, and environmental factors automatically injected into AI prompts.
- **Roleplay Studio**: Roleplay with any model and click **Send Roleplay to Book Chapter** to fold scenes directly into your manuscript.
- **LonelyTavern / SillyTavern Character Cards**: Import `.json` and metadata-embedded `.png` character cards straight into your Story Bible and Roleplay roster.
- **Scriptwriting Mode**: Screenplay formatting with explicit actor emotion cues (e.g., `[ANXIOUS, WHISPERING]`).
- **Daily Journal & Brainstorming Studio**: Private dated journal with mood/tags and AI reflection, plus a categorized brainstorming board.

### Coding, Productivity & Media
- **Coding Studio & Feature Integrator**: Autonomous coding agent with streaming tool calls, file tree/editor, terminal runner, preconfigured skills, and a self-upgrade **Feature Integrator** mode.
- **Docs & Sheets (2-in-1) + Multi-Pass AI Scratchpad**: Rich-text document editor, spreadsheet with `=SUM`/`=AVG` formulas, and iterative AI scratchpad.
- **Image, Video & Storyboard Studio**: Native image/video generation, multi-panel storyboards, reference-image game reskinning, Auto-VRAM swap, and a **Colab LoRA / Style Trainer** notebook (`colab/Aether_Style_Trainer.ipynb`).

### Self-Learning OSINT & Facial Recognition
- **Self-Learning Search Resource Database**: Pre-seeded with Google, DuckDuckGo, Excite, Bing, Yahoo, Brave Search, Startpage, Mojeek, Wikimedia Commons, Internet Archive, Facebook Public Index, **Gopher** (Veronica-2 / Floodgap), and **Archie** gateways.
- **Lead-Following Crawler**: Follows outbound links and images up to 4 hops / 15 pages (configurable) and automatically saves newly discovered domains/resources into `search_resources.json` so every search makes Aether smarter.
- **Facial Recognition Database**: Local ArcFace + structural similarity matching, saved Face Profiles, and one-click loading of discovered public images for comparison.

---

## Windows Installation (For Non-Technical Users)

1. Download the latest **`Aether-Agentic-Studio-Setup-1.0.0.exe`** from the **Releases** page (or build it from source below).
2. Run the installer and choose your **Install Directory** (defaults to `C:\Program Files\Aether\`, with folder permissions configured so Aether runs without needing Administrator on normal launches).
3. **Isolated Runtime Dependencies**: The installer informs you what Python runtime is needed and asks permission to search your PC:
   - Choose **Yes** to copy an existing Python installation into `<InstallDir>\runtime\` and download only what is missing.
   - Choose **No** to download a clean, isolated Python runtime directly into `<InstallDir>\runtime\`.
   - Because all dependencies live inside the Aether folder, uninstalling system software never breaks Aether, and uninstalling Aether removes everything cleanly.
4. **Portable Setup Archive (`aetheragentData.dav`)**:
   - Have a previous `aetheragentData.dav` backup? Select it during install (or search for it inside the First-Run Setup Wizard) to restore all keys, endpoints, and search databases in one click.
   - During uninstall, Aether offers to export your settings to `Documents\aetheragentData.dav` before removing the folder.

## First-Run Setup Wizard

All external accounts (OpenAI/OpenRouter API, Google Colab/Drive, ngrok, Cloudflare Tunnel, Hugging Face) are **100% optional** — click **Skip for now (Use Local Only)** to start immediately, or follow the built-in step-by-step walkthrough cards with direct links, *"Why do I need this?"* explanations, and live connection tests.

---

## Building From Source

```powershell
npm install
npm run build
npm start
```

To package the Windows installer:
```powershell
npm run pack:win
# Then compile installer/aether-setup.iss with Inno Setup (ISCC.exe)
```

See [GLOSSARY.md](./GLOSSARY.md) and [docs/adr/0001-isolated-writable-install-dir.md](./docs/adr/0001-isolated-writable-install-dir.md) for architecture and domain terminology.
