import chalk from 'chalk';
import { parseDocument } from './documentParser.js';
import { extractWorkItems } from './llmExtractor.js';
import { buildExecutionPlan } from './executionPlanner.js';
import { AdoMcpClient } from './mcpClient.js';

/**
 * Main agent orchestrator.
 * Coordinates the full pipeline: parse → extract → plan → execute.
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

    const documentText = await parseDocument(documentPath);

    // ─── Step 2: Extract Work Items via Gemini ────────────────────────
    console.log(chalk.bold.white('\n═══════════════════════════════════════════════'));
    console.log(chalk.bold.white('  🤖 STEP 2: Extracting Work Items (Gemini)'));
    console.log(chalk.bold.white('═══════════════════════════════════════════════\n'));

    const { workItems, repositories, pipelines, testPlans } = await extractWorkItems(documentText);

    // ─── Step 3: Build Execution Plan ─────────────────────────────────
    console.log(chalk.bold.white('\n═══════════════════════════════════════════════'));
    console.log(chalk.bold.white('  📋 STEP 3: Building Execution Plan'));
    console.log(chalk.bold.white('═══════════════════════════════════════════════\n'));

    const { createOps, linkOps } = buildExecutionPlan(workItems);

    // ─── Step 4: Connect to Azure DevOps MCP ──────────────────────────
    console.log(chalk.bold.white('\n═══════════════════════════════════════════════'));
    console.log(chalk.bold.white('  🔌 STEP 4: Connecting to Azure DevOps'));
    console.log(chalk.bold.white('═══════════════════════════════════════════════\n'));

    await mcpClient.connect();

    // ─── Step 4.5: Create Other Artifacts ────────────────────────────
    console.log(chalk.bold.white('\n═══════════════════════════════════════════════'));
    console.log(chalk.bold.white('  📦 STEP 4.5: Creating Additional Artifacts'));
    console.log(chalk.bold.white('═══════════════════════════════════════════════\n'));

    let artifactsCreated = 0;
    // Map of repo name → GUID so pipelines can reference repos by ID
    const repoIdMap = new Map();

    for (const repo of repositories) {
      console.log(chalk.white(`   Creating 📦 [Repository] "${repo.name}"...`));
      const repoId = await mcpClient.createRepository(project, repo.name);
      if (repoId) {
        repoIdMap.set(repo.name, repoId);
      }
      artifactsCreated++;
    }

    for (const pipe of pipelines) {
      console.log(chalk.white(`   Creating 🚀 [Pipeline] "${pipe.name}"...`));
      const repoGuid = repoIdMap.get(pipe.repositoryName) || null;
      await mcpClient.createPipeline(project, pipe.name, pipe.folder, pipe.yamlPath, pipe.repositoryName, repoGuid);
      artifactsCreated++;
    }

    for (const tp of testPlans) {
      console.log(chalk.white(`   Creating 🧪 [Test Plan] "${tp.name}"...`));
      await mcpClient.createTestPlan(project, tp.name, tp.description, tp.iteration, tp.areaPath);
      artifactsCreated++;
    }

    if (artifactsCreated === 0) {
      console.log(chalk.dim('   No additional artifacts found in document.'));
    } else {
      console.log(chalk.green(`   ✅ Triggered creation of ${artifactsCreated} artifacts.`));
    }

    // ─── Step 5: Execute — Create Work Items ──────────────────────────
    console.log(chalk.bold.white('\n═══════════════════════════════════════════════'));
    console.log(chalk.bold.white('  🚀 STEP 5: Creating Work Items in Azure DevOps'));
    console.log(chalk.bold.white('═══════════════════════════════════════════════\n'));

    // Map tempId → real Azure DevOps work item ID
    const idMap = new Map();
    let successCount = 0;
    let failCount = 0;

    for (const op of createOps) {
      try {
        const icon = getIconByType(op.type);
        console.log(
          chalk.white(`   ${op.order}/${createOps.length} Creating ${icon} [${op.type}] "${op.title}"...`)
        );

        const realId = await mcpClient.createWorkItem(project, op.type, op.fields);
        idMap.set(op.tempId, realId);
        successCount++;

        console.log(chalk.green(`   ✅ Created #${realId}: ${op.title}`));
      } catch (err) {
        failCount++;
        console.log(chalk.red(`   ❌ Failed to create "${op.title}": ${err.message}`));
      }
    }

    console.log(
      chalk.bold.green(`\n   📊 Created: ${successCount}/${createOps.length} work items`) +
      (failCount > 0 ? chalk.bold.red(` (${failCount} failed)`) : '')
    );

    // ─── Step 6: Execute — Set Parent-Child Links ─────────────────────
    if (linkOps.length > 0) {
      console.log(chalk.bold.white('\n═══════════════════════════════════════════════'));
      console.log(chalk.bold.white('  🔗 STEP 6: Setting Parent-Child Relationships'));
      console.log(chalk.bold.white('═══════════════════════════════════════════════\n'));

      // Group children by parent for batch linking
      const parentChildMap = new Map();

      for (const linkOp of linkOps) {
        const parentRealId = idMap.get(linkOp.parentTempId);
        const childRealId = idMap.get(linkOp.childTempId);

        if (!parentRealId || !childRealId) {
          console.log(
            chalk.yellow(`   ⚠️  Skipping link: ${linkOp.childTitle} → ${linkOp.parentTitle} (missing IDs)`)
          );
          continue;
        }

        if (!parentChildMap.has(parentRealId)) {
          parentChildMap.set(parentRealId, {
            parentTitle: linkOp.parentTitle,
            children: [],
          });
        }
        parentChildMap.get(parentRealId).children.push({
          id: childRealId,
          title: linkOp.childTitle,
        });
      }

      // Execute parent-child links
      let linkSuccess = 0;
      for (const [parentId, { parentTitle, children }] of parentChildMap) {
        try {
          const childIds = children.map(c => c.id);
          const childNames = children.map(c => `#${c.id}`).join(', ');
          console.log(chalk.white(`   🔗 Linking ${childNames} → parent #${parentId} (${parentTitle})`));

          await mcpClient.linkParentChild(project, parentId, childIds);
          linkSuccess += children.length;

          console.log(chalk.green(`   ✅ Linked ${children.length} children to #${parentId}`));
        } catch (err) {
          console.log(chalk.red(`   ❌ Failed to link children to #${parentId}: ${err.message}`));
        }
      }

      console.log(chalk.bold.green(`\n   📊 Linked: ${linkSuccess}/${linkOps.length} relationships`));
    }

    // ─── Complete ─────────────────────────────────────────────────────
    const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
    console.log(chalk.bold.white('\n═══════════════════════════════════════════════'));
    console.log(chalk.bold.green(`  ✅ COMPLETE — ${successCount} work items created in ${elapsed}s`));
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

function getIconByType(type) {
  const icons = {
    'Epic': '🏔️',
    'Feature': '⭐',
    'User Story': '📖',
    'Task': '✏️',
    'Bug': '🐛',
    'Test Case': '🧪',
  };
  return icons[type] || '📌';
}
