const express = require('express');
const router = express.Router();
const Workflow = require('../models/Workflow');

// ═══════════════════════════════════════════════════
// ██  COMPREHENSIVE KEYWORD → INTEGRATION MAPPING
// ═══════════════════════════════════════════════════

const serviceKeywords = {
  // Email services
  gmail: { triggers: ['gmailTrigger'], actions: ['gmailSend', 'gmailSearch'], keywords: ['gmail', 'google mail', 'google email'] },
  outlook: { triggers: ['outlookTrigger'], actions: ['outlookSend'], keywords: ['outlook', 'office 365 mail', 'hotmail', 'live mail', 'microsoft email', 'microsoft mail'] },
  sendgrid: { triggers: [], actions: ['sendgridSend'], keywords: ['sendgrid', 'transactional email'] },
  smtp: { triggers: [], actions: ['sendEmail'], keywords: ['smtp', 'email server', 'mail server'] },

  // Chat & Messaging
  slack: { triggers: ['slackTrigger'], actions: ['slackSendMessage', 'slackReaction'], keywords: ['slack', 'slack message', 'slack channel'] },
  discord: { triggers: ['discordTrigger'], actions: ['discordSendMessage'], keywords: ['discord', 'discord server', 'discord channel'] },
  teams: { triggers: ['teamsTrigger'], actions: ['teamsSendMessage'], keywords: ['teams', 'microsoft teams', 'ms teams'] },
  telegram: { triggers: ['telegramTrigger'], actions: ['telegramSendMessage'], keywords: ['telegram', 'tg', 'telegram bot'] },
  whatsapp: { triggers: ['whatsappTrigger'], actions: ['whatsappSend'], keywords: ['whatsapp', 'wa'] },
  twilio: { triggers: [], actions: ['twilioSms', 'twilioCall'], keywords: ['twilio', 'sms', 'text message', 'voice call'] },

  // CRM & Marketing
  hubspot: { triggers: ['hubspotTrigger'], actions: ['hubspotCreateContact', 'hubspotCreateDeal'], keywords: ['hubspot', 'hubspot crm'] },
  salesforce: { triggers: ['salesforceTrigger'], actions: ['salesforceCreate', 'salesforceQuery'], keywords: ['salesforce', 'sfdc', 'sf crm'] },
  mailchimp: { triggers: [], actions: ['mailchimpAddSubscriber', 'mailchimpSendCampaign'], keywords: ['mailchimp', 'newsletter', 'mailing list', 'email campaign'] },

  // Productivity
  googleSheets: { triggers: ['googleSheetsTrigger'], actions: ['googleSheetsRead', 'googleSheetsWrite'], keywords: ['google sheets', 'spreadsheet', 'sheets', 'gsheets', 'google spreadsheet', 'excel online'] },
  notion: { triggers: ['notionTrigger'], actions: ['notionCreatePage', 'notionQuery'], keywords: ['notion', 'notion database', 'notion page'] },
  airtable: { triggers: ['airtableTrigger'], actions: ['airtableCreate', 'airtableSearch'], keywords: ['airtable', 'airtable base'] },
  trello: { triggers: [], actions: ['trelloCreateCard', 'trelloMoveCard'], keywords: ['trello', 'trello board', 'kanban'] },
  asana: { triggers: [], actions: ['asanaCreateTask', 'asanaUpdateTask'], keywords: ['asana', 'asana task', 'asana project'] },
  jira: { triggers: [], actions: ['jiraCreateIssue', 'jiraUpdateIssue'], keywords: ['jira', 'jira ticket', 'jira issue'] },
  clickup: { triggers: [], actions: ['clickupCreateTask'], keywords: ['clickup', 'click up'] },
  monday: { triggers: [], actions: ['mondayCreateItem'], keywords: ['monday', 'monday.com'] },
  todoist: { triggers: [], actions: ['todoistCreateTask'], keywords: ['todoist'] },

  // Cloud Storage
  googleDrive: { triggers: [], actions: ['googleDriveUpload', 'googleDriveDownload'], keywords: ['google drive', 'gdrive', 'drive'] },
  dropbox: { triggers: [], actions: ['dropboxUpload', 'dropboxDownload'], keywords: ['dropbox'] },
  s3: { triggers: [], actions: ['s3Upload', 's3Download'], keywords: ['aws s3', 's3', 'amazon s3', 'aws'] },
  onedrive: { triggers: [], actions: ['onedriveUpload'], keywords: ['onedrive', 'microsoft drive', 'one drive'] },
  box: { triggers: [], actions: ['boxUpload'], keywords: ['box', 'box.com'] },

  // Database
  mysql: { triggers: [], actions: ['mysqlQuery', 'mysqlInsert'], keywords: ['mysql', 'mariadb'] },
  postgres: { triggers: [], actions: ['postgresQuery', 'postgresInsert'], keywords: ['postgresql', 'postgres', 'pg'] },
  mongodb: { triggers: [], actions: ['mongoFind', 'mongoInsert'], keywords: ['mongodb', 'mongo', 'nosql'] },
  redis: { triggers: [], actions: ['redisCommand'], keywords: ['redis', 'cache', 'key-value'] },
  supabase: { triggers: [], actions: ['supabaseQuery'], keywords: ['supabase'] },
  firebase: { triggers: [], actions: ['firestoreRead', 'firestoreWrite'], keywords: ['firebase', 'firestore', 'google firebase'] },

  // E-Commerce
  shopify: { triggers: ['shopifyTrigger'], actions: ['shopifyGetProducts', 'shopifyCreateOrder'], keywords: ['shopify', 'shopify store'] },
  stripe: { triggers: ['stripeTrigger'], actions: ['stripeCharge', 'stripeCustomer'], keywords: ['stripe', 'stripe payment'] },
  paypal: { triggers: [], actions: ['paypalPayment'], keywords: ['paypal'] },
  woocommerce: { triggers: ['woocommerceTrigger'], actions: [], keywords: ['woocommerce', 'woo', 'wordpress shop'] },

  // Social Media
  twitter: { triggers: [], actions: ['twitterPost', 'twitterSearch'], keywords: ['twitter', 'x', 'tweet'] },
  linkedin: { triggers: [], actions: ['linkedinPost'], keywords: ['linkedin', 'linked in'] },
  facebook: { triggers: [], actions: ['facebookPost'], keywords: ['facebook', 'fb', 'meta'] },
  instagram: { triggers: [], actions: ['instagramPost'], keywords: ['instagram', 'ig', 'insta'] },
  youtube: { triggers: [], actions: ['youtubeUpload'], keywords: ['youtube', 'yt'] },

  // Developer Tools
  github: { triggers: ['githubTrigger'], actions: ['githubCreateIssue', 'githubCreatePR'], keywords: ['github', 'gh'] },
  gitlab: { triggers: ['gitlabTrigger'], actions: ['gitlabCreateIssue'], keywords: ['gitlab'] },

  // AI
  openai: { triggers: [], actions: ['openaiChat', 'openaiImage', 'openaiEmbeddings'], keywords: ['openai', 'chatgpt', 'gpt', 'dall-e', 'dalle'] },
  claude: { triggers: [], actions: ['claudeChat'], keywords: ['claude', 'anthropic'] },
  gemini: { triggers: [], actions: ['geminiChat'], keywords: ['gemini', 'google ai', 'bard'] },
  huggingface: { triggers: [], actions: ['huggingfaceInference'], keywords: ['hugging face', 'hf', 'huggingface'] },
};

// Domain concept → service mapping (for when user says abstract concepts)
const conceptToService = {
  // Email concepts → Gmail (primary)
  'email': ['gmail'],
  'email automation': ['gmail'],
  'send email': ['gmail'],
  'receive email': ['gmail'],
  'mail': ['gmail'],
  'email notification': ['gmail'],
  'email alert': ['gmail'],

  // Messaging concepts → Slack (primary)
  'message': ['slack'],
  'chat': ['slack'],
  'notification': ['slack', 'sendNotification'],
  'alert': ['slack'],

  // Spreadsheet concepts → Google Sheets
  'spreadsheet': ['googleSheets'],
  'data table': ['googleSheets'],
  'csv': ['googleSheets'],
  'excel': ['googleSheets'],
  'tracking sheet': ['googleSheets'],

  // CRM concepts → HubSpot (primary)
  'crm': ['hubspot', 'salesforce'],
  'contacts': ['hubspot'],
  'leads': ['hubspot'],
  'deals': ['hubspot'],
  'customers': ['hubspot'],
  'customer management': ['hubspot'],
  'sales pipeline': ['hubspot', 'salesforce'],

  // Marketing concepts → Mailchimp
  'newsletter': ['mailchimp'],
  'email campaign': ['mailchimp'],
  'marketing': ['mailchimp'],
  'subscriber': ['mailchimp'],

  // Project management → Jira / Asana / Trello
  'project management': ['asana', 'jira', 'trello'],
  'task management': ['asana', 'todoist'],
  'issue tracking': ['jira', 'github'],
  'kanban': ['trello'],
  'bug tracking': ['jira'],

  // Social media
  'social media': ['twitter', 'linkedin', 'facebook', 'instagram'],
  'social post': ['twitter', 'linkedin'],
  'tweet': ['twitter'],

  // Payment / E-commerce
  'payment': ['stripe'],
  'billing': ['stripe'],
  'invoice': ['stripe'],
  'checkout': ['stripe', 'paypal'],
  'order': ['shopify'],
  'ecommerce': ['shopify', 'stripe'],
  'e-commerce': ['shopify', 'stripe'],
  'product': ['shopify'],
  'store': ['shopify'],

  // Storage
  'file storage': ['googleDrive', 'dropbox', 's3'],
  'upload file': ['googleDrive', 'dropbox', 's3'],
  'cloud storage': ['googleDrive', 's3'],
  'backup': ['googleDrive', 's3'],

  // Database
  'database': ['postgres', 'mysql', 'mongodb'],
  'sql': ['postgres', 'mysql'],
  'nosql': ['mongodb'],
  'data storage': ['postgres', 'supabase'],

  // AI
  'ai': ['openai', 'claude'],
  'generate': ['openai'],
  'summarize': ['openai', 'claude'],
  'analyze': ['openai', 'claude'],
  'chatbot': ['openai', 'claude'],
  'image generation': ['openai'],

  // Dev
  'github': ['github'],
  'ci/cd': ['github', 'gitlab'],
  'code review': ['github'],
  'pull request': ['github'],
  'deploy': ['github', 'gitlab'],
};

// Action verbs with intent
const actionVerbs = {
  send: 'action',
  create: 'action',
  update: 'action',
  delete: 'action',
  read: 'action',
  get: 'action',
  fetch: 'action',
  write: 'action',
  post: 'action',
  upload: 'action',
  download: 'action',
  search: 'action',
  find: 'action',
  add: 'action',
  remove: 'action',
  trigger: 'trigger',
  when: 'trigger',
  watch: 'trigger',
  monitor: 'trigger',
  listen: 'trigger',
  receive: 'trigger',
  on: 'trigger',
  check: 'condition',
  if: 'condition',
  filter: 'condition',
  validate: 'condition',
  verify: 'condition',
  log: 'output',
  return: 'output',
  output: 'output',
};

// ═══════════════════════════════════════════════════
// ██  SMART NLP ANALYSIS
// ═══════════════════════════════════════════════════

function analyzeDescription(description) {
  const lowerDesc = description.toLowerCase().trim();
  const words = lowerDesc.split(/\s+/);
  const detected = {
    services: new Set(),
    triggers: [],
    actions: [],
    conditions: [],
    outputs: [],
    suggestedNodes: [],
    confidence: 0,
    reasoning: [],
  };

  // 1) Direct service name matching (highest priority)
  for (const [serviceName, service] of Object.entries(serviceKeywords)) {
    for (const kw of service.keywords) {
      if (lowerDesc.includes(kw)) {
        detected.services.add(serviceName);
        detected.reasoning.push(`Detected service: ${serviceName} (matched "${kw}")`);
      }
    }
  }

  // 2) Concept-based matching (when no direct service mentioned)
  for (const [concept, services] of Object.entries(conceptToService)) {
    if (lowerDesc.includes(concept)) {
      for (const svc of services) {
        if (serviceKeywords[svc]) {
          detected.services.add(svc);
          detected.reasoning.push(`Concept "${concept}" → ${svc}`);
        }
      }
    }
  }

  // 3) Determine intent from action verbs
  let primaryIntent = null;
  for (const [verb, intent] of Object.entries(actionVerbs)) {
    if (words.includes(verb) || lowerDesc.includes(verb)) {
      if (!primaryIntent) primaryIntent = intent;
      detected.reasoning.push(`Verb "${verb}" → intent: ${intent}`);
    }
  }

  // 4) Build node suggestions from detected services
  for (const serviceName of detected.services) {
    const service = serviceKeywords[serviceName];
    if (!service) continue;

    // If intent is trigger-like, prefer trigger nodes
    if (primaryIntent === 'trigger' && service.triggers.length > 0) {
      detected.triggers.push(...service.triggers);
    }
    // If intent is action-like, prefer action nodes
    else if (primaryIntent === 'action' && service.actions.length > 0) {
      detected.actions.push(...service.actions);
    }
    // Default: include both trigger and primary action
    else {
      if (service.triggers.length > 0) detected.triggers.push(service.triggers[0]);
      if (service.actions.length > 0) detected.actions.push(service.actions[0]);
    }
  }

  // 5) If no services detected, look at context
  if (detected.services.size === 0) {
    // Generic email → Gmail
    if (/\b(email|e-mail|mail)\b/.test(lowerDesc)) {
      detected.triggers.push('gmailTrigger');
      detected.actions.push('gmailSend');
      detected.services.add('gmail');
      detected.reasoning.push('Generic email reference → Gmail');
    }

    // Generic message → Slack
    if (/\b(message|notify|notification)\b/.test(lowerDesc)) {
      detected.actions.push('slackSendMessage');
      detected.services.add('slack');
      detected.reasoning.push('Generic messaging → Slack');
    }

    // Generic schedule
    if (/\b(schedule|every|daily|hourly|weekly|monthly|periodic|recurring|cron)\b/.test(lowerDesc)) {
      detected.triggers.push('schedule');
      detected.reasoning.push('Schedule/time-based trigger detected');
    }

    // Generic data/api
    if (/\b(api|http|rest|fetch|request)\b/.test(lowerDesc)) {
      detected.actions.push('httpRequest');
      detected.reasoning.push('HTTP/API interaction detected');
    }

    // Generic condition
    if (/\b(if|when|condition|check|filter|only|unless|depending)\b/.test(lowerDesc)) {
      detected.conditions.push('ifElse');
      detected.reasoning.push('Conditional logic detected');
    }

    // Generic data processing
    if (/\b(transform|convert|format|parse|process|clean)\b/.test(lowerDesc)) {
      detected.actions.push('transformData');
      detected.reasoning.push('Data transformation detected');
    }
  }

  // 6) Always add conditional logic if "if", "based on", "depending" mentioned
  if (/\b(if|based on|depending|conditional|only when|unless|when.*then)\b/.test(lowerDesc)) {
    if (!detected.conditions.includes('ifElse')) {
      detected.conditions.push('ifElse');
    }
  }

  // 7) Build suggested nodes array
  detected.suggestedNodes = [
    ...detected.triggers,
    ...detected.conditions,
    ...detected.actions,
    ...detected.outputs,
  ];

  // Remove duplicates
  detected.suggestedNodes = [...new Set(detected.suggestedNodes)];

  // Confidence score
  detected.confidence = Math.min(
    0.95,
    0.3 + detected.services.size * 0.15 + detected.suggestedNodes.length * 0.08
  );

  detected.services = Array.from(detected.services);
  return detected;
}

// ═══════════════════════════════════════════════════
// ██  SMART TEMPLATE GENERATION
// ═══════════════════════════════════════════════════

const templates = [
  {
    id: 'emailAutomation',
    name: 'Email Automation',
    description: 'Trigger on new email, process, and respond via Gmail',
    category: 'communication',
    nodes: [
      { type: 'gmailTrigger', position: { x: 100, y: 200 }, data: { label: 'Gmail Trigger', nodeType: 'gmailTrigger', config: { filter: 'is:unread', label: 'INBOX' } } },
      { type: 'ifElse', position: { x: 400, y: 200 }, data: { label: 'Check Subject', nodeType: 'ifElse', config: { field: 'subject', operator: 'contains', value: 'urgent' } } },
      { type: 'gmailSend', position: { x: 700, y: 100 }, data: { label: 'Auto Reply', nodeType: 'gmailSend', config: { subject: 'Re: {{original_subject}}', body: '<p>Thank you for your email. We will respond shortly.</p>' } } },
      { type: 'slackSendMessage', position: { x: 700, y: 300 }, data: { label: 'Notify Team', nodeType: 'slackSendMessage', config: { channel: '#inbox', message: 'New urgent email from {{sender}}' } } },
    ],
    edges: [
      { source: 'node-0', target: 'node-1' },
      { source: 'node-1', target: 'node-2' },
      { source: 'node-1', target: 'node-3' },
    ],
  },
  {
    id: 'slackToSheets',
    name: 'Slack to Google Sheets Logger',
    description: 'Log Slack messages to a Google Sheets spreadsheet',
    category: 'productivity',
    nodes: [
      { type: 'slackTrigger', position: { x: 100, y: 200 }, data: { label: 'Slack Trigger', nodeType: 'slackTrigger', config: { channel: '#logs' } } },
      { type: 'transformData', position: { x: 400, y: 200 }, data: { label: 'Format Data', nodeType: 'transformData', config: { operation: 'map', expression: '{ timestamp: data.ts, user: data.user, message: data.text }' } } },
      { type: 'googleSheetsWrite', position: { x: 700, y: 200 }, data: { label: 'Log to Sheets', nodeType: 'googleSheetsWrite', config: { sheetName: 'Slack Logs' } } },
    ],
    edges: [
      { source: 'node-0', target: 'node-1' },
      { source: 'node-1', target: 'node-2' },
    ],
  },
  {
    id: 'leadCapture',
    name: 'Lead Capture & CRM',
    description: 'Capture leads from webhook, add to HubSpot, notify sales via Slack',
    category: 'crm',
    nodes: [
      { type: 'webhook', position: { x: 100, y: 200 }, data: { label: 'Lead Webhook', nodeType: 'webhook', config: { path: '/new-lead', method: 'POST' } } },
      { type: 'hubspotCreateContact', position: { x: 400, y: 100 }, data: { label: 'Add to HubSpot', nodeType: 'hubspotCreateContact', config: {} } },
      { type: 'slackSendMessage', position: { x: 400, y: 300 }, data: { label: 'Notify Sales', nodeType: 'slackSendMessage', config: { channel: '#sales', message: 'New lead: {{name}} ({{email}})' } } },
      { type: 'gmailSend', position: { x: 700, y: 200 }, data: { label: 'Welcome Email', nodeType: 'gmailSend', config: { subject: 'Welcome!', body: '<p>Thanks for signing up!</p>' } } },
    ],
    edges: [
      { source: 'node-0', target: 'node-1' },
      { source: 'node-0', target: 'node-2' },
      { source: 'node-1', target: 'node-3' },
    ],
  },
  {
    id: 'scheduledReport',
    name: 'Scheduled Data Report',
    description: 'Run daily report from database and send via email + Slack',
    category: 'core',
    nodes: [
      { type: 'schedule', position: { x: 100, y: 200 }, data: { label: 'Daily 9 AM', nodeType: 'schedule', config: { cron: '0 9 * * *' } } },
      { type: 'postgresQuery', position: { x: 350, y: 200 }, data: { label: 'Query Database', nodeType: 'postgresQuery', config: { query: 'SELECT * FROM daily_metrics' } } },
      { type: 'transformData', position: { x: 600, y: 200 }, data: { label: 'Format Report', nodeType: 'transformData', config: { operation: 'format' } } },
      { type: 'gmailSend', position: { x: 850, y: 100 }, data: { label: 'Email Report', nodeType: 'gmailSend', config: { subject: 'Daily Report - {{date}}' } } },
      { type: 'slackSendMessage', position: { x: 850, y: 300 }, data: { label: 'Post to Slack', nodeType: 'slackSendMessage', config: { channel: '#reports', message: '📊 Daily report ready!' } } },
    ],
    edges: [
      { source: 'node-0', target: 'node-1' },
      { source: 'node-1', target: 'node-2' },
      { source: 'node-2', target: 'node-3' },
      { source: 'node-2', target: 'node-4' },
    ],
  },
  {
    id: 'ecommerceOrder',
    name: 'E-Commerce Order Processing',
    description: 'Process Shopify orders: update inventory, notify warehouse, send confirmation',
    category: 'ecommerce',
    nodes: [
      { type: 'shopifyTrigger', position: { x: 100, y: 200 }, data: { label: 'New Order', nodeType: 'shopifyTrigger', config: { event: 'orders/create' } } },
      { type: 'ifElse', position: { x: 350, y: 200 }, data: { label: 'Check Amount', nodeType: 'ifElse', config: { field: 'total_price', operator: '>', value: '100' } } },
      { type: 'slackSendMessage', position: { x: 600, y: 100 }, data: { label: 'VIP Alert', nodeType: 'slackSendMessage', config: { channel: '#vip-orders', message: 'High-value order: ${{amount}}' } } },
      { type: 'googleSheetsWrite', position: { x: 600, y: 300 }, data: { label: 'Log Order', nodeType: 'googleSheetsWrite', config: { sheetName: 'Orders' } } },
      { type: 'gmailSend', position: { x: 850, y: 200 }, data: { label: 'Confirmation', nodeType: 'gmailSend', config: { subject: 'Order Confirmed #{{order_id}}' } } },
    ],
    edges: [
      { source: 'node-0', target: 'node-1' },
      { source: 'node-1', target: 'node-2' },
      { source: 'node-1', target: 'node-3' },
      { source: 'node-3', target: 'node-4' },
    ],
  },
  {
    id: 'socialMediaScheduler',
    name: 'Social Media Scheduler',
    description: 'Post content across Twitter, LinkedIn, and Facebook on a schedule',
    category: 'social',
    nodes: [
      { type: 'schedule', position: { x: 100, y: 200 }, data: { label: 'Daily 10 AM', nodeType: 'schedule', config: { cron: '0 10 * * 1-5' } } },
      { type: 'googleSheetsRead', position: { x: 350, y: 200 }, data: { label: 'Get Content', nodeType: 'googleSheetsRead', config: { range: 'Content!A2:C100' } } },
      { type: 'twitterPost', position: { x: 600, y: 100 }, data: { label: 'Post to Twitter', nodeType: 'twitterPost', config: {} } },
      { type: 'linkedinPost', position: { x: 600, y: 200 }, data: { label: 'Post to LinkedIn', nodeType: 'linkedinPost', config: {} } },
      { type: 'facebookPost', position: { x: 600, y: 300 }, data: { label: 'Post to Facebook', nodeType: 'facebookPost', config: {} } },
    ],
    edges: [
      { source: 'node-0', target: 'node-1' },
      { source: 'node-1', target: 'node-2' },
      { source: 'node-1', target: 'node-3' },
      { source: 'node-1', target: 'node-4' },
    ],
  },
  {
    id: 'githubOps',
    name: 'GitHub CI/CD Notifier',
    description: 'Notify team on GitHub events, create Jira tickets for issues',
    category: 'devtools',
    nodes: [
      { type: 'githubTrigger', position: { x: 100, y: 200 }, data: { label: 'GitHub Push', nodeType: 'githubTrigger', config: { event: 'push' } } },
      { type: 'ifElse', position: { x: 350, y: 200 }, data: { label: 'Check Branch', nodeType: 'ifElse', config: { field: 'ref', operator: 'contains', value: 'main' } } },
      { type: 'slackSendMessage', position: { x: 600, y: 100 }, data: { label: 'Notify Deploy', nodeType: 'slackSendMessage', config: { channel: '#deploys', message: '🚀 New push to main by {{author}}' } } },
      { type: 'jiraCreateIssue', position: { x: 600, y: 300 }, data: { label: 'Create Ticket', nodeType: 'jiraCreateIssue', config: { project: 'PROJ', issueType: 'Task' } } },
    ],
    edges: [
      { source: 'node-0', target: 'node-1' },
      { source: 'node-1', target: 'node-2' },
      { source: 'node-1', target: 'node-3' },
    ],
  },
  {
    id: 'aiContentPipeline',
    name: 'AI Content Pipeline',
    description: 'Generate content with AI, review, and distribute across channels',
    category: 'ai',
    nodes: [
      { type: 'schedule', position: { x: 100, y: 200 }, data: { label: 'Weekly', nodeType: 'schedule', config: { cron: '0 9 * * 1' } } },
      { type: 'openaiChat', position: { x: 350, y: 200 }, data: { label: 'Generate Content', nodeType: 'openaiChat', config: { model: 'gpt-4o', systemPrompt: 'You are a content writer...', prompt: 'Write a blog post about...' } } },
      { type: 'notionCreatePage', position: { x: 600, y: 100 }, data: { label: 'Save to Notion', nodeType: 'notionCreatePage', config: {} } },
      { type: 'gmailSend', position: { x: 600, y: 300 }, data: { label: 'Email for Review', nodeType: 'gmailSend', config: { subject: 'New Content for Review' } } },
    ],
    edges: [
      { source: 'node-0', target: 'node-1' },
      { source: 'node-1', target: 'node-2' },
      { source: 'node-1', target: 'node-3' },
    ],
  },
  {
    id: 'paymentWorkflow',
    name: 'Payment Processing',
    description: 'Handle Stripe payments, update CRM, send receipts',
    category: 'ecommerce',
    nodes: [
      { type: 'stripeTrigger', position: { x: 100, y: 200 }, data: { label: 'Payment Received', nodeType: 'stripeTrigger', config: { event: 'payment_intent.succeeded' } } },
      { type: 'hubspotCreateDeal', position: { x: 400, y: 100 }, data: { label: 'Create Deal', nodeType: 'hubspotCreateDeal', config: {} } },
      { type: 'gmailSend', position: { x: 400, y: 300 }, data: { label: 'Send Receipt', nodeType: 'gmailSend', config: { subject: 'Payment Receipt - ${{amount}}' } } },
      { type: 'googleSheetsWrite', position: { x: 700, y: 200 }, data: { label: 'Log Payment', nodeType: 'googleSheetsWrite', config: { sheetName: 'Payments' } } },
    ],
    edges: [
      { source: 'node-0', target: 'node-1' },
      { source: 'node-0', target: 'node-2' },
      { source: 'node-1', target: 'node-3' },
    ],
  },
  {
    id: 'dataSync',
    name: 'Database Sync Pipeline',
    description: 'Sync data between PostgreSQL and Google Sheets on schedule',
    category: 'database',
    nodes: [
      { type: 'schedule', position: { x: 100, y: 200 }, data: { label: 'Every Hour', nodeType: 'schedule', config: { cron: '0 * * * *' } } },
      { type: 'postgresQuery', position: { x: 350, y: 200 }, data: { label: 'Query DB', nodeType: 'postgresQuery', config: { query: 'SELECT * FROM updates WHERE updated_at > NOW() - INTERVAL \'1 hour\'' } } },
      { type: 'transformData', position: { x: 600, y: 200 }, data: { label: 'Transform', nodeType: 'transformData', config: { operation: 'map' } } },
      { type: 'googleSheetsWrite', position: { x: 850, y: 200 }, data: { label: 'Update Sheet', nodeType: 'googleSheetsWrite', config: {} } },
    ],
    edges: [
      { source: 'node-0', target: 'node-1' },
      { source: 'node-1', target: 'node-2' },
      { source: 'node-2', target: 'node-3' },
    ],
  },
];

const getNodeCategory = (t) => {
  if (!t) return 'action';
  const l = t.toLowerCase();
  if (l.includes('trigger') || l === 'manual' || l === 'webhook' || l === 'schedule') return 'trigger';
  if (l.includes('if') || l.includes('condition') || l === 'filter') return 'condition';
  if (l.includes('output') || l.includes('log')) return 'output';
  return 'action';
};

templates.forEach(tpl => {
  tpl.nodes.forEach(n => {
    if (!n.data.category) n.data.category = getNodeCategory(n.data.nodeType || n.type);
  });
});

// ═══════════════════════════════════════════════════
// ██  ROUTES
// ═══════════════════════════════════════════════════

// POST /api/ai/suggest — Analyze description and suggest workflow
router.post('/suggest', async (req, res) => {
  try {
    const { description } = req.body;

    if (!description || typeof description !== 'string') {
      return res.status(400).json({ error: 'Description is required' });
    }

    const analysis = analyzeDescription(description);

    // Try to match a template
    let matchedTemplate = null;
    let bestMatchScore = 0;

    for (const template of templates) {
      let score = 0;
      const lowerDesc = description.toLowerCase();

      // Check if template nodes overlap with detected services
      for (const service of analysis.services) {
        const svc = serviceKeywords[service];
        if (!svc) continue;
        const allNodes = [...svc.triggers, ...svc.actions];
        for (const node of template.nodes) {
          if (allNodes.includes(node.type)) score += 2;
        }
      }

      // Bonus for keyword matches in template name/description
      const templateWords = (template.name + ' ' + template.description).toLowerCase().split(/\s+/);
      const descWords = lowerDesc.split(/\s+/);
      for (const w of descWords) {
        if (templateWords.includes(w)) score += 0.5;
      }

      if (score > bestMatchScore) {
        bestMatchScore = score;
        matchedTemplate = template;
      }
    }

    // Build suggestion
    const suggestion = {
      analysis: {
        detectedServices: analysis.services,
        suggestedNodes: analysis.suggestedNodes,
        reasoning: analysis.reasoning,
        confidence: analysis.confidence,
      },
      template: matchedTemplate ? {
        id: matchedTemplate.id,
        name: matchedTemplate.name,
        description: matchedTemplate.description,
        matchScore: bestMatchScore,
      } : null,
      nodes: [],
      edges: [],
    };

    // If we matched a template well, use it
    if (matchedTemplate && bestMatchScore >= 2) {
      suggestion.nodes = matchedTemplate.nodes.map((n, i) => ({
        id: `node-${i}`,
        ...n,
      }));
      suggestion.edges = matchedTemplate.edges.map((e, i) => ({
        id: `edge-${i}`,
        ...e,
        animated: true,
      }));
    } else {
      // Build workflow from detected nodes
      let x = 100;
      const nodeList = [];

      // Add triggers first
      for (const nodeType of analysis.triggers) {
        nodeList.push({
          id: `node-${nodeList.length}`,
          type: nodeType,
          position: { x, y: 200 },
          data: { label: nodeType, nodeType: nodeType, config: {} },
        });
        x += 300;
      }

      // Add conditions
      for (const nodeType of analysis.conditions) {
        nodeList.push({
          id: `node-${nodeList.length}`,
          type: nodeType,
          position: { x, y: 200 },
          data: { label: nodeType, nodeType: nodeType, config: {} },
        });
        x += 300;
      }

      // Add actions
      for (const nodeType of analysis.actions) {
        nodeList.push({
          id: `node-${nodeList.length}`,
          type: nodeType,
          position: { x, y: 200 },
          data: { label: nodeType, nodeType: nodeType, config: {} },
        });
        x += 300;
      }

      // Add outputs
      for (const nodeType of analysis.outputs) {
        nodeList.push({
          id: `node-${nodeList.length}`,
          type: nodeType,
          position: { x, y: 200 },
          data: { label: nodeType, nodeType: nodeType, config: {} },
        });
        x += 300;
      }

      // Build edges
      const edgeList = [];
      for (let i = 0; i < nodeList.length - 1; i++) {
        edgeList.push({
          id: `edge-${i}`,
          source: nodeList[i].id,
          target: nodeList[i + 1].id,
          animated: true,
        });
      }

      suggestion.nodes = nodeList;
      suggestion.edges = edgeList;
    }

    suggestion.nodes.forEach(n => {
      if (!n.data.category) n.data.category = getNodeCategory(n.data.nodeType || n.type);
    });

    res.json(suggestion);
  } catch (error) {
    console.error('AI suggest error:', error);
    res.status(500).json({ error: 'Failed to generate suggestion' });
  }
});

// GET /api/ai/templates — Get all templates
router.get('/templates', async (req, res) => {
  try {
    const templateList = templates.map(({ id, name, description, category, nodes }) => ({
      id,
      name,
      description,
      category,
      nodeCount: nodes.length,
    }));
    res.json(templateList);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch templates' });
  }
});

// GET /api/ai/templates/:id — Get specific template
router.get('/templates/:id', async (req, res) => {
  try {
    const template = templates.find((t) => t.id === req.params.id);
    if (!template) return res.status(404).json({ error: 'Template not found' });

    const nodes = template.nodes.map((n, i) => ({
      id: `node-${i}`,
      ...n,
    }));
    const edges = template.edges.map((e, i) => ({
      id: `edge-${i}`,
      ...e,
      animated: true,
    }));

    res.json({ ...template, nodes, edges });
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch template' });
  }
});

// GET /api/ai/optimize/:workflowId — Analyze and suggest optimizations
router.get('/optimize/:workflowId', async (req, res) => {
  try {
    const workflow = await Workflow.findById(req.params.workflowId);
    if (!workflow) return res.status(404).json({ error: 'Workflow not found' });

    const nodes = workflow.nodes || [];
    const edges = workflow.edges || [];
    const suggestions = [];

    // Check for missing error handling
    const hasCondition = nodes.some((n) => n.data?.nodeType === 'ifElse' || n.data?.nodeType === 'switch');
    if (!hasCondition && nodes.length > 2) {
      suggestions.push({
        type: 'warning',
        title: 'Add Error Handling',
        description: 'Consider adding conditional logic to handle failures gracefully.',
        priority: 'high',
      });
    }

    // Check for bottlenecks
    const nodeOutDegree = {};
    for (const edge of edges) {
      nodeOutDegree[edge.source] = (nodeOutDegree[edge.source] || 0) + 1;
    }
    for (const [nodeId, degree] of Object.entries(nodeOutDegree)) {
      if (degree > 3) {
        const node = nodes.find((n) => n.id === nodeId);
        suggestions.push({
          type: 'info',
          title: `High fan-out at "${node?.data?.label || nodeId}"`,
          description: `This node connects to ${degree} others. Consider using a Router node for cleaner branching.`,
          priority: 'medium',
        });
      }
    }

    // Check for parallel execution opportunities
    if (nodes.length > 4) {
      const sequential = edges.length === nodes.length - 1;
      if (sequential) {
        suggestions.push({
          type: 'optimization',
          title: 'Parallelization Opportunity',
          description: 'Your workflow is fully sequential. Some actions might run in parallel for faster execution.',
          priority: 'medium',
        });
      }
    }

    // Check for missing notification
    const hasNotification = nodes.some((n) => {
      const type = n.data?.nodeType || '';
      return type.includes('Slack') || type.includes('slack') || type.includes('gmail') || type.includes('Send') || type.includes('Notification');
    });
    if (!hasNotification && nodes.length > 2) {
      suggestions.push({
        type: 'suggestion',
        title: 'Add Notifications',
        description: 'Consider adding Slack or email notifications for workflow completion or failures.',
        priority: 'low',
      });
    }

    // Performance score
    let score = 85;
    if (!hasCondition) score -= 10;
    if (!hasNotification) score -= 5;
    if (nodes.length > 10 && edges.length === nodes.length - 1) score -= 10;

    res.json({
      workflowId: workflow._id,
      score: Math.max(20, Math.min(100, score)),
      suggestions,
      nodeCount: nodes.length,
      edgeCount: edges.length,
    });
  } catch (error) {
    console.error('Optimize error:', error);
    res.status(500).json({ error: 'Failed to optimize workflow' });
  }
});

// POST /api/ai/live-build — Build workflow live from natural language
router.post('/live-build', async (req, res) => {
  try {
    const { description } = req.body;
    if (!description || typeof description !== 'string') {
      return res.status(400).json({ error: 'Description is required' });
    }

    const analysis = analyzeDescription(description);

    // Build workflow nodes
    const nodes = [];
    const edges = [];
    let x = 80;
    let yBase = 200;

    // Triggers
    for (const nodeType of analysis.triggers) {
      nodes.push({
        id: `node-${nodes.length}`,
        type: nodeType,
        position: { x, y: yBase },
        data: { label: nodeType, nodeType: nodeType, config: {} },
      });
      x += 280;
    }

    // If no trigger, add manual
    if (analysis.triggers.length === 0) {
      nodes.push({
        id: `node-${nodes.length}`,
        type: 'manual',
        position: { x, y: yBase },
        data: { label: 'Manual Trigger', nodeType: 'manual', config: {} },
      });
      x += 280;
    }

    // Conditions
    for (const nodeType of analysis.conditions) {
      nodes.push({
        id: `node-${nodes.length}`,
        type: nodeType,
        position: { x, y: yBase },
        data: { label: nodeType, nodeType: nodeType, config: {} },
      });
      x += 280;
    }

    // Actions
    if (analysis.actions.length <= 2) {
      for (const nodeType of analysis.actions) {
        nodes.push({
          id: `node-${nodes.length}`,
          type: nodeType,
          position: { x, y: yBase },
          data: { label: nodeType, nodeType: nodeType, config: {} },
        });
        x += 280;
      }
    } else {
      // Fan-out for multiple actions
      const startX = x;
      let yOff = yBase - ((analysis.actions.length - 1) * 80);
      for (const nodeType of analysis.actions) {
        nodes.push({
          id: `node-${nodes.length}`,
          type: nodeType,
          position: { x: startX, y: yOff },
          data: { label: nodeType, nodeType: nodeType, config: {} },
        });
        yOff += 160;
      }
    }

    // Build edges (linear chain, fan-out for multiple actions)
    if (analysis.actions.length <= 2) {
      for (let i = 0; i < nodes.length - 1; i++) {
        edges.push({
          id: `edge-${i}`,
          source: nodes[i].id,
          target: nodes[i + 1].id,
          animated: true,
        });
      }
    } else {
      // Connect trigger/conditions to all actions
      const actionStart = nodes.length - analysis.actions.length;
      const lastPreAction = actionStart - 1;
      for (let i = 0; i < lastPreAction; i++) {
        edges.push({
          id: `edge-${edges.length}`,
          source: nodes[i].id,
          target: nodes[i + 1].id,
          animated: true,
        });
      }
      for (let i = actionStart; i < nodes.length; i++) {
        edges.push({
          id: `edge-${edges.length}`,
          source: nodes[lastPreAction].id,
          target: nodes[i].id,
          animated: true,
        });
      }
    }

    nodes.forEach(n => {
      if (!n.data.category) n.data.category = getNodeCategory(n.data.nodeType || n.type);
    });

    res.json({
      nodes,
      edges,
      analysis: {
        detectedServices: analysis.services,
        suggestedNodes: analysis.suggestedNodes,
        confidence: analysis.confidence,
        reasoning: analysis.reasoning,
      },
    });
  } catch (error) {
    console.error('Live build error:', error);
    res.status(500).json({ error: 'Failed to build workflow' });
  }
});

module.exports = router;
