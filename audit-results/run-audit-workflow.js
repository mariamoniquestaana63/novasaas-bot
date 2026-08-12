#!/usr/bin/env node
/**
 * Route Authentication Audit Workflow Runner
 * Orchestrates multi-phase audit with independent verification
 */

const fs = require('fs');
const path = require('path');

// Configuration
const CONFIG = {
  projectRoot: '/home/user/novasaas-bot',
  maxFilesToAudit: 20,
  routes: {
    'server.js': [
      { route: '/api/chat', method: 'POST' },
      { route: '/api/leads', method: 'POST' },
      { route: '/api/leads', method: 'GET' },
    ],
    'backend/src/index.js': [
      { route: '/api/stripe/webhook', method: 'POST' },
      { route: '/api/health', method: 'GET' },
      { route: '/api/checkout', method: 'POST' },
      { route: '/api/portal', method: 'POST' },
      { route: '/api/subscription', method: 'GET' },
      { route: '/api/waitlist', method: 'POST' },
      { route: '/api/admin/stats', method: 'GET' },
    ],
  },
};

/**
 * Phase 1: Direct Code Analysis (Independent Verification)
 * Without waiting for agents, verify findings immediately
 */
function verifyAuthDirectly(filePath, routeDefs) {
  const findings = [];
  const content = fs.readFileSync(filePath, 'utf8');
  const lines = content.split('\n');

  for (const { route, method } of routeDefs) {
    const finding = analyzeRoute(content, lines, route, method, filePath);
    findings.push(finding);
  }

  return findings;
}

/**
 * Analyze individual route for auth checks
 */
function analyzeRoute(content, lines, route, method, filePath) {
  const methodLower = method.toLowerCase();
  const routeEscaped = route.replace(/\//g, '\\/');

  // Find the route definition
  const routeRegex = new RegExp(
    `app\\.${methodLower}\\s*\\(\\s*['"](${routeEscaped})['"\\s,]`,
    'i'
  );

  const match = content.match(routeRegex);
  if (!match) {
    return {
      file: filePath,
      route,
      method,
      found: false,
      status: 'NOT_FOUND',
      issues: [`Route definition not found`],
    };
  }

  const routeStart = content.indexOf(match[0]);
  const lineNum = content.substring(0, routeStart).split('\n').length;

  // Extract handler code (simplified - next 800 chars or until next route)
  const nextRouteIdx = content.indexOf('app.', routeStart + 1);
  const endIdx = nextRouteIdx > 0 ? nextRouteIdx : routeStart + 1200;
  const handlerCode = content.substring(routeStart, endIdx);

  // Check for authentication patterns
  const authPatterns = {
    requireAuth: /requireAuth/i,
    middleware: /(app\.use.*auth|.*\.use.*auth)/i,
    getUser: /getUser\(/,
    jwtVerify: /jwt\.verify/,
    headers: /req\.headers\.authorization/,
    passport: /passport/i,
    webhook: /stripe\.webhooks|webhook|signature/i,
  };

  const matchedPatterns = {};
  const issues = [];
  let hasAuth = false;
  let isWebhook = false;

  for (const [name, pattern] of Object.entries(authPatterns)) {
    if (pattern.test(handlerCode)) {
      matchedPatterns[name] = true;
      if (name !== 'webhook') hasAuth = true;
      if (name === 'webhook') isWebhook = true;
    }
  }

  // Public endpoints that don't need auth
  const publicEndpoints = ['/api/health', '/api/waitlist', '/api/stripe/webhook'];
  const isPublic = publicEndpoints.includes(route);

  // Risk assessment
  let riskLevel = 'LOW';
  if (!hasAuth && !isWebhook && !isPublic && route.includes('admin')) {
    riskLevel = 'CRITICAL';
    issues.push(`Admin endpoint missing authentication`);
  } else if (!hasAuth && !isWebhook && !isPublic) {
    riskLevel = 'HIGH';
    issues.push(`Route missing authentication check`);
  }

  // Admin role check
  const hasRoleCheck = /ADMIN_EMAIL|admin|role|permission/i.test(handlerCode);

  return {
    file: path.relative(CONFIG.projectRoot, filePath),
    route,
    method,
    found: true,
    lineNumber: lineNum,
    hasAuth,
    isWebhookVerified: isWebhook,
    isPublicEndpoint: isPublic,
    hasRoleCheck,
    authMechanisms: Object.keys(matchedPatterns),
    riskLevel,
    issues,
    verified: true,
    verificationMethod: 'DIRECT_CODE_ANALYSIS',
  };
}

/**
 * Generate comprehensive report
 */
function generateReport(allFindings) {
  const report = {
    timestamp: new Date().toISOString(),
    summary: {
      totalRoutes: 0,
      byRisk: { CRITICAL: 0, HIGH: 0, MEDIUM: 0, LOW: 0 },
      authPresent: 0,
      authMissing: 0,
      webhookVerified: 0,
      publicEndpoints: 0,
    },
    findings: allFindings,
    riskSummary: {},
  };

  // Aggregate statistics
  for (const finding of allFindings) {
    report.summary.totalRoutes++;

    if (finding.riskLevel) {
      report.summary.byRisk[finding.riskLevel]++;
    }

    if (finding.hasAuth) {
      report.summary.authPresent++;
    } else if (!finding.isWebhookVerified && !finding.isPublicEndpoint) {
      report.summary.authMissing++;
    }

    if (finding.isWebhookVerified) {
      report.summary.webhookVerified++;
    }

    if (finding.isPublicEndpoint) {
      report.summary.publicEndpoints++;
    }

    // Group by file
    const file = finding.file;
    if (!report.riskSummary[file]) {
      report.riskSummary[file] = [];
    }
    report.riskSummary[file].push(finding);
  }

  return report;
}

/**
 * Main workflow
 */
function runAudit() {
  console.log('🔍 Starting Route Authentication Audit Workflow\n');
  console.log('Phase 1: Direct Code Analysis & Verification');
  console.log('─'.repeat(60));

  const allFindings = [];

  for (const [fileName, routes] of Object.entries(CONFIG.routes)) {
    const filePath = path.join(CONFIG.projectRoot, fileName);

    if (!fs.existsSync(filePath)) {
      console.log(`⚠️  ${fileName}: NOT FOUND`);
      continue;
    }

    console.log(`\n📄 Analyzing: ${fileName}`);
    console.log(`   Routes: ${routes.length}`);

    const findings = verifyAuthDirectly(filePath, routes);
    allFindings.push(...findings);

    // Display findings for this file
    for (const finding of findings) {
      const icon = finding.riskLevel === 'CRITICAL' ? '🚨' :
                   finding.riskLevel === 'HIGH' ? '⚠️' :
                   finding.riskLevel === 'MEDIUM' ? '⚡' : '✅';

      console.log(`   ${icon} ${finding.method} ${finding.route}`);
      if (finding.hasAuth) {
        console.log(`      └─ Auth: ${finding.authMechanisms.join(', ')}`);
      }
      if (finding.issues.length > 0) {
        for (const issue of finding.issues) {
          console.log(`      └─ Issue: ${issue}`);
        }
      }
    }
  }

  console.log('\n\nPhase 2: Comprehensive Report Generation');
  console.log('─'.repeat(60));

  const report = generateReport(allFindings);

  // Display summary
  console.log('\n📊 Audit Summary:');
  console.log(`   Total Routes: ${report.summary.totalRoutes}`);
  console.log(`   Auth Present: ${report.summary.authPresent}`);
  console.log(`   Auth Missing: ${report.summary.authMissing}`);
  console.log(`   Webhook Verified: ${report.summary.webhookVerified}`);
  console.log(`   Public Endpoints: ${report.summary.publicEndpoints}`);
  console.log(`\n   Risk Breakdown:`);
  console.log(`      🚨 CRITICAL: ${report.summary.byRisk.CRITICAL}`);
  console.log(`      ⚠️  HIGH: ${report.summary.byRisk.HIGH}`);
  console.log(`      ⚡ MEDIUM: ${report.summary.byRisk.MEDIUM}`);
  console.log(`      ✅ LOW: ${report.summary.byRisk.LOW}`);

  // Save detailed report
  const reportPath = '/tmp/claude-0/-home-user-novasaas-bot/1c7250a3-f279-5ff3-95c0-aa3c77cb4c27/scratchpad/audit-report.json';
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));
  console.log(`\n✅ Detailed report saved to: audit-report.json`);

  return report;
}

// Execute workflow
if (require.main === module) {
  runAudit();
}

module.exports = { verifyAuthDirectly, generateReport, runAudit };
