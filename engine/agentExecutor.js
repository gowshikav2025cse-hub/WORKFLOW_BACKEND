/* ──────────────────────────────────────────────
   AI Agent Node Executor
   Goal-based agent nodes that autonomously
   complete multi-step tasks.
   ────────────────────────────────────────────── */

function simulateDelay(ms) {
  return new Promise((r) => setTimeout(r, Math.min(ms, 1500)));
}

/**
 * Agent node executors. Each "agent" takes a goal config and
 * simulates a multi-step autonomous process with intermediate outputs.
 */
const agentExecutors = {

  /* ── Research Agent ── */
  researchAgent: async (node, input) => {
    const config = node.data?.config || {};
    const topic = config.topic || config.goal || 'market research';
    const subSteps = [];

    // Step 1: Gather sources
    await simulateDelay(400);
    subSteps.push({
      action: 'gather_sources',
      status: 'completed',
      result: {
        sourcesFound: 5,
        sources: [
          `https://news.example.com/${topic.replace(/\s+/g, '-')}`,
          `https://research.example.com/reports/${topic.replace(/\s+/g, '-')}`,
          `https://data.example.com/trends?q=${encodeURIComponent(topic)}`,
          `https://wiki.example.com/${topic.replace(/\s+/g, '_')}`,
          `https://market.example.com/analysis/${topic.replace(/\s+/g, '-')}`,
        ],
      },
    });

    // Step 2: Extract data
    await simulateDelay(500);
    subSteps.push({
      action: 'extract_data',
      status: 'completed',
      result: {
        dataPoints: 12,
        summary: `Analyzed 5 sources about "${topic}". Found 12 key data points across pricing, features, and market position categories.`,
      },
    });

    // Step 3: Analyze & summarize
    await simulateDelay(300);
    subSteps.push({
      action: 'analyze_summarize',
      status: 'completed',
      result: {
        insights: [
          `Market for "${topic}" grew 23% YoY based on analyzed data.`,
          'Top 3 competitors identified with pricing comparison.',
          'Key differentiator: automation features and AI integration.',
        ],
        confidence: 87,
      },
    });

    return {
      agent: 'research',
      goal: topic,
      status: 'completed',
      subSteps,
      summary: `Research on "${topic}" completed. Gathered data from 5 sources, extracted 12 data points, generated 3 key insights.`,
      result: {
        topic,
        sourcesAnalyzed: 5,
        dataPoints: 12,
        insights: subSteps[2].result.insights,
        confidence: 87,
      },
      previousInput: input,
    };
  },

  /* ── Data Processing Agent ── */
  dataProcessingAgent: async (node, input) => {
    const config = node.data?.config || {};
    const goal = config.goal || 'process and clean data';
    const subSteps = [];

    await simulateDelay(300);
    subSteps.push({
      action: 'validate_input',
      status: 'completed',
      result: { validRecords: 847, invalidRecords: 23, totalRecords: 870 },
    });

    await simulateDelay(400);
    subSteps.push({
      action: 'clean_deduplicate',
      status: 'completed',
      result: { duplicatesRemoved: 15, nullsHandled: 8, cleanRecords: 832 },
    });

    await simulateDelay(200);
    subSteps.push({
      action: 'transform_enrich',
      status: 'completed',
      result: { enrichedFields: 4, transformations: ['normalize_dates', 'standardize_currency', 'geocode_addresses', 'categorize'] },
    });

    return {
      agent: 'data_processing',
      goal,
      status: 'completed',
      subSteps,
      summary: `Data processing completed. Validated 870 records, cleaned 832, enriched with 4 additional fields.`,
      result: {
        processedRecords: 832,
        enrichedFields: 4,
        quality: '95.5%',
        transformations: subSteps[2].result.transformations,
      },
      previousInput: input,
    };
  },

  /* ── Communication Agent ── */
  communicationAgent: async (node, input) => {
    const config = node.data?.config || {};
    const goal = config.goal || 'send personalized communications';
    const channel = config.channel || 'email';
    const subSteps = [];

    await simulateDelay(200);
    subSteps.push({
      action: 'generate_content',
      status: 'completed',
      result: {
        templatesGenerated: 3,
        personalizationFields: ['name', 'company', 'interest'],
        toneAnalysis: 'professional',
      },
    });

    await simulateDelay(300);
    subSteps.push({
      action: 'segment_audience',
      status: 'completed',
      result: { totalRecipients: 150, segments: 4, topSegment: 'active_users' },
    });

    await simulateDelay(400);
    subSteps.push({
      action: 'send_communications',
      status: 'completed',
      result: {
        sent: 150,
        channel,
        deliveryRate: '98.7%',
        scheduledFollowups: 12,
      },
    });

    return {
      agent: 'communication',
      goal,
      status: 'completed',
      subSteps,
      summary: `Sent personalized ${channel} to 150 recipients across 4 segments with 98.7% delivery rate.`,
      result: {
        channel,
        sent: 150,
        deliveryRate: '98.7%',
        segments: 4,
        followupsScheduled: 12,
      },
      previousInput: input,
    };
  },

  /* ── Monitoring Agent ── */
  monitoringAgent: async (node, input) => {
    const config = node.data?.config || {};
    const target = config.target || config.goal || 'system health';
    const subSteps = [];

    await simulateDelay(300);
    const uptimeCheck = Math.random() > 0.15;
    subSteps.push({
      action: 'check_availability',
      status: 'completed',
      result: {
        target,
        isUp: uptimeCheck,
        responseTime: Math.round(Math.random() * 500) + 50,
        checkedAt: new Date().toISOString(),
      },
    });

    await simulateDelay(200);
    subSteps.push({
      action: 'gather_metrics',
      status: 'completed',
      result: {
        cpuUsage: `${Math.round(Math.random() * 60 + 15)}%`,
        memoryUsage: `${Math.round(Math.random() * 40 + 30)}%`,
        errorRate: `${(Math.random() * 2).toFixed(2)}%`,
        requestsPerMinute: Math.round(Math.random() * 1000 + 100),
      },
    });

    await simulateDelay(200);
    const anomalyDetected = !uptimeCheck || Math.random() > 0.7;
    subSteps.push({
      action: 'analyze_anomalies',
      status: 'completed',
      result: {
        anomalyDetected,
        anomalies: anomalyDetected
          ? [{ type: 'response_time_spike', severity: 'warning', detail: 'Response time exceeded threshold' }]
          : [],
        recommendation: anomalyDetected ? 'Investigate: elevated response times detected' : 'All systems nominal',
      },
    });

    return {
      agent: 'monitoring',
      goal: target,
      status: 'completed',
      subSteps,
      summary: anomalyDetected
        ? `Monitoring alert: anomaly detected for "${target}". Investigation recommended.`
        : `Monitoring check passed for "${target}". All metrics within normal range.`,
      result: {
        target,
        healthy: uptimeCheck && !anomalyDetected,
        metrics: subSteps[1].result,
        anomalies: subSteps[2].result.anomalies,
      },
      previousInput: input,
    };
  },

  /* ── Decision Agent ── */
  decisionAgent: async (node, input) => {
    const config = node.data?.config || {};
    const goal = config.goal || 'make data-driven decision';
    const subSteps = [];

    await simulateDelay(300);
    subSteps.push({
      action: 'gather_context',
      status: 'completed',
      result: {
        dataSourcesConsulted: 3,
        historicalDataPoints: 45,
        currentContext: input,
      },
    });

    await simulateDelay(400);
    const confidence = Math.round(Math.random() * 25 + 70);
    const decision = confidence > 80 ? 'approve' : 'review';
    subSteps.push({
      action: 'evaluate_options',
      status: 'completed',
      result: {
        optionsEvaluated: 3,
        decision,
        confidence,
        reasoning: [
          'Historical success rate supports this direction.',
          'Cost-benefit analysis is favorable.',
          confidence > 80 ? 'High confidence – auto-approved.' : 'Moderate confidence – flagged for human review.',
        ],
      },
    });

    return {
      agent: 'decision',
      goal,
      status: 'completed',
      subSteps,
      summary: `Decision agent: ${decision} (${confidence}% confidence). ${confidence > 80 ? 'Auto-approved.' : 'Sent for review.'}`,
      result: {
        decision,
        confidence,
        reasoning: subSteps[1].result.reasoning,
        requiresHumanReview: confidence <= 80,
      },
      previousInput: input,
    };
  },
};

module.exports = { agentExecutors };
