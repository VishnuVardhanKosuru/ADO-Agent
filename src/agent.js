import chalk from 'chalk';
import { parseDocument } from './documentParser.js';
import { compressDocument } from './tokenOptimizer.js';
import { extractWorkItems } from './llmExtractor.js';
import { AdoMcpClient } from './mcpClient.js';

import { RepoAgent } from './agents/repoAgent.js';
import { PipelineAgent } from './agents/pipelineAgent.js';
import { TestPlanAgent } from './agents/testPlanAgent.js';
import { WikiAgent } from './agents/wikiAgent.js';
import { BoardAgent } from './agents/boardAgent.js';

/**
 * Main agent orchestrator.
 * Coordinates the full pipeline: parse → optimize → extract → execute via sub-agents.
 *
 * @param {string} documentPath - Path to the project planning document
 * @param {string} project - Azure DevOps project name
 */
export async function runAgent(documentPath, project) {
  const startTime = Date.now();
  const mcpClient = new AdoMcpClient();

  try {
    // ─── Step 1: Parse Document ───────────────────────────────────────
    console.log(chalk.bold.white('\n═══════════════════════════════════════════════'));
    console.log(chalk.bold.white('  📄 STEP 1: Parsing Document'));
    console.log(chalk.bold.white('═══════════════════════════════════════════════\n'));

    let documentText = await parseDocument(documentPath);

    // ─── Step 1.5: Optimize Tokens ─────────────────────────────────────
    console.log(chalk.bold.white('\n═══════════════════════════════════════════════'));
    console.log(chalk.bold.white('  🧠 STEP 1.5: Optimizing Tokens'));
    console.log(chalk.bold.white('═══════════════════════════════════════════════\n'));

    documentText = await compressDocument(documentText);

    // ─── Step 2: Extract Work Items via Gemini ────────────────────────
    console.log(chalk.bold.white('\n═══════════════════════════════════════════════'));
    console.log(chalk.bold.white('  🤖 STEP 2: Extracting Work Items (Gemini)'));
    console.log(chalk.bold.white('═══════════════════════════════════════════════\n'));

    const { workItems, repositories, pipelines, testPlans, wikis } = await extractWorkItems(documentText);

    // ─── Step 3: Connect to Azure DevOps MCP ──────────────────────────
    console.log(chalk.bold.white('\n═══════════════════════════════════════════════'));
    console.log(chalk.bold.white('  🔌 STEP 3: Connecting to Azure DevOps'));
    console.log(chalk.bold.white('═══════════════════════════════════════════════\n'));

    await mcpClient.connect();

    // ─── Step 4: Execute Sub-Agents ────────────────────────────────────
    console.log(chalk.bold.white('\n═══════════════════════════════════════════════'));
    console.log(chalk.bold.white('  📦 STEP 4: Executing Sub-Agents'));
    console.log(chalk.bold.white('═══════════════════════════════════════════════\n'));

    let artifactsCreated = 0;
    const repoIdMap = new Map();

    // Initialize Agents
    const repoAgent = new RepoAgent(mcpClient, project);
    const pipelineAgent = new PipelineAgent(mcpClient, project);
    const testPlanAgent = new TestPlanAgent(mcpClient, project);
    const wikiAgent = new WikiAgent(mcpClient, project);
    const boardAgent = new BoardAgent(mcpClient, project);

    // Repositories must be created before Pipelines
    artifactsCreated += await repoAgent.execute(repositories, repoIdMap);
    artifactsCreated += await pipelineAgent.execute(pipelines, repoIdMap);
    artifactsCreated += await testPlanAgent.execute(testPlans);
    artifactsCreated += await wikiAgent.execute(wikis);

    if (artifactsCreated === 0) {
      console.log(chalk.dim('   No additional artifacts found in document.'));
    } else {
      console.log(chalk.green(`   ✅ Triggered creation of ${artifactsCreated} artifacts via sub-agents.`));
    }

    // Boards / Work Items
    const boardStats = await boardAgent.execute(workItems);

    // ─── Complete ─────────────────────────────────────────────────────
    const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
    console.log(chalk.bold.white('\n═══════════════════════════════════════════════'));
    console.log(chalk.bold.green(`  ✅ COMPLETE — ${boardStats.created} work items created and ${boardStats.linked} linked in ${elapsed}s`));
    console.log(chalk.bold.white('═══════════════════════════════════════════════\n'));

    console.log('Done');

  } catch (err) {
    console.error(chalk.bold.red(`\n❌ Agent failed: ${err.message}\n`));
    if (process.env.DEBUG) {
      console.error(err.stack);
    }
    process.exitCode = 1;
  } finally {
    await mcpClient.disconnect();
  }
}
