const axios = require('axios');
const Execution = require('../models/Execution');
const { analyzeFailure } = require('./selfHealing');
const { agentExecutors } = require('./agentExecutor');

/* ═══════════════════════════════════════════════════════════════════════════
   REAL NODE EXECUTORS
   Every executor calls REAL external APIs when credentials are provided.
   Falls back to simulation only when no credentials are configured.
   ═══════════════════════════════════════════════════════════════════════════ */

// Helper: resolve template variables like {{data.field}} or {{$json.field}}
function resolveTemplates(str, context) {
  if (typeof str !== 'string') return str;
  return str.replace(/\{\{([^}]+)\}\}/g, (_, path) => {
    const trimmed = path.trim();
    const resolved = trimmed
      .replace(/^\$json\./, 'data.')
      .replace(/^input\./, 'data.');
    const parts = resolved.split('.');
    let val = context;
    for (const p of parts) {
      if (val == null) return '';
      val = val[p];
    }
    return val !== undefined && val !== null ? String(val) : '';
  });
}

// Helper: parse JSON safely
function safeJSON(str, fallback = {}) {
  if (typeof str === 'object') return str;
  try { return JSON.parse(str); } catch { return fallback; }
}

/* ────────────────────────────────────────────── */
const nodeExecutors = {

  /* ═══════════════ TRIGGERS ═══════════════ */

  manual_trigger: async (_node, input) => ({
    triggered: true,
    timestamp: new Date().toISOString(),
    data: input || {},
  }),

  manual: async (_node, input) => ({
    triggered: true,
    timestamp: new Date().toISOString(),
    data: input || {},
  }),

  webhook_trigger: async (_node, input) => ({
    received: true,
    timestamp: new Date().toISOString(),
    headers: input?.headers || {},
    body: input?.body || input || {},
    method: input?.method || 'POST',
    path: input?.path || '/',
  }),

  webhook: async (_node, input) => ({
    received: true,
    timestamp: new Date().toISOString(),
    headers: input?.headers || {},
    body: input?.body || input || {},
    method: input?.method || 'POST',
  }),

  schedule_trigger: async (node, _input) => {
    const c = node.data?.config || {};
    return {
      scheduled: true,
      cron: c.cron || '0 * * * *',
      timezone: c.timezone || 'UTC',
      executedAt: new Date().toISOString(),
    };
  },

  schedule: async (node, _input) => {
    const c = node.data?.config || {};
    return { scheduled: true, cron: c.cron || '0 * * * *', executedAt: new Date().toISOString() };
  },

  gmail_trigger: async (_node, input) => ({
    received: true, from: 'trigger@gmail.com', subject: 'New Email',
    body: 'Triggered by incoming email.', data: input || {},
  }),

  emailTrigger: async (_node, _input) => ({
    received: true, from: 'sender@example.com', subject: 'Incoming trigger email',
    body: 'New data is available for processing.',
  }),

  /* ═══════════════ HTTP REQUEST (REAL) ═══════════════ */

  http_request: async (node, input) => {
    const c = node.data?.config || {};
    const method = (c.method || 'GET').toUpperCase();
    const url = resolveTemplates(c.url || '', { data: input });

    if (!url) throw new Error('HTTP Request: URL is required');

    const headers = { 'Content-Type': 'application/json' };

    // Authentication
    if (c.authentication === 'bearer' && c.bearerToken) {
      headers['Authorization'] = `Bearer ${resolveTemplates(c.bearerToken, { data: input })}`;
    } else if (c.authentication === 'basic' && c.username && c.password) {
      const b64 = Buffer.from(`${c.username}:${c.password}`).toString('base64');
      headers['Authorization'] = `Basic ${b64}`;
    } else if (c.authentication === 'header' && c.headerName && c.headerValue) {
      headers[c.headerName] = resolveTemplates(c.headerValue, { data: input });
    }

    // Custom headers
    if (c.sendHeaders && c.customHeaders) {
      const parsed = safeJSON(c.customHeaders, []);
      if (Array.isArray(parsed)) {
        parsed.forEach(h => { if (h.name && h.value) headers[h.name] = resolveTemplates(h.value, { data: input }); });
      } else if (typeof parsed === 'object') {
        Object.entries(parsed).forEach(([k, v]) => { headers[k] = resolveTemplates(String(v), { data: input }); });
      }
    }

    // Query params
    let params = {};
    if (c.sendQueryParams && c.queryParams) {
      const parsed = safeJSON(c.queryParams, []);
      if (Array.isArray(parsed)) {
        parsed.forEach(p => { if (p.name && p.value) params[p.name] = resolveTemplates(p.value, { data: input }); });
      } else if (typeof parsed === 'object') {
        params = parsed;
      }
    }

    // Body
    let data = undefined;
    if (['POST', 'PUT', 'PATCH'].includes(method) && c.sendBody) {
      data = c.bodyContent ? safeJSON(resolveTemplates(c.bodyContent, { data: input })) : input;
    }

    try {
      const response = await axios({
        method: method.toLowerCase(), url, headers, params, data,
        timeout: Number(c.timeout) || 10000,
        maxRedirects: c.followRedirects === false ? 0 : 5,
        validateStatus: () => true,
      });

      let responseData = response.data;
      if (c.responseFormat === 'text' && typeof responseData !== 'string') {
        responseData = JSON.stringify(responseData);
      }
      return { statusCode: response.status, statusText: response.statusText, headers: response.headers, data: responseData, url, method };
    } catch (err) {
      throw new Error(`HTTP Request failed: ${err.message}`);
    }
  },

  httpRequest: async (node, input) => nodeExecutors.http_request(node, input),

  /* ═══════════════ EMAIL ═══════════════ */

  gmail_send: async (node, input) => {
    const c = node.data?.config || {};
    // Real Gmail via OAuth2 access token (use Gmail REST API)
    const accessToken = c.accessToken || c.credential;
    if (!accessToken) throw new Error('Gmail: accessToken is required. Connect Gmail OAuth2 in Integrations.');
    try {
      const to = resolveTemplates(c.to || '', { data: input });
      const subject = resolveTemplates(c.subject || '', { data: input });
      const body = resolveTemplates(c.body || '', { data: input });
      const mimeType = body.trim().startsWith('<') ? 'text/html' : 'text/plain';
      const rawMessage = [
        `To: ${to}`,
        c.cc ? `Cc: ${resolveTemplates(c.cc, { data: input })}` : '',
        `Subject: ${subject}`,
        `MIME-Version: 1.0`,
        `Content-Type: ${mimeType}; charset=utf-8`,
        '',
        body,
      ].filter(l => l !== '').join('\r\n');
      const encoded = Buffer.from(rawMessage).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
      const response = await axios.post(
        'https://gmail.googleapis.com/gmail/v1/users/me/messages/send',
        { raw: encoded },
        { headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' }, timeout: 15000 }
      );
      return { sent: true, to, subject, messageId: response.data.id, threadId: response.data.threadId, labelIds: response.data.labelIds };
    } catch (err) {
      throw new Error(`Gmail: ${err.response?.data?.error?.message || err.message}`);
    }
  },

  outlook_send: async (node, input) => {
    const c = node.data?.config || {};
    // Real Outlook via Microsoft Graph API
    const accessToken = c.accessToken || c.credential;
    if (!accessToken) throw new Error('Outlook: accessToken is required. Connect via Microsoft OAuth2.');
    try {
      const to = resolveTemplates(c.to || '', { data: input });
      const subject = resolveTemplates(c.subject || '', { data: input });
      const body = resolveTemplates(c.body || '', { data: input });
      const response = await axios.post(
        'https://graph.microsoft.com/v1.0/me/sendMail',
        {
          message: {
            subject,
            body: { contentType: body.trim().startsWith('<') ? 'HTML' : 'Text', content: body },
            toRecipients: to.split(',').map(e => ({ emailAddress: { address: e.trim() } })),
          },
          saveToSentItems: true,
        },
        { headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' }, timeout: 15000 }
      );
      return { sent: true, to, subject, status: 'delivered', httpStatus: response.status };
    } catch (err) {
      throw new Error(`Outlook: ${err.response?.data?.error?.message || err.message}`);
    }
  },

  sendgrid_email: async (node, input) => {
    const c = node.data?.config || {};
    if (!c.apiKey) throw new Error('SendGrid: apiKey is required');
    try {
      const toEmail = resolveTemplates(c.to, { data: input });
      const fromEmail = resolveTemplates(c.from || 'noreply@example.com', { data: input });
      const subject = resolveTemplates(c.subject || 'No Subject', { data: input });
      const htmlContent = resolveTemplates(c.html || c.body || '', { data: input });
      const payload = {
        personalizations: [{ to: [{ email: toEmail }] }],
        from: { email: fromEmail },
        subject,
        content: [{ type: htmlContent.trim().startsWith('<') ? 'text/html' : 'text/plain', value: htmlContent }],
      };
      if (c.templateId) {
        payload.template_id = c.templateId;
        delete payload.content;
      }
      const response = await axios.post('https://api.sendgrid.com/v3/mail/send', payload, {
        headers: { 'Authorization': `Bearer ${c.apiKey}`, 'Content-Type': 'application/json' }, timeout: 10000,
      });
      return { sent: true, statusCode: response.status, messageId: response.headers['x-message-id'] || null };
    } catch (err) {
      throw new Error(`SendGrid: ${err.response?.data?.errors?.[0]?.message || err.message}`);
    }
  },

  sendEmail: async (node, input) => nodeExecutors.sendgrid_email(node, input),

  /* ═══════════════ SLACK (REAL Webhook) ═══════════════ */

  slack_message: async (node, input) => {
    const c = node.data?.config || {};
    const webhookUrl = c.webhookUrl || c.credential;

    if (webhookUrl && webhookUrl.startsWith('https://hooks.slack.com/')) {
      try {
        const message = resolveTemplates(c.message || c.text || '', { data: input });
        const payload = { text: message };
        if (c.channel) payload.channel = c.channel;
        await axios.post(webhookUrl, payload, { timeout: 10000 });
        return { sent: true, channel: c.channel || '#general', message, timestamp: new Date().toISOString(), status: 'delivered' };
      } catch (err) {
        throw new Error(`Slack: ${err.response?.data || err.message}`);
      }
    }
    throw new Error('Slack: webhookUrl is required. Add a Slack Incoming Webhook URL in the node config.');
  },

  slack_trigger: async (_node, input) => ({ received: true, event: 'message', channel: '#general', data: input || {} }),

  /* ═══════════════ DISCORD (REAL Webhook) ═══════════════ */

  discord_message: async (node, input) => {
    const c = node.data?.config || {};
    const webhookUrl = c.webhookUrl || c.credential;

    if (webhookUrl && webhookUrl.includes('discord.com/api/webhooks/')) {
      try {
        const content = resolveTemplates(c.message || c.content || '', { data: input });
        const payload = { content };
        if (c.username) payload.username = c.username;
        if (c.embedTitle || c.embedDescription) {
          payload.embeds = [{
            title: resolveTemplates(c.embedTitle || '', { data: input }),
            description: resolveTemplates(c.embedDescription || '', { data: input }),
            color: parseInt((c.embedColor || '#5865F2').replace('#', ''), 16),
          }];
        }
        await axios.post(webhookUrl, payload, { headers: { 'Content-Type': 'application/json' }, timeout: 10000 });
        return { sent: true, message: content, timestamp: new Date().toISOString(), status: 'delivered' };
      } catch (err) {
        throw new Error(`Discord: ${err.response?.data?.message || err.message}`);
      }
    }
    throw new Error('Discord: webhookUrl (discord.com/api/webhooks/...) is required.');
  },

  /* ═══════════════ TELEGRAM (REAL Bot API) ═══════════════ */

  telegram_send: async (node, input) => {
    const c = node.data?.config || {};
    const botToken = c.botToken || c.credential;
    const chatId = resolveTemplates(c.chatId || '', { data: input });

    if (botToken && chatId) {
      try {
        const text = resolveTemplates(c.message || c.text || '', { data: input });
        const response = await axios.post(`https://api.telegram.org/bot${botToken}/sendMessage`, {
          chat_id: chatId, text, parse_mode: c.parseMode || 'HTML',
        }, { timeout: 10000 });
        return { sent: true, chatId, messageId: response.data.result?.message_id, text, timestamp: new Date().toISOString(), status: 'delivered' };
      } catch (err) {
        throw new Error(`Telegram: ${err.response?.data?.description || err.message}`);
      }
    }
    throw new Error('Telegram: botToken and chatId are required.');
  },

  /* ═══════════════ MICROSOFT TEAMS ═══════════════ */

  teams_message: async (node, input) => {
    const c = node.data?.config || {};
    const webhookUrl = c.webhookUrl || c.credential;
    if (webhookUrl && webhookUrl.includes('webhook.office.com')) {
      try {
        const text = resolveTemplates(c.message || '', { data: input });
        await axios.post(webhookUrl, {
          '@type': 'MessageCard', summary: 'Workflow Notification',
          sections: [{ activityTitle: resolveTemplates(c.title || 'Notification', { data: input }), text }],
        }, { timeout: 10000 });
        return { sent: true, message: text, status: 'delivered' };
      } catch (err) {
        throw new Error(`Teams: ${err.message}`);
      }
    }
    throw new Error('Teams: webhookUrl (webhook.office.com) is required.');
  },

  /* ═══════════════ TWILIO SMS (REAL) ═══════════════ */

  twilio_sms: async (node, input) => {
    const c = node.data?.config || {};
    if (c.accountSid && c.authToken && c.from && c.to) {
      try {
        const params = new URLSearchParams();
        params.append('To', resolveTemplates(c.to, { data: input }));
        params.append('From', c.from);
        params.append('Body', resolveTemplates(c.body || c.message || '', { data: input }));
        const response = await axios.post(`https://api.twilio.com/2010-04-01/Accounts/${c.accountSid}/Messages.json`, params, {
          auth: { username: c.accountSid, password: c.authToken }, timeout: 10000,
        });
        return { sent: true, sid: response.data.sid, to: response.data.to, from: response.data.from, status: response.data.status };
      } catch (err) {
        throw new Error(`Twilio: ${err.response?.data?.message || err.message}`);
      }
    }
    throw new Error('Twilio: accountSid, authToken, from, and to are required.');
  },

  /* ═══════════════ WHATSAPP (Meta Business API) ═══════════════ */

  whatsapp_send: async (node, input) => {
    const c = node.data?.config || {};
    const accessToken = c.accessToken || c.credential;
    const phoneNumberId = c.phoneNumberId;
    if (accessToken && phoneNumberId) {
      try {
        const to = resolveTemplates(c.to || '', { data: input });
        const message = resolveTemplates(c.message || c.text || '', { data: input });
        const response = await axios.post(`https://graph.facebook.com/v18.0/${phoneNumberId}/messages`, {
          messaging_product: 'whatsapp', to, type: 'text', text: { body: message },
        }, { headers: { 'Authorization': `Bearer ${accessToken}`, 'Content-Type': 'application/json' }, timeout: 10000 });
        return { sent: true, to, messageId: response.data.messages?.[0]?.id, status: 'delivered' };
      } catch (err) {
        throw new Error(`WhatsApp: ${err.response?.data?.error?.message || err.message}`);
      }
    }
    throw new Error('WhatsApp: accessToken and phoneNumberId are required.');
  },

  /* ═══════════════ OPENAI (REAL) ═══════════════ */

  openai_complete: async (node, input) => {
    const c = node.data?.config || {};
    if (c.apiKey) {
      try {
        const messages = [];
        if (c.systemPrompt) messages.push({ role: 'system', content: resolveTemplates(c.systemPrompt, { data: input }) });
        messages.push({ role: 'user', content: resolveTemplates(c.prompt || c.message || '', { data: input }) });
        const response = await axios.post('https://api.openai.com/v1/chat/completions', {
          model: c.model || 'gpt-4o-mini', messages,
          temperature: Number(c.temperature) || 0.7, max_tokens: Number(c.maxTokens) || 1024,
        }, { headers: { 'Authorization': `Bearer ${c.apiKey}`, 'Content-Type': 'application/json' }, timeout: 60000 });
        const choice = response.data.choices?.[0];
        return { response: choice?.message?.content || '', model: response.data.model, usage: response.data.usage, finishReason: choice?.finish_reason, id: response.data.id };
      } catch (err) {
        throw new Error(`OpenAI: ${err.response?.data?.error?.message || err.message}`);
      }
    }
    throw new Error('OpenAI: apiKey is required.');
  },

  openai_embed: async (node, input) => {
    const c = node.data?.config || {};
    if (c.apiKey) {
      try {
        const response = await axios.post('https://api.openai.com/v1/embeddings', {
          model: c.model || 'text-embedding-3-small', input: resolveTemplates(c.text || '', { data: input }),
        }, { headers: { 'Authorization': `Bearer ${c.apiKey}`, 'Content-Type': 'application/json' }, timeout: 30000 });
        return { embedding: response.data.data?.[0]?.embedding, model: response.data.model, usage: response.data.usage, dimensions: response.data.data?.[0]?.embedding?.length };
      } catch (err) {
        throw new Error(`OpenAI Embeddings: ${err.response?.data?.error?.message || err.message}`);
      }
    }
    throw new Error('OpenAI Embeddings: apiKey is required.');
  },

  /* ═══════════════ OPENROUTER (REAL) ═══════════════ */

  openrouter_complete: async (node, input) => {
    const c = node.data?.config || {};
    if (c.apiKey) {
      try {
        const messages = [];
        if (c.systemPrompt) messages.push({ role: 'system', content: resolveTemplates(c.systemPrompt, { data: input }) });
        messages.push({ role: 'user', content: resolveTemplates(c.prompt || '', { data: input }) });
        const body = {
          model: c.model || 'openai/gpt-4o-mini', messages,
          temperature: Number(c.temperature) || 0.7, max_tokens: Number(c.maxTokens) || 1024, top_p: Number(c.topP) || 1,
        };
        if (c.responseFormat === 'json_object') body.response_format = { type: 'json_object' };
        const response = await axios.post('https://openrouter.ai/api/v1/chat/completions', body, {
          headers: { 'Authorization': `Bearer ${c.apiKey}`, 'Content-Type': 'application/json', 'HTTP-Referer': 'https://automation-nocode.app', 'X-Title': 'Automation NoCode Platform' },
          timeout: 60000,
        });
        const choice = response.data.choices?.[0];
        return { response: choice?.message?.content || '', model: response.data.model, usage: response.data.usage, finishReason: choice?.finish_reason, id: response.data.id, provider: 'openrouter' };
      } catch (err) {
        throw new Error(`OpenRouter: ${err.response?.data?.error?.message || err.message}`);
      }
    }
    throw new Error('OpenRouter: apiKey is required.');
  },

  /* ═══════════════ ANTHROPIC CLAUDE (REAL) ═══════════════ */

  anthropic_claude: async (node, input) => {
    const c = node.data?.config || {};
    if (c.apiKey) {
      try {
        const messages = [{ role: 'user', content: resolveTemplates(c.prompt || '', { data: input }) }];
        const body = { model: c.model || 'claude-3-haiku-20240307', max_tokens: Number(c.maxTokens) || 1024, messages };
        if (c.systemPrompt) body.system = resolveTemplates(c.systemPrompt, { data: input });
        const response = await axios.post('https://api.anthropic.com/v1/messages', body, {
          headers: { 'x-api-key': c.apiKey, 'Content-Type': 'application/json', 'anthropic-version': '2023-06-01' }, timeout: 60000,
        });
        return { response: response.data.content?.[0]?.text || '', model: response.data.model, usage: response.data.usage, stopReason: response.data.stop_reason, id: response.data.id };
      } catch (err) {
        throw new Error(`Anthropic: ${err.response?.data?.error?.message || err.message}`);
      }
    }
    throw new Error('Anthropic Claude: apiKey is required.');
  },

  /* ═══════════════ GOOGLE GEMINI (REAL) ═══════════════ */

  google_gemini: async (node, input) => {
    const c = node.data?.config || {};
    if (c.apiKey) {
      try {
        const model = c.model || 'gemini-pro';
        const response = await axios.post(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${c.apiKey}`,
          { contents: [{ parts: [{ text: resolveTemplates(c.prompt || '', { data: input }) }] }], generationConfig: { temperature: Number(c.temperature) || 0.7, maxOutputTokens: Number(c.maxTokens) || 1024 } },
          { timeout: 60000 }
        );
        return { response: response.data.candidates?.[0]?.content?.parts?.[0]?.text || '', model, usage: response.data.usageMetadata };
      } catch (err) {
        throw new Error(`Gemini: ${err.response?.data?.error?.message || err.message}`);
      }
    }
    throw new Error('Google Gemini: apiKey is required.');
  },

  /* ═══════════════ ELEVENLABS TTS (REAL) ═══════════════ */

  elevenlabs_tts: async (node, input) => {
    const c = node.data?.config || {};
    if (c.apiKey) {
      try {
        const voiceId = c.voiceId || '21m00Tcm4TlvDq8ikWAM';
        const text = resolveTemplates(c.text || '', { data: input });
        if (!text) throw new Error('Text is required for TTS');
        const response = await axios.post(`https://api.elevenlabs.io/v1/text-to-speech/${voiceId}`, {
          text, model_id: c.modelId || 'eleven_multilingual_v2',
          voice_settings: { stability: Number(c.stability) || 0.5, similarity_boost: Number(c.similarityBoost) || 0.75 },
        }, {
          headers: { 'xi-api-key': c.apiKey, 'Content-Type': 'application/json', 'Accept': 'audio/mpeg' },
          responseType: 'arraybuffer', timeout: 30000,
        });
        const audioBase64 = Buffer.from(response.data).toString('base64');
        return {
          success: true, voiceId, text: text.substring(0, 100) + (text.length > 100 ? '...' : ''),
          audioFormat: c.outputFormat || 'mp3_44100_128', audioSize: `${(response.data.byteLength / 1024).toFixed(1)} KB`,
          audioBase64: audioBase64.substring(0, 200) + '...', _fullAudioBase64: audioBase64, status: 'generated',
        };
      } catch (err) {
        throw new Error(`ElevenLabs: ${err.response?.data?.detail?.message || err.message}`);
      }
    }
    throw new Error('ElevenLabs: apiKey is required.');
  },

  /* ═══════════════ HUGGINGFACE (REAL) ═══════════════ */

  huggingface_inference: async (node, input) => {
    const c = node.data?.config || {};
    if (c.apiKey) {
      try {
        const response = await axios.post(`https://api-inference.huggingface.co/models/${c.model || 'gpt2'}`,
          { inputs: resolveTemplates(c.prompt || c.text || '', { data: input }) },
          { headers: { 'Authorization': `Bearer ${c.apiKey}` }, timeout: 30000 });
        return { result: response.data, model: c.model, status: 'completed' };
      } catch (err) {
        throw new Error(`HuggingFace: ${err.response?.data?.error || err.message}`);
      }
    }
    throw new Error('HuggingFace: apiKey is required.');
  },

  /* ═══════════════ DATA TRANSFORMS ═══════════════ */

  transform_data: async (node, input) => {
    const c = node.data?.config || {};
    const operation = c.operation || 'passthrough';
    let result = input;
    switch (operation) {
      case 'pick':
        if (c.fields && typeof input === 'object') {
          const fields = c.fields.split(',').map(f => f.trim());
          result = {};
          fields.forEach(f => { if (input[f] !== undefined) result[f] = input[f]; });
        }
        break;
      case 'rename':
        if (c.mappings) {
          const mappings = safeJSON(c.mappings, {});
          result = { ...input };
          Object.entries(mappings).forEach(([from, to]) => { if (result[from] !== undefined) { result[to] = result[from]; delete result[from]; } });
        }
        break;
      case 'flatten':
        result = flattenObject(input);
        break;
      default:
        result = input;
    }
    return { transformed: true, operation, inputFields: Object.keys(input || {}), outputFields: Object.keys(result || {}), data: result };
  },

  transformData: async (node, input) => nodeExecutors.transform_data(node, input),

  /* ═══════════════ SET VALUES ═══════════════ */

  set_values: async (node, input) => {
    const c = node.data?.config || {};
    let values = {};
    if (c.values) {
      const parsed = safeJSON(c.values, {});
      for (const [key, val] of Object.entries(parsed)) {
        values[key] = resolveTemplates(String(val), { data: input, $json: input });
      }
    }
    if (c.keepOnlySet) return { data: values };
    return { data: { ...(typeof input === 'object' ? input : {}), ...values } };
  },

  /* ═══════════════ CODE / JAVASCRIPT ═══════════════ */

  code_javascript: async (node, input) => {
    const c = node.data?.config || {};
    const code = c.code || 'return input;';
    try {
      const AsyncFunction = Object.getPrototypeOf(async function(){}).constructor;
      const fn = new AsyncFunction('input', 'data', code);
      const result = await Promise.race([
        fn(input, input),
        new Promise((_, reject) => setTimeout(() => reject(new Error('Code execution timed out')), Number(c.timeout) || 5000)),
      ]);
      return { executed: true, result: result || {}, status: 'completed' };
    } catch (err) {
      throw new Error(`Code execution failed: ${err.message}`);
    }
  },

  /* ═══════════════ SWITCH / ROUTER ═══════════════ */

  switch: async (node, input) => {
    const c = node.data?.config || {};
    const field = resolveTemplates(c.field || '', { data: input });
    const rules = safeJSON(c.rules, []);
    let matchedOutput = Number(c.fallbackOutput) || 0;
    let matchedRule = null;
    for (const rule of rules) {
      if (String(rule.value) === String(field)) { matchedOutput = Number(rule.output) || 0; matchedRule = rule; break; }
    }
    return { evaluated: true, value: field, matchedRule, output: matchedOutput, data: input };
  },

  /* ═══════════════ CONDITIONS ═══════════════ */

  if_condition: async (node, input) => {
    const c = node.data?.config || {};
    const field = resolveTemplates(c.field || '', { data: input });
    const operator = c.operator || '==';
    const value = c.value || '';
    let result = false;
    switch (operator) {
      case '==': result = field == value; break;
      case '!=': result = field != value; break;
      case '>': result = Number(field) > Number(value); break;
      case '<': result = Number(field) < Number(value); break;
      case '>=': result = Number(field) >= Number(value); break;
      case '<=': result = Number(field) <= Number(value); break;
      case 'contains': result = String(field).includes(value); break;
      case 'notContains': result = !String(field).includes(value); break;
      case 'startsWith': result = String(field).startsWith(value); break;
      case 'endsWith': result = String(field).endsWith(value); break;
      case 'isEmpty': result = !field || field === '' || field === null; break;
      case 'isNotEmpty': result = !!field && field !== '' && field !== null; break;
      case 'regex': result = new RegExp(value).test(String(field)); break;
      default: result = field == value;
    }
    return { evaluated: true, condition: `${c.field} ${operator} ${value}`, result, branch: result ? 'true' : 'false', data: input };
  },

  ifElse: async (node, input) => nodeExecutors.if_condition(node, input),

  filter: async (node, input) => {
    const c = node.data?.config || {};
    const data = Array.isArray(input) ? input : (input?.data ? (Array.isArray(input.data) ? input.data : [input.data]) : [input]);
    const filtered = data.filter(item => {
      const fieldVal = item?.[c.field];
      switch (c.operator || '==') {
        case '==': return fieldVal == c.value;
        case '!=': return fieldVal != c.value;
        case 'contains': return String(fieldVal || '').includes(c.value);
        case 'exists': return fieldVal !== undefined && fieldVal !== null;
        default: return true;
      }
    });
    return { filtered: true, matchCount: filtered.length, totalCount: data.length, data: filtered };
  },

  merge: async (_node, input) => ({ merged: true, data: input }),

  delay: async (node, input) => {
    const c = node.data?.config || {};
    const ms = Math.min(Number(c.duration) || 1000, 10000);
    await new Promise(r => setTimeout(r, ms));
    return { delayed: true, duration: ms, resumedAt: new Date().toISOString(), data: input };
  },

  /* ═══════════════ RESPOND TO WEBHOOK ═══════════════ */

  respond_webhook: async (node, input) => {
    const c = node.data?.config || {};
    return {
      statusCode: Number(c.statusCode) || 200,
      body: safeJSON(resolveTemplates(c.responseBody || '{}', { data: input })),
      headers: safeJSON(c.headers || '{}'),
      _isWebhookResponse: true,
    };
  },

  /* ═══════════════ OUTPUTS ═══════════════ */

  log_output: async (_node, input) => ({ logged: true, timestamp: new Date().toISOString(), data: input }),
  logOutput: async (_node, input) => ({ logged: true, timestamp: new Date().toISOString(), data: input }),
  send_response: async (_node, input) => ({ statusCode: 200, body: input }),
  sendResponse: async (_node, input) => ({ statusCode: 200, body: input }),
  sendNotification: async (node, input) => {
    const c = node.data?.config || {};
    return { sent: true, channel: c.channel || 'push', message: resolveTemplates(c.message || 'Workflow notification', { data: input }), recipients: 1 };
  },

  /* ═══════════════ SPREADSHEETS ═══════════════ */

  google_sheets_append: async (node, input) => {
    const c = node.data?.config || {};
    const accessToken = c.accessToken || c.credential;
    if (!accessToken) throw new Error('Google Sheets: accessToken is required. Connect Google OAuth2.');
    try {
      const spreadsheetId = resolveTemplates(c.spreadsheetId || '', { data: input });
      const sheetName = resolveTemplates(c.sheetName || 'Sheet1', { data: input });
      const values = safeJSON(resolveTemplates(c.values || '[]', { data: input }), []);
      const rows = Array.isArray(values[0]) ? values : [values];
      const response = await axios.post(
        `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(sheetName)}!A1:append`,
        { values: rows },
        {
          headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
          params: { valueInputOption: 'USER_ENTERED', insertDataOption: 'INSERT_ROWS' },
          timeout: 15000,
        }
      );
      return { appended: true, spreadsheetId, sheetName, updatedRange: response.data.updates?.updatedRange, updatedRows: response.data.updates?.updatedRows };
    } catch (err) {
      throw new Error(`Google Sheets: ${err.response?.data?.error?.message || err.message}`);
    }
  },

  google_sheets_trigger: async (_node, input) => ({ event: 'row_added', data: input || {} }),

  updateSpreadsheet: async (node, input) => nodeExecutors.google_sheets_append(node, input),

  /* ═══════════════ CRM ═══════════════ */

  hubspot_contact: async (node, input) => {
    const c = node.data?.config || {};
    if (!c.apiKey) throw new Error('HubSpot: apiKey (Private App Token) is required');
    try {
      const properties = {
        email: resolveTemplates(c.email || '', { data: input }),
        firstname: resolveTemplates(c.firstName || '', { data: input }),
        lastname: resolveTemplates(c.lastName || '', { data: input }),
      };
      if (c.company) properties.company = resolveTemplates(c.company, { data: input });
      if (c.lifecycleStage) properties.lifecyclestage = c.lifecycleStage;
      // Upsert via search+update or create
      const searchRes = await axios.post(
        'https://api.hubapi.com/crm/v3/objects/contacts/search',
        { filterGroups: [{ filters: [{ propertyName: 'email', operator: 'EQ', value: properties.email }] }] },
        { headers: { 'Authorization': `Bearer ${c.apiKey}`, 'Content-Type': 'application/json' }, timeout: 10000 }
      );
      if (searchRes.data.total > 0) {
        const contactId = searchRes.data.results[0].id;
        const upd = await axios.patch(
          `https://api.hubapi.com/crm/v3/objects/contacts/${contactId}`,
          { properties },
          { headers: { 'Authorization': `Bearer ${c.apiKey}`, 'Content-Type': 'application/json' }, timeout: 10000 }
        );
        return { updated: true, contactId, properties: upd.data.properties };
      }
      const response = await axios.post(
        'https://api.hubapi.com/crm/v3/objects/contacts',
        { properties },
        { headers: { 'Authorization': `Bearer ${c.apiKey}`, 'Content-Type': 'application/json' }, timeout: 10000 }
      );
      return { created: true, contactId: response.data.id, properties: response.data.properties };
    } catch (err) {
      throw new Error(`HubSpot: ${err.response?.data?.message || err.message}`);
    }
  },

  hubspot_deal: async (node, input) => {
    const c = node.data?.config || {};
    if (!c.apiKey) throw new Error('HubSpot: apiKey is required');
    try {
      const properties = {
        dealname: resolveTemplates(c.dealName || '', { data: input }),
        amount: String(c.amount || 0),
        dealstage: c.stage || 'appointmentscheduled',
      };
      const response = await axios.post(
        'https://api.hubapi.com/crm/v3/objects/deals',
        { properties },
        { headers: { 'Authorization': `Bearer ${c.apiKey}`, 'Content-Type': 'application/json' }, timeout: 10000 }
      );
      return { created: true, dealId: response.data.id, properties: response.data.properties };
    } catch (err) {
      throw new Error(`HubSpot Deal: ${err.response?.data?.message || err.message}`);
    }
  },

  salesforce_lead: async (node, input) => {
    const c = node.data?.config || {};
    const accessToken = c.accessToken || c.credential;
    if (!accessToken || !c.instanceUrl) throw new Error('Salesforce: instanceUrl and accessToken are required');
    try {
      const lead = {
        FirstName: resolveTemplates(c.firstName || '', { data: input }),
        LastName: resolveTemplates(c.lastName || '', { data: input }),
        Email: resolveTemplates(c.email || '', { data: input }),
        Company: resolveTemplates(c.company || '', { data: input }),
      };
      const response = await axios.post(
        `${c.instanceUrl.replace(/\/$/, '')}/services/data/v58.0/sobjects/Lead`,
        lead,
        { headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' }, timeout: 10000 }
      );
      return { created: true, id: response.data.id, success: response.data.success };
    } catch (err) {
      throw new Error(`Salesforce: ${err.response?.data?.[0]?.message || err.message}`);
    }
  },

  mailchimp_subscribe: async (node, input) => {
    const c = node.data?.config || {};
    if (!c.apiKey || !c.server || !c.listId) throw new Error('Mailchimp: apiKey, server, and listId are required');
    try {
      const email = resolveTemplates(c.email || '', { data: input });
      const crypto = require('crypto');
      const emailHash = crypto.createHash('md5').update(email.toLowerCase()).digest('hex');
      const response = await axios.put(
        `https://${c.server}.api.mailchimp.com/3.0/lists/${c.listId}/members/${emailHash}`,
        {
          email_address: email,
          status_if_new: c.status || 'subscribed',
          status: c.status || 'subscribed',
          merge_fields: {
            FNAME: resolveTemplates(c.firstName || '', { data: input }),
            LNAME: resolveTemplates(c.lastName || '', { data: input }),
          },
        },
        { auth: { username: 'anystring', password: c.apiKey }, timeout: 10000 }
      );
      return { subscribed: true, id: response.data.id, email, status: response.data.status, webId: response.data.web_id };
    } catch (err) {
      throw new Error(`Mailchimp: ${err.response?.data?.detail || err.message}`);
    }
  },

  activecampaign_contact: async (node, input) => {
    const c = node.data?.config || {};
    if (!c.apiUrl || !c.apiKey) throw new Error('ActiveCampaign: apiUrl and apiKey are required');
    try {
      const baseUrl = c.apiUrl.replace(/\/$/, '');
      const email = resolveTemplates(c.email || '', { data: input });
      const contactData = {
        contact: {
          email,
          firstName: resolveTemplates(c.firstName || '', { data: input }),
          lastName: resolveTemplates(c.lastName || '', { data: input }),
        },
      };
      const response = await axios.post(`${baseUrl}/api/3/contact/sync`, contactData, {
        headers: { 'Api-Token': c.apiKey, 'Content-Type': 'application/json' }, timeout: 10000,
      });
      // Subscribe to list if listId provided
      if (c.listId && response.data.contact?.id) {
        await axios.post(`${baseUrl}/api/3/contactLists`, {
          contactList: { list: c.listId, contact: response.data.contact.id, status: 1 },
        }, { headers: { 'Api-Token': c.apiKey, 'Content-Type': 'application/json' }, timeout: 10000 });
      }
      return { created: true, contactId: response.data.contact?.id, email };
    } catch (err) {
      throw new Error(`ActiveCampaign: ${err.response?.data?.message || err.message}`);
    }
  },

  pipedrive_deal: async (node, input) => {
    const c = node.data?.config || {};
    if (!c.apiToken) throw new Error('Pipedrive: apiToken is required');
    try {
      const response = await axios.post(
        'https://api.pipedrive.com/v1/deals',
        {
          title: resolveTemplates(c.title || '', { data: input }),
          value: c.value || 0,
          currency: c.currency || 'USD',
        },
        { params: { api_token: c.apiToken }, timeout: 10000 }
      );
      return { created: true, id: response.data.data?.id, title: response.data.data?.title, status: response.data.data?.status };
    } catch (err) {
      throw new Error(`Pipedrive: ${err.response?.data?.error || err.message}`);
    }
  },

  intercom_message: async (node, input) => {
    const c = node.data?.config || {};
    if (!c.accessToken) throw new Error('Intercom: accessToken is required');
    try {
      const userId = resolveTemplates(c.userId || '', { data: input });
      const message = resolveTemplates(c.message || '', { data: input });
      // Send via Intercom conversations API
      const body = userId.includes('@')
        ? { from: { type: 'admin', id: 'me' }, to: { type: 'user', email: userId }, body: message, message_type: 'comment' }
        : { from: { type: 'admin', id: 'me' }, to: { type: 'user', id: userId }, body: message, message_type: 'comment' };
      const response = await axios.post('https://api.intercom.io/messages', body, {
        headers: { Authorization: `Bearer ${c.accessToken}`, 'Content-Type': 'application/json', Accept: 'application/json' },
        timeout: 10000,
      });
      return { sent: true, conversationId: response.data.conversation_id, messageId: response.data.id };
    } catch (err) {
      throw new Error(`Intercom: ${err.response?.data?.errors?.[0]?.message || err.message}`);
    }
  },

  /* ═══════════════ DATABASES ═══════════════ */

  mysql_query: async (node, input) => {
    const c = node.data?.config || {};
    if (!c.host || !c.database || !c.user) throw new Error('MySQL: host, database, and user are required');
    let mysql2;
    try { mysql2 = require('mysql2/promise'); } catch { throw new Error('MySQL: install mysql2 package (npm i mysql2)'); }
    const connection = await mysql2.createConnection({
      host: c.host, port: Number(c.port) || 3306,
      database: c.database, user: c.user, password: c.password || '',
    });
    try {
      const query = resolveTemplates(c.query || '', { data: input });
      const [rows] = await connection.execute(query);
      return { executed: true, rows, rowCount: Array.isArray(rows) ? rows.length : rows.affectedRows };
    } finally {
      await connection.end();
    }
  },

  postgres_query: async (node, input) => {
    const c = node.data?.config || {};
    if (!c.connectionString) throw new Error('PostgreSQL: connectionString is required');
    let pg;
    try { pg = require('pg'); } catch { throw new Error('PostgreSQL: install pg package (npm i pg)'); }
    const client = new pg.Client({ connectionString: c.connectionString });
    await client.connect();
    try {
      const query = resolveTemplates(c.query || '', { data: input });
      const result = await client.query(query);
      return { executed: true, rows: result.rows, rowCount: result.rowCount };
    } finally {
      await client.end();
    }
  },

  mongodb_query: async (node, input) => {
    const c = node.data?.config || {};
    if (!c.connectionString) throw new Error('MongoDB: connectionString is required');
    let MongoClient;
    try { const mod = require('mongodb'); MongoClient = mod.MongoClient; } catch { throw new Error('MongoDB: install mongodb package (npm i mongodb)'); }
    const client = new MongoClient(c.connectionString);
    await client.connect();
    try {
      const db = client.db(resolveTemplates(c.database || '', { data: input }));
      const col = db.collection(resolveTemplates(c.collection || '', { data: input }));
      const filter = safeJSON(resolveTemplates(c.filter || '{}', { data: input }), {});
      const limit = Number(c.limit) || 100;
      const docs = await col.find(filter).limit(limit).toArray();
      return { executed: true, documents: docs, count: docs.length };
    } finally {
      await client.close();
    }
  },

  redis_set: async (node, input) => {
    const c = node.data?.config || {};
    if (!c.url) throw new Error('Redis: url is required (e.g. redis://localhost:6379)');
    let createClient;
    try { createClient = require('redis').createClient; } catch { throw new Error('Redis: install redis package (npm i redis)'); }
    const client = createClient({ url: c.url });
    await client.connect();
    try {
      const key = resolveTemplates(c.key || '', { data: input });
      const value = resolveTemplates(c.value || '', { data: input });
      const opts = {};
      if (Number(c.ttl) > 0) opts.EX = Number(c.ttl);
      await client.set(key, value, opts);
      return { executed: true, key, value, ttl: c.ttl || 0 };
    } finally {
      await client.disconnect();
    }
  },

  supabase_insert: async (node, input) => {
    const c = node.data?.config || {};
    // Support both supabaseUrl/supabaseKey and url/anonKey field names
    const supabaseUrl = c.supabaseUrl || c.url;
    const supabaseKey = c.supabaseKey || c.anonKey;
    if (!supabaseUrl || !supabaseKey) throw new Error('Supabase: supabaseUrl and supabaseKey are required');
    try {
      const tableData = safeJSON(resolveTemplates(c.data || '{}', { data: input }));
      const response = await axios.post(
        `${supabaseUrl.replace(/\/$/, '')}/rest/v1/${c.table || 'data'}`,
        tableData,
        {
          headers: {
            'apikey': supabaseKey,
            'Authorization': `Bearer ${supabaseKey}`,
            'Content-Type': 'application/json',
            'Prefer': 'return=representation',
          },
          timeout: 10000,
        }
      );
      return { inserted: true, data: response.data, table: c.table };
    } catch (err) {
      throw new Error(`Supabase: ${err.response?.data?.message || err.message}`);
    }
  },

  firebase_write: async (node, input) => {
    const c = node.data?.config || {};
    if (!c.projectId || !c.serviceAccountKey) throw new Error('Firebase: projectId and serviceAccountKey are required');
    // Use Firebase REST API with service account for Firestore
    let serviceAccount;
    try { serviceAccount = safeJSON(c.serviceAccountKey); } catch { throw new Error('Firebase: serviceAccountKey must be valid JSON'); }
    // Get access token using JWT
    const now = Math.floor(Date.now() / 1000);
    const jwt = require('jsonwebtoken');
    const claim = {
      iss: serviceAccount.client_email,
      sub: serviceAccount.client_email,
      aud: 'https://oauth2.googleapis.com/token',
      iat: now,
      exp: now + 3600,
      scope: 'https://www.googleapis.com/auth/datastore',
    };
    const signedJwt = jwt.sign(claim, serviceAccount.private_key, { algorithm: 'RS256' });
    const tokenRes = await axios.post('https://oauth2.googleapis.com/token', new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: signedJwt,
    }));
    const accessToken = tokenRes.data.access_token;
    const collection = resolveTemplates(c.collection || '', { data: input });
    const docData = safeJSON(resolveTemplates(c.data || '{}', { data: input }));
    // Convert data to Firestore field format
    const fields = {};
    for (const [k, v] of Object.entries(docData)) {
      if (typeof v === 'string') fields[k] = { stringValue: v };
      else if (typeof v === 'number') fields[k] = { integerValue: String(v) };
      else if (typeof v === 'boolean') fields[k] = { booleanValue: v };
      else fields[k] = { stringValue: String(v) };
    }
    const response = await axios.post(
      `https://firestore.googleapis.com/v1/projects/${c.projectId}/databases/(default)/documents/${collection}`,
      { fields },
      { headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' }, timeout: 10000 }
    );
    return { written: true, documentName: response.data.name, collection };
  },

  /* ═══════════════ ECOMMERCE ═══════════════ */

  stripe_charge: async (node, input) => {
    const c = node.data?.config || {};
    const secretKey = c.secretKey || c.apiKey;
    if (!secretKey) throw new Error('Stripe: secretKey is required');
    try {
      const params = new URLSearchParams();
      params.append('amount', String(Number(c.amount) || 100));
      params.append('currency', c.currency || 'usd');
      if (c.source) params.append('source', resolveTemplates(c.source, { data: input }));
      if (c.description) params.append('description', resolveTemplates(c.description, { data: input }));
      const response = await axios.post('https://api.stripe.com/v1/charges', params, {
        auth: { username: secretKey, password: '' }, timeout: 10000,
      });
      return { charged: true, id: response.data.id, amount: response.data.amount, currency: response.data.currency, status: response.data.status };
    } catch (err) {
      throw new Error(`Stripe: ${err.response?.data?.error?.message || err.message}`);
    }
  },

  stripe_payment_trigger: async (_node, input) => ({ event: 'payment_intent.succeeded', data: input || {} }),

  shopify_order_trigger: async (_node, input) => ({ event: 'orders/create', data: input || {} }),

  shopify_product: async (node, input) => {
    const c = node.data?.config || {};
    if (!c.shopDomain || !c.accessToken) throw new Error('Shopify: shopDomain and accessToken are required');
    try {
      const response = await axios.post(
        `https://${c.shopDomain.replace(/\/$/, '')}/admin/api/2023-10/products.json`,
        {
          product: {
            title: resolveTemplates(c.title || '', { data: input }),
            body_html: resolveTemplates(c.description || '', { data: input }),
            vendor: resolveTemplates(c.vendor || '', { data: input }),
            variants: [{ price: String(c.price || 0) }],
          },
        },
        { headers: { 'X-Shopify-Access-Token': c.accessToken, 'Content-Type': 'application/json' }, timeout: 15000 }
      );
      return { created: true, id: response.data.product.id, title: response.data.product.title, handle: response.data.product.handle };
    } catch (err) {
      throw new Error(`Shopify: ${err.response?.data?.errors || err.message}`);
    }
  },

  paypal_payment: async (node, input) => {
    const c = node.data?.config || {};
    if (!c.clientId || !c.clientSecret) throw new Error('PayPal: clientId and clientSecret are required');
    try {
      const baseUrl = c.sandbox !== false ? 'https://api-m.sandbox.paypal.com' : 'https://api-m.paypal.com';
      // Get access token
      const authRes = await axios.post(`${baseUrl}/v1/oauth2/token`,
        new URLSearchParams({ grant_type: 'client_credentials' }),
        { auth: { username: c.clientId, password: c.clientSecret }, timeout: 10000 }
      );
      const accessToken = authRes.data.access_token;
      // Create order
      const orderRes = await axios.post(`${baseUrl}/v2/checkout/orders`, {
        intent: 'CAPTURE',
        purchase_units: [{ amount: { currency_code: c.currency || 'USD', value: String(c.amount || 0) } }],
      }, { headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' }, timeout: 10000 });
      return { created: true, orderId: orderRes.data.id, status: orderRes.data.status, approvalUrl: orderRes.data.links?.find(l => l.rel === 'approve')?.href };
    } catch (err) {
      throw new Error(`PayPal: ${err.response?.data?.message || err.message}`);
    }
  },

  woocommerce_order: async (node, input) => {
    const c = node.data?.config || {};
    if (!c.siteUrl || !c.consumerKey || !c.consumerSecret) throw new Error('WooCommerce: siteUrl, consumerKey, and consumerSecret are required');
    try {
      const response = await axios.get(
        `${c.siteUrl.replace(/\/$/, '')}/wp-json/wc/v3/orders`,
        {
          params: { per_page: 20 },
          auth: { username: c.consumerKey, password: c.consumerSecret },
          timeout: 15000,
        }
      );
      return { fetched: true, orders: response.data, count: response.data.length };
    } catch (err) {
      throw new Error(`WooCommerce: ${err.response?.data?.message || err.message}`);
    }
  },

  /* ═══════════════ SOCIAL MEDIA ═══════════════ */

  twitter_tweet: async (node, input) => {
    const c = node.data?.config || {};
    if (!c.apiKey || !c.apiSecret || !c.accessToken || !c.accessTokenSecret) {
      throw new Error('Twitter/X: apiKey, apiSecret, accessToken, and accessTokenSecret are all required');
    }
    try {
      const crypto = require('crypto');
      const text = resolveTemplates(c.text || '', { data: input });
      // OAuth 1.0a signature
      const method = 'POST';
      const url = 'https://api.twitter.com/2/tweets';
      const oauthParams = {
        oauth_consumer_key: c.apiKey,
        oauth_token: c.accessToken,
        oauth_signature_method: 'HMAC-SHA1',
        oauth_timestamp: String(Math.floor(Date.now() / 1000)),
        oauth_nonce: crypto.randomBytes(16).toString('hex'),
        oauth_version: '1.0',
      };
      const sigBase = [
        method,
        encodeURIComponent(url),
        encodeURIComponent(Object.keys(oauthParams).sort().map(k => `${encodeURIComponent(k)}=${encodeURIComponent(oauthParams[k])}`).join('&')),
      ].join('&');
      const sigKey = `${encodeURIComponent(c.apiSecret)}&${encodeURIComponent(c.accessTokenSecret)}`;
      oauthParams.oauth_signature = crypto.createHmac('sha1', sigKey).update(sigBase).digest('base64');
      const authHeader = 'OAuth ' + Object.keys(oauthParams).map(k => `${encodeURIComponent(k)}="${encodeURIComponent(oauthParams[k])}"`).join(', ');
      const response = await axios.post(url, { text }, {
        headers: { Authorization: authHeader, 'Content-Type': 'application/json' }, timeout: 10000,
      });
      return { tweeted: true, id: response.data.data?.id, text: response.data.data?.text };
    } catch (err) {
      throw new Error(`Twitter/X: ${err.response?.data?.detail || err.response?.data?.errors?.[0]?.message || err.message}`);
    }
  },

  linkedin_post: async (node, input) => {
    const c = node.data?.config || {};
    const text = resolveTemplates(c.text || '', { data: input });

    // Try to use real LinkedIn API if an integration token exists
    try {
      const Integration = require('../models/Integration');
      const integration = await Integration.findOne({ provider: 'linkedin' }).sort({ updatedAt: -1 });

      if (integration && integration.accessToken) {
        // Check token expiry
        if (integration.expiresAt && integration.expiresAt < new Date()) {
          throw new Error('LinkedIn access token has expired. Please reconnect in the Integrations page.');
        }

        // Resolve author URN
        const authorUrn = integration.providerUserId
          ? `urn:li:person:${integration.providerUserId}`
          : null;

        if (!authorUrn) throw new Error('LinkedIn profile ID not found. Please reconnect.');

        // Build UGC post payload
        const payload = {
          author: authorUrn,
          lifecycleState: 'PUBLISHED',
          specificContent: {
            'com.linkedin.ugc.ShareContent': {
              shareCommentary: { text },
              shareMediaCategory: 'NONE',
            },
          },
          visibility: { 'com.linkedin.ugc.MemberNetworkVisibility': 'PUBLIC' },
        };

        // Attach image media if provided
        if (c.imageUrl) {
          payload.specificContent['com.linkedin.ugc.ShareContent'].shareMediaCategory = 'IMAGE';
          payload.specificContent['com.linkedin.ugc.ShareContent'].media = [
            { status: 'READY', description: { text: '' }, media: c.imageUrl, title: { text: '' } },
          ];
        }

        const response = await axios.post(
          'https://api.linkedin.com/v2/ugcPosts',
          payload,
          {
            headers: {
              Authorization: `Bearer ${integration.accessToken}`,
              'Content-Type': 'application/json',
              'X-Restli-Protocol-Version': '2.0.0',
            },
          }
        );

        const postId = response.headers['x-restli-id'] || response.data?.id || 'unknown';
        return {
          posted: true,
          postId,
          text,
          author: integration.displayName,
          publishedAt: new Date().toISOString(),
          status: 'published',
          url: `https://www.linkedin.com/feed/update/${postId}`,
        };
      }
    } catch (err) {
      // If real post fails, surface the error rather than silently simulating
      if (err.response?.data) {
        throw new Error(`LinkedIn API error: ${JSON.stringify(err.response.data)}`);
      }
      throw err;
    }

    // No token available — return error (not silent simulation)
    throw new Error('LinkedIn: No access token found. Connect LinkedIn in the Integrations page to post for real.');
  },

  facebook_post: async (node, input) => {
    const c = node.data?.config || {};
    if (!c.accessToken || !c.pageId) throw new Error('Facebook: pageId and accessToken are required');
    try {
      const message = resolveTemplates(c.message || '', { data: input });
      const body = { message, access_token: c.accessToken };
      if (c.link) body.link = resolveTemplates(c.link, { data: input });
      const response = await axios.post(
        `https://graph.facebook.com/v18.0/${c.pageId}/feed`,
        body,
        { timeout: 10000 }
      );
      return { posted: true, postId: response.data.id, message };
    } catch (err) {
      throw new Error(`Facebook: ${err.response?.data?.error?.message || err.message}`);
    }
  },

  instagram_caption: async (node, input) => {
    const c = node.data?.config || {};
    if (!c.accessToken || !c.igAccountId) throw new Error('Instagram: igAccountId and accessToken are required');
    try {
      const imageUrl = resolveTemplates(c.imageUrl || '', { data: input });
      const caption = resolveTemplates(c.caption || '', { data: input });
      // Step 1: Create media container
      const containerRes = await axios.post(
        `https://graph.facebook.com/v18.0/${c.igAccountId}/media`,
        { image_url: imageUrl, caption, access_token: c.accessToken },
        { timeout: 15000 }
      );
      // Step 2: Publish the container
      const publishRes = await axios.post(
        `https://graph.facebook.com/v18.0/${c.igAccountId}/media_publish`,
        { creation_id: containerRes.data.id, access_token: c.accessToken },
        { timeout: 15000 }
      );
      return { posted: true, mediaId: publishRes.data.id, caption };
    } catch (err) {
      throw new Error(`Instagram: ${err.response?.data?.error?.message || err.message}`);
    }
  },

  youtube_upload: async (node, input) => {
    const c = node.data?.config || {};
    const accessToken = c.accessToken || c.credential;
    if (!accessToken) throw new Error('YouTube: accessToken (OAuth2) is required');
    try {
      // Insert video metadata (resumable upload requires the video file bytes; here we use the simple insert for metadata)
      const response = await axios.post(
        'https://www.googleapis.com/youtube/v3/videos',
        {
          snippet: {
            title: resolveTemplates(c.title || '', { data: input }),
            description: resolveTemplates(c.description || '', { data: input }),
          },
          status: { privacyStatus: c.privacyStatus || 'public' },
        },
        {
          headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
          params: { part: 'snippet,status', uploadType: 'resumable' },
          timeout: 30000,
        }
      );
      return { uploaded: true, videoId: response.data.id, title: response.data.snippet?.title };
    } catch (err) {
      throw new Error(`YouTube: ${err.response?.data?.error?.message || err.message}`);
    }
  },

  /* ═══════════════ PRODUCTIVITY ═══════════════ */

  notion_create_page: async (node, input) => {
    const c = node.data?.config || {};
    if (!c.apiKey) throw new Error('Notion: apiKey (Integration Token) is required');
    try {
      const properties = {
        title: { title: [{ text: { content: resolveTemplates(c.title || '', { data: input }) } }] },
      };
      // Merge any extra properties from config
      if (c.properties) {
        const extraProps = safeJSON(resolveTemplates(c.properties, { data: input }), {});
        for (const [key, val] of Object.entries(extraProps)) {
          if (typeof val === 'string') properties[key] = { rich_text: [{ text: { content: val } }] };
          else properties[key] = val;
        }
      }
      const response = await axios.post(
        'https://api.notion.com/v1/pages',
        { parent: { database_id: c.databaseId || '' }, properties },
        { headers: { Authorization: `Bearer ${c.apiKey}`, 'Content-Type': 'application/json', 'Notion-Version': '2022-06-28' }, timeout: 10000 }
      );
      return { created: true, pageId: response.data.id, url: response.data.url };
    } catch (err) {
      throw new Error(`Notion: ${err.response?.data?.message || err.message}`);
    }
  },

  notion_trigger: async (_node, input) => ({ event: 'page_added', data: input || {} }),
  airtable_trigger: async (_node, input) => ({ event: 'record_created', data: input || {} }),

  airtable_create: async (node, input) => {
    const c = node.data?.config || {};
    if (!c.apiKey || !c.baseId || !c.tableName) throw new Error('Airtable: apiKey, baseId, and tableName are required');
    try {
      const fields = safeJSON(resolveTemplates(c.fields || '{}', { data: input }));
      const response = await axios.post(
        `https://api.airtable.com/v0/${c.baseId}/${encodeURIComponent(c.tableName)}`,
        { fields },
        { headers: { Authorization: `Bearer ${c.apiKey}`, 'Content-Type': 'application/json' }, timeout: 10000 }
      );
      return { created: true, id: response.data.id, fields: response.data.fields };
    } catch (err) {
      throw new Error(`Airtable: ${err.response?.data?.error?.message || err.message}`);
    }
  },

  trello_card: async (node, input) => {
    const c = node.data?.config || {};
    // Support apiToken or token field
    const token = c.apiToken || c.token;
    if (!c.apiKey || !token || !c.listId) throw new Error('Trello: apiKey, apiToken, and listId are required');
    try {
      const params = {
        key: c.apiKey,
        token,
        idList: c.listId,
        name: resolveTemplates(c.name || '', { data: input }),
      };
      if (c.description) params.desc = resolveTemplates(c.description, { data: input });
      if (c.dueDate) params.due = c.dueDate;
      const response = await axios.post('https://api.trello.com/1/cards', null, { params, timeout: 10000 });
      return { created: true, id: response.data.id, url: response.data.url, shortUrl: response.data.shortUrl };
    } catch (err) {
      throw new Error(`Trello: ${err.response?.data || err.message}`);
    }
  },

  jira_issue: async (node, input) => {
    const c = node.data?.config || {};
    if (!c.domain || !c.email || !c.apiToken || !c.projectKey) {
      throw new Error('Jira: domain, email, apiToken, and projectKey are required');
    }
    try {
      const auth = Buffer.from(`${c.email}:${c.apiToken}`).toString('base64');
      const response = await axios.post(
        `https://${c.domain}/rest/api/3/issue`,
        {
          fields: {
            project: { key: c.projectKey },
            summary: resolveTemplates(c.summary || '', { data: input }),
            description: c.description ? {
              type: 'doc', version: 1,
              content: [{ type: 'paragraph', content: [{ type: 'text', text: resolveTemplates(c.description, { data: input }) }] }],
            } : undefined,
            issuetype: { name: c.issueType || 'Task' },
          },
        },
        { headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/json' }, timeout: 15000 }
      );
      return { created: true, id: response.data.id, key: response.data.key, url: `https://${c.domain}/browse/${response.data.key}` };
    } catch (err) {
      throw new Error(`Jira: ${err.response?.data?.errors ? JSON.stringify(err.response.data.errors) : err.message}`);
    }
  },

  asana_task: async (node, input) => {
    const c = node.data?.config || {};
    if (!c.accessToken || !c.projectGid) throw new Error('Asana: accessToken and projectGid are required');
    try {
      const taskData = {
        name: resolveTemplates(c.name || '', { data: input }),
        projects: [c.projectGid],
      };
      if (c.notes) taskData.notes = resolveTemplates(c.notes, { data: input });
      if (c.dueOn) taskData.due_on = c.dueOn;
      const response = await axios.post(
        'https://app.asana.com/api/1.0/tasks',
        { data: taskData },
        { headers: { Authorization: `Bearer ${c.accessToken}`, 'Content-Type': 'application/json' }, timeout: 10000 }
      );
      return { created: true, id: response.data.data?.gid, name: response.data.data?.name, url: `https://app.asana.com/0/${c.projectGid}/${response.data.data?.gid}` };
    } catch (err) {
      throw new Error(`Asana: ${err.response?.data?.errors?.[0]?.message || err.message}`);
    }
  },

  clickup_task: async (node, input) => {
    const c = node.data?.config || {};
    if (!c.apiKey || !c.listId) throw new Error('ClickUp: apiKey and listId are required');
    try {
      const response = await axios.post(
        `https://api.clickup.com/api/v2/list/${c.listId}/task`,
        {
          name: resolveTemplates(c.name || '', { data: input }),
          description: resolveTemplates(c.description || '', { data: input }),
          priority: Number(c.priority) || 3,
        },
        { headers: { Authorization: c.apiKey, 'Content-Type': 'application/json' }, timeout: 10000 }
      );
      return { created: true, id: response.data.id, url: response.data.url };
    } catch (err) {
      throw new Error(`ClickUp: ${err.response?.data?.err || err.message}`);
    }
  },

  todoist_task: async (node, input) => {
    const c = node.data?.config || {};
    if (!c.apiToken) throw new Error('Todoist: apiToken is required');
    try {
      const body = { content: resolveTemplates(c.content || '', { data: input }), priority: Number(c.priority) || 2 };
      if (c.projectId) body.project_id = c.projectId;
      if (c.dueString) body.due_string = resolveTemplates(c.dueString, { data: input });
      const response = await axios.post(
        'https://api.todoist.com/rest/v2/tasks',
        body,
        { headers: { Authorization: `Bearer ${c.apiToken}`, 'Content-Type': 'application/json' }, timeout: 10000 }
      );
      return { created: true, id: response.data.id, url: response.data.url, content: response.data.content };
    } catch (err) {
      throw new Error(`Todoist: ${err.response?.data || err.message}`);
    }
  },

  monday_item: async (node, input) => {
    const c = node.data?.config || {};
    if (!c.apiKey || !c.boardId) throw new Error('Monday.com: apiKey and boardId are required');
    try {
      const itemName = resolveTemplates(c.itemName || '', { data: input });
      const query = `mutation {
        create_item (board_id: ${c.boardId}, ${c.groupId ? `group_id: "${c.groupId}",` : ''} item_name: "${itemName.replace(/"/g, '\\"')}") { id name }
      }`;
      const response = await axios.post(
        'https://api.monday.com/v2',
        { query },
        { headers: { Authorization: c.apiKey, 'Content-Type': 'application/json' }, timeout: 10000 }
      );
      const item = response.data.data?.create_item;
      return { created: true, id: item?.id, name: item?.name };
    } catch (err) {
      throw new Error(`Monday.com: ${err.response?.data?.errors?.[0]?.message || err.message}`);
    }
  },

  /* ═══════════════ DEV TOOLS ═══════════════ */

  github_trigger: async (_node, input) => ({ event: 'push', data: input || {} }),

  github_issue: async (node, input) => {
    const c = node.data?.config || {};
    if (!c.token || !c.owner || !c.repo) throw new Error('GitHub: token, owner, and repo are required');
    try {
      const body = {
        title: resolveTemplates(c.title || '', { data: input }),
        body: resolveTemplates(c.body || '', { data: input }),
      };
      if (c.labels) body.labels = c.labels.split(',').map(l => l.trim()).filter(Boolean);
      const response = await axios.post(
        `https://api.github.com/repos/${c.owner}/${c.repo}/issues`,
        body,
        { headers: { Authorization: `Bearer ${c.token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' }, timeout: 10000 }
      );
      return { created: true, number: response.data.number, url: response.data.html_url, title: response.data.title };
    } catch (err) {
      throw new Error(`GitHub: ${err.response?.data?.message || err.message}`);
    }
  },

  gitlab_trigger: async (_node, input) => ({ event: 'push', data: input || {} }),
  sentry_trigger: async (_node, input) => ({ event: 'error', data: input || {} }),

  pagerduty_alert: async (node, input) => {
    const c = node.data?.config || {};
    if (!c.apiKey || !c.serviceKey) throw new Error('PagerDuty: apiKey and serviceKey are required');
    try {
      const summary = resolveTemplates(c.summary || '', { data: input });
      const response = await axios.post(
        'https://events.pagerduty.com/v2/enqueue',
        {
          routing_key: c.serviceKey,
          event_action: 'trigger',
          payload: { summary, severity: c.severity || 'error', source: 'FlowCraft Workflow', timestamp: new Date().toISOString() },
        },
        { timeout: 10000 }
      );
      return { created: true, dedupKey: response.data.dedup_key, status: response.data.status };
    } catch (err) {
      throw new Error(`PagerDuty: ${err.response?.data?.message || err.message}`);
    }
  },

  pagerduty_trigger: async (_node, input) => ({ event: 'incident', data: input || {} }),

  datadog_metric: async (node, input) => {
    const c = node.data?.config || {};
    if (!c.apiKey) throw new Error('Datadog: apiKey is required');
    try {
      const metricName = resolveTemplates(c.metricName || '', { data: input });
      const value = Number(resolveTemplates(String(c.value || 0), { data: input }));
      const tags = c.tags ? c.tags.split(',').map(t => t.trim()) : [];
      const response = await axios.post(
        'https://api.datadoghq.com/api/v2/series',
        {
          series: [{
            metric: metricName,
            type: 3, // gauge
            points: [{ timestamp: Math.floor(Date.now() / 1000), value }],
            tags,
          }],
        },
        { headers: { 'DD-API-KEY': c.apiKey, 'Content-Type': 'application/json' }, timeout: 10000 }
      );
      return { sent: true, metric: metricName, value, status: response.data.errors?.length === 0 ? 'accepted' : 'error' };
    } catch (err) {
      throw new Error(`Datadog: ${err.response?.data?.errors?.[0] || err.message}`);
    }
  },

  datadog_trigger: async (_node, input) => ({ event: 'alert', data: input || {} }),

  /* ═══════════════ CLOUD STORAGE ═══════════════ */

  google_drive_upload: async (node, input) => {
    const c = node.data?.config || {};
    const accessToken = c.accessToken || c.credential;
    if (!accessToken) throw new Error('Google Drive: accessToken (OAuth2) is required');
    try {
      const content = resolveTemplates(c.content || '', { data: input });
      const fileName = resolveTemplates(c.fileName || 'upload.txt', { data: input });
      const mimeType = c.mimeType || 'text/plain';
      const metadata = { name: fileName };
      if (c.folderId) metadata.parents = [c.folderId];
      // Multipart upload
      const boundary = '-------flowcraft_boundary';
      const body = [
        `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}`,
        `\r\n--${boundary}\r\nContent-Type: ${mimeType}\r\n\r\n${content}`,
        `\r\n--${boundary}--`,
      ].join('');
      const response = await axios.post(
        'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart',
        body,
        { headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': `multipart/related; boundary=${boundary}` }, timeout: 30000 }
      );
      return { uploaded: true, fileId: response.data.id, name: response.data.name, mimeType: response.data.mimeType };
    } catch (err) {
      throw new Error(`Google Drive: ${err.response?.data?.error?.message || err.message}`);
    }
  },

  dropbox_upload: async (node, input) => {
    const c = node.data?.config || {};
    if (!c.accessToken) throw new Error('Dropbox: accessToken is required');
    try {
      const content = resolveTemplates(c.content || '', { data: input });
      const path = resolveTemplates(c.path || '/upload.txt', { data: input });
      const response = await axios.post(
        'https://content.dropboxapi.com/2/files/upload',
        content,
        {
          headers: {
            Authorization: `Bearer ${c.accessToken}`,
            'Content-Type': 'application/octet-stream',
            'Dropbox-API-Arg': JSON.stringify({ path, mode: c.autoRename !== false ? 'add' : 'overwrite', autorename: c.autoRename !== false }),
          },
          timeout: 30000,
        }
      );
      return { uploaded: true, path: response.data.path_display, id: response.data.id, size: response.data.size };
    } catch (err) {
      throw new Error(`Dropbox: ${err.response?.data?.error_summary || err.message}`);
    }
  },

  aws_s3_upload: async (node, input) => {
    const c = node.data?.config || {};
    if (!c.accessKeyId || !c.secretAccessKey || !c.bucket || !c.key) {
      throw new Error('AWS S3: accessKeyId, secretAccessKey, bucket, and key are required');
    }
    try {
      // Use AWS Signature V4 to upload via HTTPS PUT
      const crypto = require('crypto');
      const region = c.region || 'us-east-1';
      const bucket = c.bucket;
      const key = resolveTemplates(c.key || '', { data: input });
      const body = resolveTemplates(c.body || '', { data: input });
      const host = `${bucket}.s3.${region}.amazonaws.com`;
      const url = `https://${host}/${key}`;
      const date = new Date();
      const dateStr = date.toISOString().replace(/[:\-]|\.\d{3}/g, '').substring(0, 8);
      const dateTimeStr = date.toISOString().replace(/[:\-]|\.\d{3}/g, '').substring(0, 15) + 'Z';
      const payloadHash = crypto.createHash('sha256').update(body).digest('hex');
      const canonicalHeaders = `host:${host}\nx-amz-content-sha256:${payloadHash}\nx-amz-date:${dateTimeStr}\n`;
      const signedHeaders = 'host;x-amz-content-sha256;x-amz-date';
      const canonicalRequest = `PUT\n/${key}\n\n${canonicalHeaders}\n${signedHeaders}\n${payloadHash}`;
      const credentialScope = `${dateStr}/${region}/s3/aws4_request`;
      const stringToSign = `AWS4-HMAC-SHA256\n${dateTimeStr}\n${credentialScope}\n${crypto.createHash('sha256').update(canonicalRequest).digest('hex')}`;
      const hmac = (key2, data) => crypto.createHmac('sha256', key2).update(data).digest();
      const signingKey = hmac(hmac(hmac(hmac(`AWS4${c.secretAccessKey}`, dateStr), region), 's3'), 'aws4_request');
      const signature = crypto.createHmac('sha256', signingKey).update(stringToSign).digest('hex');
      const authHeader = `AWS4-HMAC-SHA256 Credential=${c.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
      await axios.put(url, body, {
        headers: {
          Authorization: authHeader,
          'x-amz-date': dateTimeStr,
          'x-amz-content-sha256': payloadHash,
          'Content-Type': 'application/octet-stream',
        },
        timeout: 30000,
      });
      return { uploaded: true, bucket, key, url: `https://${host}/${key}` };
    } catch (err) {
      throw new Error(`AWS S3: ${err.response?.data || err.message}`);
    }
  },

  onedrive_upload: async (node, input) => {
    const c = node.data?.config || {};
    if (!c.accessToken) throw new Error('OneDrive: accessToken is required');
    try {
      const content = resolveTemplates(c.content || '', { data: input });
      const path = resolveTemplates(c.path || '/Documents/upload.txt', { data: input });
      const response = await axios.put(
        `https://graph.microsoft.com/v1.0/me/drive/root:${path}:/content`,
        content,
        { headers: { Authorization: `Bearer ${c.accessToken}`, 'Content-Type': 'application/octet-stream' }, timeout: 30000 }
      );
      return { uploaded: true, id: response.data.id, name: response.data.name, webUrl: response.data.webUrl };
    } catch (err) {
      throw new Error(`OneDrive: ${err.response?.data?.error?.message || err.message}`);
    }
  },

  box_upload: async (node, input) => {
    const c = node.data?.config || {};
    if (!c.accessToken) throw new Error('Box: accessToken is required');
    try {
      const content = resolveTemplates(c.content || '', { data: input });
      const fileName = resolveTemplates(c.fileName || 'upload.txt', { data: input });
      const folderId = c.folderId || '0';
      const FormData = require('form-data');
      const form = new FormData();
      form.append('attributes', JSON.stringify({ name: fileName, parent: { id: folderId } }));
      form.append('file', Buffer.from(content), { filename: fileName });
      const response = await axios.post(
        'https://upload.box.com/api/2.0/files/content',
        form,
        { headers: { Authorization: `Bearer ${c.accessToken}`, ...form.getHeaders() }, timeout: 30000 }
      );
      return { uploaded: true, id: response.data.entries?.[0]?.id, name: response.data.entries?.[0]?.name };
    } catch (err) {
      throw new Error(`Box: ${err.response?.data?.message || err.message}`);
    }
  },

  // ── AI Agent Nodes (multi-step) ──
  ...agentExecutors,
};

/* ═══════════════ Helpers ═══════════════ */

function flattenObject(obj, prefix = '', result = {}) {
  if (!obj || typeof obj !== 'object') return result;
  for (const [key, value] of Object.entries(obj)) {
    const newKey = prefix ? `${prefix}.${key}` : key;
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      flattenObject(value, newKey, result);
    } else {
      result[newKey] = value;
    }
  }
  return result;
}

/* ═══════════════ Execute Single Node ═══════════════ */

async function executeSingleNode(node, inputData = {}) {
  const nodeType = node.data?.nodeType || node.type;
  const executor = nodeExecutors[nodeType];
  if (!executor) return { passthrough: true, data: inputData, _note: `No executor for type: ${nodeType}` };

  const start = Date.now();
  const output = await executor(node, inputData);
  return { ...output, _executionTime: `${Date.now() - start}ms` };
}

/* ═══════════════ Execute Workflow ═══════════════ */
async function executeWorkflow(workflow, triggerData = {}, options = {}) {
  const { fromStepIndex = 0, overrideInputs = {} } = options;

  const execution = new Execution({
    workflowId: workflow._id,
    workflowName: workflow.name,
    status: 'running',
    triggerType: detectTriggerType(workflow.nodes),
    triggerData,
    steps: [],
    selfHealingSuggestions: [],
    startedAt: new Date(),
  });
  await execution.save();

  let webhookResponse = null;

  try {
    const nodes = workflow.nodes || [];
    const edges = workflow.edges || [];

    const adj = {};
    edges.forEach((e) => {
      if (!adj[e.source]) adj[e.source] = [];
      adj[e.source].push(e.target);
    });

    const targets = new Set(edges.map((e) => e.target));
    let startNodes = nodes.filter((n) => !targets.has(n.id));
    if (startNodes.length === 0 && nodes.length > 0) startNodes = [nodes[0]];

    const visited = new Set();
    const queue = [...startNodes];
    let previousOutput = triggerData;
    let stepIndex = 0;
    const nodeOutputs = {};

    while (queue.length > 0) {
      const node = queue.shift();
      if (!node || visited.has(node.id)) continue;
      visited.add(node.id);

      if (stepIndex < fromStepIndex) {
        stepIndex++;
        previousOutput = overrideInputs[node.id] || previousOutput;
        (adj[node.id] || []).forEach((childId) => {
          const child = nodes.find((n) => n.id === childId);
          if (child && !visited.has(childId)) queue.push(child);
        });
        continue;
      }

      const stepInput = overrideInputs[node.id] || previousOutput;

      const step = {
        nodeId: node.id,
        nodeName: node.data?.label || node.type,
        nodeType: node.data?.nodeType || node.type,
        status: 'running',
        startedAt: new Date(),
        input: stepInput,
      };

      try {
        const executor = nodeExecutors[node.data?.nodeType || node.type];
        if (executor) {
          const output = await executor(node, stepInput);
          step.output = output;
          step.status = 'completed';
          previousOutput = output;
          nodeOutputs[node.id] = output;

          if (output?._isWebhookResponse) webhookResponse = output;

          // Conditional branching for if_condition / switch
          const nodeType = node.data?.nodeType || node.type;
          if (nodeType === 'if_condition' || nodeType === 'ifElse') {
            const children = adj[node.id] || [];
            if (output.result === true && children.length >= 1) {
              const c = nodes.find(n => n.id === children[0]);
              if (c) queue.push(c);
            } else if (output.result === false && children.length >= 2) {
              const c = nodes.find(n => n.id === children[1]);
              if (c) queue.push(c);
            }
            step.completedAt = new Date();
            step.duration = step.completedAt - step.startedAt;
            execution.steps.push(step);
            await execution.save();
            stepIndex++;
            continue;
          }

        } else {
          step.output = { passthrough: true, data: stepInput };
          step.status = 'completed';
          previousOutput = stepInput;
        }
      } catch (err) {
        step.status = 'failed';
        step.error = err.message;

        try {
          const healingAnalysis = analyzeFailure(step, previousOutput);
          if (healingAnalysis.suggestions.length > 0) {
            execution.selfHealingSuggestions.push(healingAnalysis);
          }
        } catch (_) {
          // Don't let healing analysis break execution
        }
      }

      step.completedAt = new Date();
      step.duration = step.completedAt - step.startedAt;
      execution.steps.push(step);
      await execution.save();
      stepIndex++;

      (adj[node.id] || []).forEach((childId) => {
        const child = nodes.find((n) => n.id === childId);
        if (child && !visited.has(childId)) queue.push(child);
      });
    }

    execution.status = execution.steps.some((s) => s.status === 'failed') ? 'failed' : 'completed';
    execution.completedAt = new Date();
    execution.duration = execution.completedAt - execution.startedAt;
    await execution.save();
  } catch (err) {
    execution.status = 'failed';
    execution.error = err.message;
    execution.completedAt = new Date();
    execution.duration = execution.completedAt - execution.startedAt;
    await execution.save();
  }

  if (webhookResponse) execution._webhookResponse = webhookResponse;
  return execution;
}

function detectTriggerType(nodes) {
  const triggers = ['manual_trigger', 'manual', 'webhook_trigger', 'webhook', 'schedule_trigger', 'schedule', 'gmail_trigger', 'emailTrigger'];
  const t = (nodes || []).find((n) => triggers.includes(n.data?.nodeType));
  return t ? t.data.nodeType : 'manual';
}

module.exports = { executeWorkflow, executeSingleNode, nodeExecutors };
