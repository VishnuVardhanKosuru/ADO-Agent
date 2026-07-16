#!/usr/bin/env node

import { resolve } from 'path';
import { existsSync } from 'fs';
import chalk from 'chalk';
import config from './config.js';
import { runAgent } from './agent.js';

/**
 * CLI Entry Point for ADO-Agent.
 *
 * Usage:
 *   node src/index.js <document-path> [--project <name>]
 *
 * Examples:
 *   node src/index.js ./docs/project-plan.md
 *   node src/index.js ./requirements.docx --project MyProject
 *   node src/index.js C:\docs\plan.pdf --project "Web Portal"
 */

// ─── Banner ───────────────────────────────────────────────────────────
console.log(chalk.bold.cyan(`
╔═══════════════════════════════════════════════════════════╗
║                                                           ║
║   🤖  ADO-Agent — AI-Powered Azure DevOps Automation     ║
║                                                           ║
║   Converts project documents into Azure DevOps work       ║
║   items using Gemini AI + Azure DevOps MCP tools.         ║
║                                                           ║
╚═══════════════════════════════════════════════════════════╝
`));

// ─── Parse CLI Arguments ──────────────────────────────────────────────
const args = process.argv.slice(2);

if (args.length === 0 || args.includes('--help') || args.includes('-h')) {
  console.log(chalk.white(`
${chalk.bold('Usage:')}
  node src/index.js <document-path> [options]

${chalk.bold('Arguments:')}
  document-path    Path to the project planning document
                   Supported formats: .docx, .pdf, .md, .txt

${chalk.bold('Options:')}
  --project, -p    Azure DevOps project name (overrides .env)
  --help, -h       Show this help message
  --debug          Enable debug logging

${chalk.bold('Examples:')}
  node src/index.js ./sample-docs/sample-project.md
  node src/index.js ./requirements.docx --project MyProject
  node src/index.js ./plan.pdf -p "Web Portal"

${chalk.bold('Environment Variables (.env):')}
  AZURE_TENANT_ID         Entra ID Tenant ID (optional for local dev)
  AZURE_CLIENT_ID         Entra ID App Client ID (optional for local dev)
  AZURE_CLIENT_SECRET     Entra ID App Secret (optional for local dev)
  PERSONAL_ACCESS_TOKEN   Azure DevOps PAT (optional fallback for REST API)
  GEMINI_API_KEY          Google Gemini API key (required)
  ADO_ORGANIZATION        Azure DevOps organization (required)
  ADO_PROJECT             Default project name (optional)
  GEMINI_MODEL            Gemini model name (default: gemini-2.5-flash)
`));
  process.exit(0);
}

// Extract document path (first non-flag argument)
let documentPath = null;
let project = config.project;

for (let i = 0; i < args.length; i++) {
  const arg = args[i];

  if (arg === '--project' || arg === '-p') {
    project = args[++i];
    if (!project) {
      console.error(chalk.red('❌ --project requires a value'));
      process.exit(1);
    }
  } else if (arg === '--debug') {
    process.env.DEBUG = 'true';
  } else if (!arg.startsWith('-')) {
    documentPath = arg;
  }
}

// ─── Validate Inputs ──────────────────────────────────────────────────
if (!documentPath) {
  console.error(chalk.red('❌ No document path provided. Run with --help for usage.'));
  process.exit(1);
}

const resolvedPath = resolve(documentPath);
if (!existsSync(resolvedPath)) {
  console.error(chalk.red(`❌ File not found: ${resolvedPath}`));
  process.exit(1);
}

if (!project) {
  console.error(chalk.red('❌ No project specified. Use --project <name> or set ADO_PROJECT in .env'));
  process.exit(1);
}

// ─── Display Configuration ───────────────────────────────────────────
let authMode = (config.azureTenantId && config.azureClientId) 
  ? 'Entra ID (Service Principal)' 
  : 'Entra ID (Auto-detect)';

if (config.pat) {
  authMode += ' + PAT (REST API Fallback)';
}

console.log(chalk.dim(`   Organization : ${config.organization}`));
console.log(chalk.dim(`   Project      : ${project}`));
console.log(chalk.dim(`   Document     : ${resolvedPath}`));
console.log(chalk.dim(`   Model        : ${config.geminiModel}`));
console.log(chalk.dim(`   MCP Server   : ${config.mcpServerUrl}`));
console.log(chalk.dim(`   Auth Mode    : ${authMode}`));
console.log('');

// ─── Run Agent ────────────────────────────────────────────────────────
await runAgent(resolvedPath, project);
