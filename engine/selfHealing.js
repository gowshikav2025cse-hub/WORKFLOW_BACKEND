/* ──────────────────────────────────────────────
   Self-Healing Engine
   Detects failures caused by field mapping changes,
   API response changes, and data format mismatches.
   Suggests auto-fix patches.
   ────────────────────────────────────────────── */

/**
 * Known field mapping aliases – when an expected field is missing,
 * the engine checks if a known alias exists in the actual data.
 */
const FIELD_ALIASES = {
  email:        ['user_email', 'emailAddress', 'e_mail', 'mail', 'contact_email'],
  name:         ['full_name', 'fullName', 'user_name', 'userName', 'display_name', 'displayName'],
  phone:        ['phone_number', 'phoneNumber', 'tel', 'telephone', 'mobile', 'cell'],
  address:      ['street_address', 'streetAddress', 'addr', 'location'],
  city:         ['town', 'municipality', 'city_name'],
  state:        ['province', 'region', 'state_code'],
  zip:          ['zipCode', 'zip_code', 'postal_code', 'postalCode'],
  country:      ['country_code', 'countryCode', 'nation'],
  id:           ['_id', 'ID', 'identifier', 'uid', 'uuid', 'user_id', 'userId'],
  status:       ['state', 'statusCode', 'status_code', 'current_status'],
  date:         ['created_at', 'createdAt', 'timestamp', 'created_date', 'date_created'],
  amount:       ['total', 'price', 'cost', 'value', 'sum'],
  description:  ['desc', 'details', 'info', 'summary', 'text', 'body', 'content', 'message'],
  title:        ['subject', 'heading', 'headline', 'name', 'label'],
  url:          ['link', 'href', 'uri', 'endpoint', 'website'],
  company:      ['organization', 'org', 'company_name', 'companyName', 'business'],
  firstName:    ['first_name', 'given_name', 'givenName', 'fname'],
  lastName:     ['last_name', 'family_name', 'familyName', 'lname', 'surname'],
};

/**
 * Analyze a failed execution step and produce healing suggestions.
 */
function analyzeFailure(step, previousStepOutput) {
  const suggestions = [];

  // ── 1. Field mapping mismatch ──
  const fieldSuggestions = detectFieldMismatch(step, previousStepOutput);
  if (fieldSuggestions.length > 0) {
    suggestions.push({
      type: 'field_mapping',
      severity: 'high',
      title: 'Field Mapping Mismatch Detected',
      description: 'The incoming data uses different field names than expected.',
      fixes: fieldSuggestions,
      autoFixable: true,
    });
  }

  // ── 2. Missing required fields ──
  const missingFields = detectMissingRequiredFields(step);
  if (missingFields.length > 0) {
    suggestions.push({
      type: 'missing_fields',
      severity: 'medium',
      title: 'Missing Required Fields',
      description: 'Some required configuration fields are empty.',
      fixes: missingFields,
      autoFixable: true,
    });
  }

  // ── 3. Data type mismatch ──
  const typeMismatches = detectTypeMismatch(step, previousStepOutput);
  if (typeMismatches.length > 0) {
    suggestions.push({
      type: 'type_mismatch',
      severity: 'medium',
      title: 'Data Type Mismatch',
      description: 'Data types don\'t match expected format.',
      fixes: typeMismatches,
      autoFixable: true,
    });
  }

  // ── 4. API response structure change ──
  const structureChanges = detectStructureChange(step, previousStepOutput);
  if (structureChanges.length > 0) {
    suggestions.push({
      type: 'structure_change',
      severity: 'high',
      title: 'API Response Structure Changed',
      description: 'The data structure from the previous step has changed.',
      fixes: structureChanges,
      autoFixable: false,
    });
  }

  // ── 5. Generic error pattern ──
  if (suggestions.length === 0 && step.error) {
    suggestions.push({
      type: 'generic_error',
      severity: 'low',
      title: 'Execution Error',
      description: step.error,
      fixes: [{
        action: 'retry',
        description: 'Retry the step – the failure may be transient.',
        mapping: null,
      }],
      autoFixable: false,
    });
  }

  return {
    nodeId: step.nodeId,
    nodeName: step.nodeName,
    nodeType: step.nodeType,
    error: step.error,
    suggestions,
    healable: suggestions.some((s) => s.autoFixable),
  };
}

/**
 * Detect when expected field names differ from actual field names.
 */
function detectFieldMismatch(step, previousOutput) {
  const fixes = [];
  if (!previousOutput || typeof previousOutput !== 'object') return fixes;

  const actualKeys = flattenKeys(previousOutput);
  const config = step.input || {};
  const expectedKeys = typeof config === 'object' ? flattenKeys(config) : [];

  // Check each alias mapping
  for (const [canonical, aliases] of Object.entries(FIELD_ALIASES)) {
    // If the step expects a canonical field but it's missing from actual data
    const expectsCanonical = expectedKeys.includes(canonical) || 
      (step.error && step.error.toLowerCase().includes(canonical));

    if (expectsCanonical && !actualKeys.includes(canonical)) {
      // Check if any alias exists in actual data
      for (const alias of aliases) {
        if (actualKeys.includes(alias)) {
          fixes.push({
            action: 'remap_field',
            description: `Map "${alias}" → "${canonical}"`,
            mapping: { from: alias, to: canonical },
            confidence: 95,
          });
          break;
        }
      }
    }

    // Reverse: if actual data has aliases of a canonical that the config expects
    for (const alias of aliases) {
      if (actualKeys.includes(alias) && !actualKeys.includes(canonical)) {
        const nodeConfig = step.input?.config || step.input || {};
        const configStr = JSON.stringify(nodeConfig).toLowerCase();
        if (configStr.includes(canonical)) {
          fixes.push({
            action: 'remap_field',
            description: `Map "${alias}" → "${canonical}"`,
            mapping: { from: alias, to: canonical },
            confidence: 90,
          });
        }
      }
    }
  }

  // Deduplicate
  const seen = new Set();
  return fixes.filter((f) => {
    const key = `${f.mapping.from}->${f.mapping.to}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * Detect missing required fields in node config.
 */
function detectMissingRequiredFields(step) {
  const fixes = [];
  const requiredByType = {
    sendEmail: ['to', 'subject'],
    httpRequest: ['url'],
    updateSpreadsheet: ['sheetName'],
    sendNotification: ['message'],
    schedule: ['cron'],
  };

  const nodeType = step.nodeType;
  const required = requiredByType[nodeType];
  if (!required) return fixes;

  const config = step.input?.config || step.input || {};
  for (const field of required) {
    if (!config[field] || config[field] === '') {
      fixes.push({
        action: 'set_default',
        description: `Set missing "${field}" to a default value`,
        mapping: { field, suggestedValue: getDefaultForField(field, nodeType) },
        confidence: 75,
      });
    }
  }
  return fixes;
}

/**
 * Detect data type mismatches between expected and actual.
 */
function detectTypeMismatch(step, previousOutput) {
  const fixes = [];
  if (!previousOutput || typeof previousOutput !== 'object') return fixes;

  const nodeType = step.nodeType;
  const expectations = {
    ifElse: { field: 'string', value: 'string' },
    filter: { field: 'string', value: 'string' },
    delay: { duration: 'number' },
    httpRequest: { statusCode: 'number' },
  };

  const expected = expectations[nodeType];
  if (!expected) return fixes;

  for (const [field, expectedType] of Object.entries(expected)) {
    const actual = previousOutput[field];
    if (actual !== undefined && typeof actual !== expectedType) {
      fixes.push({
        action: 'cast_type',
        description: `Convert "${field}" from ${typeof actual} to ${expectedType}`,
        mapping: { field, fromType: typeof actual, toType: expectedType },
        confidence: 88,
      });
    }
  }

  return fixes;
}

/**
 * Detect structural changes in API responses.
 */
function detectStructureChange(step, previousOutput) {
  const fixes = [];
  if (!previousOutput || typeof previousOutput !== 'object') return fixes;

  // If the output was expected to be an array but got an object, or vice versa
  if (step.nodeType === 'transformData') {
    if (Array.isArray(previousOutput) && previousOutput.length > 0) {
      const firstItem = previousOutput[0];
      if (typeof firstItem === 'object') {
        fixes.push({
          action: 'unwrap_array',
          description: 'Data is wrapped in an array – unwrap to access first item',
          mapping: { operation: 'unwrap', path: '[0]' },
          confidence: 80,
        });
      }
    }
    if (previousOutput.data && typeof previousOutput.data === 'object') {
      fixes.push({
        action: 'unwrap_nested',
        description: 'Data is nested under "data" key – access inner object',
        mapping: { operation: 'unwrap', path: '.data' },
        confidence: 85,
      });
    }
  }

  return fixes;
}

/**
 * Apply a self-healing fix to a workflow node's config.
 */
function applyFix(node, fix) {
  const config = { ...(node.data?.config || {}) };

  switch (fix.action) {
    case 'remap_field': {
      // Add field mapping to the node's config
      if (!config.fieldMappings) config.fieldMappings = {};
      config.fieldMappings[fix.mapping.from] = fix.mapping.to;
      break;
    }
    case 'set_default': {
      config[fix.mapping.field] = fix.mapping.suggestedValue;
      break;
    }
    case 'cast_type': {
      if (!config.typeCasts) config.typeCasts = {};
      config.typeCasts[fix.mapping.field] = fix.mapping.toType;
      break;
    }
    case 'unwrap_array':
    case 'unwrap_nested': {
      config.dataPath = fix.mapping.path;
      break;
    }
  }

  return {
    ...node,
    data: { ...node.data, config },
  };
}

/**
 * Analyze an entire failed execution and return per-step healing suggestions.
 */
function analyzeExecution(execution) {
  const healingReport = {
    executionId: execution._id,
    workflowName: execution.workflowName,
    totalIssues: 0,
    autoFixable: 0,
    steps: [],
  };

  const steps = execution.steps || [];
  for (let i = 0; i < steps.length; i++) {
    const step = steps[i];
    if (step.status !== 'failed') continue;

    const previousOutput = i > 0 ? steps[i - 1].output : execution.triggerData;
    const analysis = analyzeFailure(step, previousOutput);

    healingReport.steps.push(analysis);
    healingReport.totalIssues += analysis.suggestions.length;
    if (analysis.healable) healingReport.autoFixable++;
  }

  return healingReport;
}

/* ── helpers ── */

function flattenKeys(obj, prefix = '') {
  if (!obj || typeof obj !== 'object') return [];
  let keys = [];
  for (const key of Object.keys(obj)) {
    const full = prefix ? `${prefix}.${key}` : key;
    keys.push(full);
    if (typeof obj[key] === 'object' && obj[key] !== null && !Array.isArray(obj[key])) {
      keys = keys.concat(flattenKeys(obj[key], full));
    }
  }
  return keys;
}

function getDefaultForField(field, nodeType) {
  const defaults = {
    to: 'user@example.com',
    subject: 'Automated Notification',
    url: 'https://api.example.com/data',
    sheetName: 'Sheet1',
    message: 'Automated notification from FlowCraft',
    cron: '0 * * * *',
    method: 'GET',
  };
  return defaults[field] || '';
}

module.exports = { analyzeFailure, analyzeExecution, applyFix };
