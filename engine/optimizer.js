/* ──────────────────────────────────────────────
   AI Workflow Optimizer
   Analyzes execution history to recommend
   performance improvements such as reordering,
   parallelization, and redundancy elimination.
   ────────────────────────────────────────────── */

const Execution = require('../models/Execution');

/**
 * Analyze a workflow's execution history and suggest optimizations.
 */
async function analyzeWorkflowPerformance(workflow) {
  // Fetch recent executions for this workflow
  const executions = await Execution.find({ workflowId: workflow._id })
    .sort({ startedAt: -1 })
    .limit(20)
    .lean();

  if (executions.length === 0) {
    return {
      workflowId: workflow._id,
      workflowName: workflow.name,
      executionCount: 0,
      suggestions: [],
      summary: 'No execution data available yet. Run the workflow a few times to get optimization suggestions.',
    };
  }

  const suggestions = [];

  // ── 1. Node reordering for faster execution ──
  const reorderSuggestion = analyzeNodeOrder(workflow, executions);
  if (reorderSuggestion) suggestions.push(reorderSuggestion);

  // ── 2. Bottleneck detection ──
  const bottlenecks = detectBottlenecks(workflow, executions);
  if (bottlenecks) suggestions.push(bottlenecks);

  // ── 3. Failure pattern analysis ──
  const failurePatterns = analyzeFailurePatterns(executions);
  if (failurePatterns) suggestions.push(failurePatterns);

  // ── 4. Parallelization opportunities ──
  const parallelOps = detectParallelizationOpportunities(workflow);
  if (parallelOps) suggestions.push(parallelOps);

  // ── 5. Redundancy detection ──
  const redundancies = detectRedundancies(workflow);
  if (redundancies) suggestions.push(redundancies);

  // ── 6. Delay optimization ──
  const delayOpt = analyzeDelays(workflow, executions);
  if (delayOpt) suggestions.push(delayOpt);

  // ── Calculate overall metrics ──
  const avgDuration = Math.round(
    executions.reduce((sum, e) => sum + (e.duration || 0), 0) / executions.length
  );
  const successRate = Math.round(
    (executions.filter((e) => e.status === 'completed').length / executions.length) * 100
  );
  const estimatedSavings = suggestions.reduce(
    (sum, s) => sum + (s.estimatedImpact?.timeSavedMs || 0), 0
  );
  const estimatedImprovement = avgDuration > 0
    ? Math.min(Math.round((estimatedSavings / avgDuration) * 100), 60)
    : 0;

  return {
    workflowId: workflow._id,
    workflowName: workflow.name,
    executionCount: executions.length,
    metrics: {
      avgDuration,
      successRate,
      totalExecutions: executions.length,
      failedExecutions: executions.filter((e) => e.status === 'failed').length,
      estimatedSavings,
      estimatedImprovement,
    },
    suggestions,
    optimizedWorkflow: suggestions.length > 0
      ? generateOptimizedWorkflow(workflow, suggestions)
      : null,
    summary: suggestions.length > 0
      ? `Found ${suggestions.length} optimization${suggestions.length > 1 ? 's' : ''} that could improve execution time by ~${estimatedImprovement}%.`
      : 'This workflow is already well optimized!',
  };
}

/**
 * Analyze node ordering and suggest reordering for faster execution.
 */
function analyzeNodeOrder(workflow, executions) {
  const nodes = workflow.nodes || [];
  const edges = workflow.edges || [];
  if (nodes.length < 3) return null;

  // Calculate average durations per node type from execution history
  const nodeDurations = {};
  for (const exec of executions) {
    for (const step of exec.steps || []) {
      if (!nodeDurations[step.nodeType]) nodeDurations[step.nodeType] = [];
      nodeDurations[step.nodeType].push(step.duration || 0);
    }
  }

  const avgDurations = {};
  for (const [type, durations] of Object.entries(nodeDurations)) {
    avgDurations[type] = Math.round(
      durations.reduce((a, b) => a + b, 0) / durations.length
    );
  }

  // Find independent action nodes that could be reordered
  // Heavy actions (httpRequest, sendEmail) should be deferred after lightweight ones
  const heavyTypes = ['httpRequest', 'sendEmail', 'updateSpreadsheet', 'delay'];
  const lightTypes = ['transformData', 'logOutput', 'filter'];

  const adj = {};
  edges.forEach((e) => {
    if (!adj[e.source]) adj[e.source] = [];
    adj[e.source].push(e.target);
  });

  // Find linear chains where a heavy node precedes a light node
  const reorderCandidates = [];
  for (const node of nodes) {
    const children = adj[node.id] || [];
    if (children.length !== 1) continue;

    const child = nodes.find((n) => n.id === children[0]);
    if (!child) continue;

    const nodeType = node.data?.nodeType;
    const childType = child.data?.nodeType;

    if (heavyTypes.includes(nodeType) && lightTypes.includes(childType)) {
      const nodeDuration = avgDurations[nodeType] || 300;
      const childDuration = avgDurations[childType] || 50;

      if (nodeDuration > childDuration * 2) {
        reorderCandidates.push({
          heavy: { id: node.id, type: nodeType, label: node.data?.label, avgMs: nodeDuration },
          light: { id: child.id, type: childType, label: child.data?.label, avgMs: childDuration },
        });
      }
    }
  }

  if (reorderCandidates.length === 0) return null;

  const totalSaved = reorderCandidates.reduce(
    (sum, c) => sum + Math.round((c.heavy.avgMs - c.light.avgMs) * 0.3), 0
  );

  return {
    type: 'reorder_nodes',
    severity: 'medium',
    title: 'Optimize Node Execution Order',
    description: `Move lightweight operations before heavier ones to reduce total execution time.`,
    details: reorderCandidates.map((c) =>
      `Move "${c.light.label}" (${c.light.avgMs}ms) before "${c.heavy.label}" (${c.heavy.avgMs}ms)`
    ),
    estimatedImpact: {
      timeSavedMs: totalSaved,
      percentImprovement: 15,
    },
    currentOrder: reorderCandidates.map((c) => `${c.heavy.label} → ${c.light.label}`),
    suggestedOrder: reorderCandidates.map((c) => `${c.light.label} → ${c.heavy.label}`),
  };
}

/**
 * Detect which nodes are bottlenecks.
 */
function detectBottlenecks(workflow, executions) {
  const stepStats = {};

  for (const exec of executions) {
    for (const step of exec.steps || []) {
      if (!stepStats[step.nodeId]) {
        stepStats[step.nodeId] = { name: step.nodeName, type: step.nodeType, durations: [], failures: 0 };
      }
      stepStats[step.nodeId].durations.push(step.duration || 0);
      if (step.status === 'failed') stepStats[step.nodeId].failures++;
    }
  }

  const avgTotalDuration = executions.reduce((s, e) => s + (e.duration || 0), 0) / executions.length;
  const bottlenecks = [];

  for (const [nodeId, stats] of Object.entries(stepStats)) {
    const avgDuration = stats.durations.reduce((a, b) => a + b, 0) / stats.durations.length;
    const percentOfTotal = avgTotalDuration > 0 ? (avgDuration / avgTotalDuration) * 100 : 0;

    if (percentOfTotal > 40 || avgDuration > 500) {
      bottlenecks.push({
        nodeId,
        name: stats.name,
        type: stats.type,
        avgDuration: Math.round(avgDuration),
        percentOfTotal: Math.round(percentOfTotal),
        failureRate: Math.round((stats.failures / stats.durations.length) * 100),
      });
    }
  }

  if (bottlenecks.length === 0) return null;

  return {
    type: 'bottleneck',
    severity: 'high',
    title: 'Performance Bottlenecks Detected',
    description: `${bottlenecks.length} node(s) consume a disproportionate amount of execution time.`,
    details: bottlenecks.map((b) =>
      `"${b.name}" takes ${b.avgDuration}ms (${b.percentOfTotal}% of total)${b.failureRate > 0 ? ` – ${b.failureRate}% failure rate` : ''}`
    ),
    bottlenecks,
    estimatedImpact: {
      timeSavedMs: Math.round(bottlenecks.reduce((s, b) => s + b.avgDuration * 0.2, 0)),
      percentImprovement: 20,
    },
  };
}

/**
 * Analyze failure patterns across executions.
 */
function analyzeFailurePatterns(executions) {
  const failedExecs = executions.filter((e) => e.status === 'failed');
  if (failedExecs.length < 2) return null;

  const failureCounts = {};
  for (const exec of failedExecs) {
    const failedSteps = (exec.steps || []).filter((s) => s.status === 'failed');
    for (const step of failedSteps) {
      const key = step.nodeType;
      if (!failureCounts[key]) failureCounts[key] = { count: 0, errors: [], names: new Set() };
      failureCounts[key].count++;
      failureCounts[key].names.add(step.nodeName);
      if (step.error) failureCounts[key].errors.push(step.error);
    }
  }

  const patterns = Object.entries(failureCounts)
    .filter(([, stats]) => stats.count >= 2)
    .map(([type, stats]) => ({
      nodeType: type,
      failureCount: stats.count,
      nodeNames: [...stats.names],
      commonErrors: [...new Set(stats.errors)].slice(0, 3),
    }));

  if (patterns.length === 0) return null;

  const failureRate = Math.round((failedExecs.length / executions.length) * 100);

  return {
    type: 'failure_pattern',
    severity: failureRate > 50 ? 'critical' : 'high',
    title: 'Recurring Failure Patterns',
    description: `${failureRate}% of recent executions failed. Patterns detected in ${patterns.length} node type(s).`,
    details: patterns.map((p) =>
      `"${p.nodeType}" failed ${p.failureCount} times: ${p.commonErrors[0] || 'Unknown error'}`
    ),
    patterns,
    estimatedImpact: {
      timeSavedMs: 0,
      percentImprovement: failureRate,
      reliabilityImprovement: `Up to ${failureRate}% fewer failures`,
    },
  };
}

/**
 * Detect nodes that could run in parallel.
 */
function detectParallelizationOpportunities(workflow) {
  const nodes = workflow.nodes || [];
  const edges = workflow.edges || [];

  // Build adjacency
  const adj = {};
  const inDegree = {};
  nodes.forEach((n) => {
    adj[n.id] = [];
    inDegree[n.id] = 0;
  });
  edges.forEach((e) => {
    if (adj[e.source]) adj[e.source].push(e.target);
    if (inDegree[e.target] !== undefined) inDegree[e.target]++;
  });

  // Find nodes that share a parent – they can potentially run in parallel
  const parallelGroups = [];
  for (const node of nodes) {
    const children = adj[node.id] || [];
    if (children.length > 1) {
      const childNodes = children
        .map((id) => nodes.find((n) => n.id === id))
        .filter(Boolean)
        .filter((n) => n.data?.category === 'action');
      
      if (childNodes.length > 1) {
        parallelGroups.push({
          parent: node.data?.label || node.id,
          nodes: childNodes.map((n) => n.data?.label || n.id),
        });
      }
    }
  }

  if (parallelGroups.length === 0) return null;

  return {
    type: 'parallelization',
    severity: 'low',
    title: 'Parallelization Opportunities',
    description: `${parallelGroups.length} group(s) of actions could run simultaneously.`,
    details: parallelGroups.map((g) =>
      `After "${g.parent}": ${g.nodes.join(', ')} can run in parallel`
    ),
    parallelGroups,
    estimatedImpact: {
      timeSavedMs: parallelGroups.length * 200,
      percentImprovement: 10,
    },
  };
}

/**
 * Detect redundant nodes.
 */
function detectRedundancies(workflow) {
  const nodes = workflow.nodes || [];
  
  // Check for duplicate node types with same config
  const seen = {};
  const duplicates = [];
  for (const node of nodes) {
    const configHash = JSON.stringify({
      type: node.data?.nodeType,
      config: node.data?.config,
    });
    if (seen[configHash]) {
      duplicates.push({
        original: seen[configHash].data?.label,
        duplicate: node.data?.label,
        nodeType: node.data?.nodeType,
      });
    } else {
      seen[configHash] = node;
    }
  }

  // Check for back-to-back log nodes
  const edges = workflow.edges || [];
  for (const edge of edges) {
    const source = nodes.find((n) => n.id === edge.source);
    const target = nodes.find((n) => n.id === edge.target);
    if (source?.data?.nodeType === 'logOutput' && target?.data?.nodeType === 'logOutput') {
      duplicates.push({
        original: source.data?.label,
        duplicate: target.data?.label,
        nodeType: 'logOutput',
        reason: 'consecutive_logs',
      });
    }
  }

  if (duplicates.length === 0) return null;

  return {
    type: 'redundancy',
    severity: 'low',
    title: 'Redundant Nodes Detected',
    description: `${duplicates.length} node(s) appear to be redundant and can be consolidated.`,
    details: duplicates.map((d) =>
      d.reason === 'consecutive_logs'
        ? `Consecutive log outputs: "${d.original}" and "${d.duplicate}" – combine into one`
        : `"${d.duplicate}" is identical to "${d.original}" – consider removing`
    ),
    duplicates,
    estimatedImpact: {
      timeSavedMs: duplicates.length * 100,
      percentImprovement: 5,
    },
  };
}

/**
 * Analyze delay nodes for optimization opportunities.
 */
function analyzeDelays(workflow, executions) {
  const delayNodes = (workflow.nodes || []).filter(
    (n) => n.data?.nodeType === 'delay'
  );
  if (delayNodes.length === 0) return null;

  const suggestions = [];
  for (const node of delayNodes) {
    const configuredDelay = node.data?.config?.duration || 1000;
    if (configuredDelay > 5000) {
      suggestions.push({
        nodeId: node.id,
        label: node.data?.label,
        currentDelay: configuredDelay,
        suggestedDelay: Math.round(configuredDelay * 0.5),
        reason: 'Delay duration is quite high – consider reducing for faster execution.',
      });
    }
  }

  if (suggestions.length === 0) return null;

  return {
    type: 'delay_optimization',
    severity: 'low',
    title: 'Delay Nodes Can Be Optimized',
    description: `${suggestions.length} delay node(s) could use shorter wait times.`,
    details: suggestions.map((s) =>
      `"${s.label}": reduce from ${s.currentDelay}ms to ${s.suggestedDelay}ms`
    ),
    delaySuggestions: suggestions,
    estimatedImpact: {
      timeSavedMs: suggestions.reduce((sum, s) => sum + (s.currentDelay - s.suggestedDelay), 0),
      percentImprovement: 10,
    },
  };
}

/**
 * Generate an optimized version of the workflow based on suggestions.
 */
function generateOptimizedWorkflow(workflow, suggestions) {
  const optimized = JSON.parse(JSON.stringify(workflow));
  
  // Apply reordering if suggested
  const reorder = suggestions.find((s) => s.type === 'reorder_nodes');
  if (reorder && reorder.suggestedOrder) {
    // For now just flag the optimization – actual reordering would require
    // modifying the edge connections which we track as a suggestion.
    optimized._optimized = true;
    optimized._optimizationNotes = reorder.suggestedOrder;
  }

  return {
    nodes: optimized.nodes,
    edges: optimized.edges,
    name: `${workflow.name} (Optimized)`,
    description: `Optimized version: ${suggestions.map((s) => s.title).join(', ')}`,
  };
}

module.exports = { analyzeWorkflowPerformance };
