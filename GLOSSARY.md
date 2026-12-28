# Aether Agentic Studio

A self-contained Windows desktop harness for running local, remote GPU, and API-backed AI models across creative writing, coding, media generation, and research workflows.

## Language

### Packaging & Setup

**Install Directory**:
The single user-chosen folder on Windows (defaulting to `C:\Program Files\Aether\`) that holds the application, its **Isolated Runtime**, and all user data so that uninstalling removes everything cleanly.
_Avoid_: App folder, root dir, workspace

**Isolated Runtime**:
The private copies of third-party dependencies (such as Python and its packages) stored inside the **Install Directory** so Aether is unaffected if system-wide software is uninstalled.
_Avoid_: System dependencies, global venv

**First-Run Setup Wizard**:
The in-app guided onboarding flow that helps a non-technical user configure optional **External Services** and download AI models, with step-by-step walkthroughs, direct links, and live connection tests.
_Avoid_: Installer wizard, onboarding script

**External Service**:
An optional third-party account or remote backend (such as Google Colab, Hugging Face, ngrok, Cloudflare Tunnel, or an API provider) that extends Aether beyond local hardware.
_Avoid_: Plugin, integration, cloud account

**Setup Archive**:
A portable backup file (`aetheragentData.dav`) containing a user's **External Service** credentials, preferences, and local configuration—exportable before uninstall and importable during a fresh install.
_Avoid_: Config dump, backup zip, `aetheragentsData.dav`

### Creative Writing & Research

**Story Bible**:
The structured worldbuilding record for a book—covering locations, characters and personalities, plot, chapter goals, and environmental factors—injected into AI co-authoring prompts.
_Avoid_: Lore sheet, book notes, metadata

**Character Card**:
A portable character definition imported from LonelyTavern, SillyTavern, or TavernAI (`.json` or metadata-embedded `.png`) that can be used in **Story Bible** entries or roleplay sessions.
_Avoid_: Persona file, bot config

**Roleplay Scene**:
An interactive multi-turn conversation between the user and an AI model playing one or more characters, which can be sent directly into a book chapter.
_Avoid_: Chat log, RP thread

**Face Profile**:
A saved reference identity in the local facial recognition database used to classify detected faces in scanned or web-searched images as known or unknown.
_Avoid_: Face record, person entry

**Search Resource Database**:
The persistent, self-expanding catalog of web domains, archives, Gopher servers, and Archie indexes that Aether queries during OSINT and image searches and automatically grows as it follows leads to new sources.
_Avoid_: Bookmarks, crawl list, places-to-search list

### Memory & Tooling

**Obsidian Vault**:
A user-selected local folder of Markdown notes (`.md` with YAML frontmatter and `[[wikilinks]]`) that Aether reads and writes directly for automatic session logging (`Aether/Logs/`), long-term AI memory (`Aether/Memory/`), and opt-in collection mirroring (`Aether/Collections/`).
_Avoid_: Knowledge base, wiki folder, note store

**MCP Server**:
An external Model Context Protocol tool server (local `stdio` or remote Streamable HTTP/SSE) configured in Aether's unified Plugins panel so OpenAI, Claude, and local models can discover and invoke external tools.
_Avoid_: Extension script, custom action, tool backend

**Provider Profile**:
A saved LLM backend configuration (OpenAI, Anthropic/Claude, or Local/Custom) stored in `setup_config.json` and selectable per section in `section_models.json`.
_Avoid_: API slot, model preset
