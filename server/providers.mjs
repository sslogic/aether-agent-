import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { chatCompletion } from './llama.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const AETHER_HOME = process.env.AETHER_HOME || path.join(__dirname, '..');
const SETUP_CONFIG_FILE = path.join(AETHER_HOME, 'data', 'setup_config.json');

export function readSetupConfig() {
  try {
    if (fs.existsSync(SETUP_CONFIG_FILE)) {
      return JSON.parse(fs.readFileSync(SETUP_CONFIG_FILE, 'utf-8'));
    }
  } catch {
    // ignore corrupt config
  }
  return {};
}

export function detectProvider({ provider, endpoint = '', model = '' }) {
  const p = String(provider || '').toLowerCase().trim();
  if (p === 'anthropic' || p === 'claude') return 'anthropic';
  if (p === 'openai') return 'openai';
  if (/anthropic\.com/i.test(endpoint) || /^claude-/i.test(model)) return 'anthropic';
  if (/api\.openai\.com/i.test(endpoint)) return 'openai';
  return 'local';
}

export function resolveProviderConfig({ provider, endpoint, model, setupConfig } = {}) {
  const cfg = setupConfig || readSetupConfig();
  const resolvedProvider = detectProvider({ provider, endpoint, model });

  if (resolvedProvider === 'anthropic') {
    const profile = cfg.anthropic || {};
    return {
      provider: 'anthropic',
      baseUrl: (endpoint && /anthropic/i.test(endpoint) ? endpoint : profile.baseUrl || 'https://api.anthropic.com').replace(/\/$/, ''),
      apiKey: profile.apiKey || '',
      model: model || profile.defaultModel || 'claude-3-7-sonnet-latest',
    };
  }

  if (resolvedProvider === 'openai') {
    const profile = cfg.openai || {};
    return {
      provider: 'openai',
      baseUrl: (endpoint && /openai/i.test(endpoint) ? endpoint : profile.baseUrl || 'https://api.openai.com/v1').replace(/\/$/, ''),
      apiKey: profile.apiKey || cfg.apiKey || '',
      model: model || profile.defaultModel || 'gpt-4o-mini',
    };
  }

  return {
    provider: 'local',
    baseUrl: (endpoint || cfg.apiBaseUrl || 'http://127.0.0.1:8080/v1').replace(/\/$/, ''),
    apiKey: cfg.apiKey || '',
    model: model || cfg.apiModel || 'local-model',
  };
}

function buildXmlToolSystemPrompt(tools) {
  const list = tools
    .map((t) => `- ${t.name}: ${t.description || ''}\n  Input schema: ${JSON.stringify(t.inputSchema || { type: 'object', properties: {} })}`)
    .join('\n');
  return [
    'You have access to external tools. To call a tool, output ONLY an XML tag in this exact format:',
    '<tool>{"name": "tool_name", "arguments": { ... }}</tool>',
    'Available tools:',
    list,
  ].join('\n');
}

export function parseXmlToolCalls(text) {
  const toolCalls = [];
  const regex = /<tool>\s*([\s\S]*?)\s*<\/tool>/gi;
  let match;
  let idx = 0;
  while ((match = regex.exec(text)) !== null) {
    try {
      const parsed = JSON.parse(match[1]);
      if (parsed && parsed.name) {
        toolCalls.push({
          id: `xml_call_${Date.now()}_${idx++}`,
          name: String(parsed.name),
          arguments: parsed.arguments && typeof parsed.arguments === 'object' ? parsed.arguments : {},
        });
      }
    } catch {
      // ignore malformed XML tool call
    }
  }
  const cleanText = text.replace(regex, '').trim();
  return { cleanText, toolCalls };
}

async function callAnthropic({ baseUrl, apiKey, model, messages, tools, temperature = 0.7, maxTokens = 4096 }) {
  if (!apiKey) {
    throw new Error('Anthropic API key is not configured. Add it in Setup / Provider Profiles.');
  }

  const systemParts = [];
  const anthropicMessages = [];

  for (const m of messages || []) {
    if (m.role === 'system') {
      if (typeof m.content === 'string' && m.content.trim()) systemParts.push(m.content);
      continue;
    }
    if (m.role === 'tool') {
      anthropicMessages.push({
        role: 'user',
        content: [
          {
            type: 'tool_result',
            tool_use_id: m.tool_call_id || m.id || 'tool_call',
            content: typeof m.content === 'string' ? m.content : JSON.stringify(m.content),
          },
        ],
      });
      continue;
    }
    if (m.role === 'assistant' && Array.isArray(m.tool_calls) && m.tool_calls.length > 0) {
      const blocks = [];
      if (m.content) blocks.push({ type: 'text', text: String(m.content) });
      for (const tc of m.tool_calls) {
        blocks.push({
          type: 'tool_use',
          id: tc.id,
          name: tc.name,
          input: tc.arguments || {},
        });
      }
      anthropicMessages.push({ role: 'assistant', content: blocks });
      continue;
    }
    anthropicMessages.push({
      role: m.role === 'assistant' ? 'assistant' : 'user',
      content: typeof m.content === 'string' ? m.content : JSON.stringify(m.content || ''),
    });
  }

  const payload = {
    model,
    max_tokens: maxTokens,
    temperature,
    messages: anthropicMessages,
  };
  if (systemParts.length > 0) payload.system = systemParts.join('\n\n');
  if (Array.isArray(tools) && tools.length > 0) {
    payload.tools = tools.map((t) => ({
      name: t.name,
      description: t.description || '',
      input_schema: t.inputSchema || { type: 'object', properties: {} },
    }));
  }

  const res = await fetch(`${baseUrl}/v1/messages`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Anthropic API error (${res.status}): ${errText}`);
  }

  const data = await res.json();
  let content = '';
  const toolCalls = [];
  for (const block of data.content || []) {
    if (block.type === 'text') content += block.text || '';
    if (block.type === 'tool_use') {
      toolCalls.push({
        id: block.id,
        name: block.name,
        arguments: block.input && typeof block.input === 'object' ? block.input : {},
      });
    }
  }
  return { content: content.trim(), toolCalls, provider: 'anthropic', model };
}

async function callOpenAi({ baseUrl, apiKey, model, messages, tools, temperature = 0.7, maxTokens = 4096 }) {
  if (!apiKey && /api\.openai\.com/i.test(baseUrl)) {
    throw new Error('OpenAI API key is not configured. Add it in Setup / Provider Profiles.');
  }

  const openAiMessages = (messages || []).map((m) => {
    if (m.role === 'assistant' && Array.isArray(m.tool_calls) && m.tool_calls.length > 0) {
      return {
        role: 'assistant',
        content: m.content || null,
        tool_calls: m.tool_calls.map((tc) => ({
          id: tc.id,
          type: 'function',
          function: {
            name: tc.name,
            arguments: typeof tc.arguments === 'string' ? tc.arguments : JSON.stringify(tc.arguments || {}),
          },
        })),
      };
    }
    if (m.role === 'tool') {
      return {
        role: 'tool',
        tool_call_id: m.tool_call_id || m.id || 'tool_call',
        content: typeof m.content === 'string' ? m.content : JSON.stringify(m.content),
      };
    }
    return { role: m.role, content: m.content };
  });

  const payload = {
    model,
    messages: openAiMessages,
    temperature,
    max_tokens: maxTokens,
  };
  if (Array.isArray(tools) && tools.length > 0) {
    payload.tools = tools.map((t) => ({
      type: 'function',
      function: {
        name: t.name,
        description: t.description || '',
        parameters: t.inputSchema || { type: 'object', properties: {} },
      },
    }));
  }

  const headers = { 'Content-Type': 'application/json' };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`OpenAI API error (${res.status}): ${errText}`);
  }

  const data = await res.json();
  const msg = data.choices?.[0]?.message || {};
  const toolCalls = (msg.tool_calls || []).map((tc) => {
    let args = {};
    try {
      args = typeof tc.function?.arguments === 'string' ? JSON.parse(tc.function.arguments) : tc.function?.arguments || {};
    } catch {
      args = {};
    }
    return {
      id: tc.id,
      name: tc.function?.name || '',
      arguments: args,
    };
  });

  return { content: (msg.content || '').trim(), toolCalls, provider: 'openai', model };
}

export async function providerChatCompletion({
  provider,
  endpoint,
  model,
  messages,
  tools = [],
  temperature = 0.7,
  maxTokens = 4096,
  section = 'chat',
  setupConfig,
  preferXmlFallback = false,
}) {
  const resolved = resolveProviderConfig({ provider, endpoint, model, setupConfig });

  if (resolved.provider === 'anthropic') {
    return callAnthropic({
      baseUrl: resolved.baseUrl,
      apiKey: resolved.apiKey,
      model: resolved.model,
      messages,
      tools,
      temperature,
      maxTokens,
    });
  }

  if (resolved.provider === 'openai') {
    return callOpenAi({
      baseUrl: resolved.baseUrl,
      apiKey: resolved.apiKey,
      model: resolved.model,
      messages,
      tools,
      temperature,
      maxTokens,
    });
  }

  // Local / Custom OpenAI-compatible endpoint
  if (Array.isArray(tools) && tools.length > 0) {
    if (!preferXmlFallback) {
      try {
        return await callOpenAi({
          baseUrl: resolved.baseUrl,
          apiKey: resolved.apiKey,
          model: resolved.model,
          messages,
          tools,
          temperature,
          maxTokens,
        });
      } catch {
        // Fall back to XML tool calling for local models that reject native tools
      }
    }
    const xmlSystem = buildXmlToolSystemPrompt(tools);
    const augmented = [{ role: 'system', content: xmlSystem }, ...(messages || [])];
    const reply = await chatCompletion({
      endpoint: resolved.baseUrl,
      model: resolved.model,
      messages: augmented,
      temperature,
      section,
    });
    const { cleanText, toolCalls } = parseXmlToolCalls(reply);
    return { content: cleanText, toolCalls, provider: 'local', model: resolved.model };
  }

  const reply = await chatCompletion({
    endpoint: resolved.baseUrl,
    model: resolved.model,
    messages,
    temperature,
    section,
  });
  return { content: reply, toolCalls: [], provider: 'local', model: resolved.model };
}
