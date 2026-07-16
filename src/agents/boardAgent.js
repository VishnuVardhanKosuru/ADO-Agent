import chalk from 'chalk';
import { buildExecutionPlan } from '../executionPlanner.js';

export class BoardAgent {
  constructor(mcpClient, project) {
    this.mcpClient = mcpClient;
    this.project = project;
  }

  /**
   * Executes the creation and linking of work items.
   *
   * @param {Array} workItems - Array of work item objects extracted by Gemini
   * @returns {Promise<Object>} Statistics on created and linked items
   */
  async execute(workItems) {
    if (!workItems || workItems.length === 0) return { created: 0, linked: 0 };

    console.log(chalk.bold.white('\n═══════════════════════════════════════════════'));
    console.log(chalk.bold.white('  📋 STEP 3.5: Building Execution Plan for Boards'));
    console.log(chalk.bold.white('═══════════════════════════════════════════════\n'));

    const { createOps, linkOps } = buildExecutionPlan(workItems);

    console.log(chalk.bold.white('\n═══════════════════════════════════════════════'));
    console.log(chalk.bold.white('  🚀 STEP 5: Creating Work Items in Azure DevOps'));
    console.log(chalk.bold.white('═══════════════════════════════════════════════\n'));

    // Map tempId → real Azure DevOps work item ID
    const idMap = new Map();
    let successCount = 0;
    let failCount = 0;

    for (const op of createOps) {
      try {
        const icon = this._getIconByType(op.type);
        console.log(
          chalk.white(`   ${op.order}/${createOps.length} Creating ${icon} [${op.type}] "${op.title}"...`)
        );

        const realId = await this.mcpClient.createWorkItem(this.project, op.type, op.fields);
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

    let linkSuccess = 0;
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
      for (const [parentId, { parentTitle, children }] of parentChildMap) {
        try {
          const childIds = children.map(c => c.id);
          const childNames = children.map(c => `#${c.id}`).join(', ');
          console.log(chalk.white(`   🔗 Linking ${childNames} → parent #${parentId} (${parentTitle})`));

          await this.mcpClient.linkParentChild(this.project, parentId, childIds);
          linkSuccess += children.length;

          console.log(chalk.green(`   ✅ Linked ${children.length} children to #${parentId}`));
        } catch (err) {
          console.log(chalk.red(`   ❌ Failed to link children to #${parentId}: ${err.message}`));
        }
      }

      console.log(chalk.bold.green(`\n   📊 Linked: ${linkSuccess}/${linkOps.length} relationships`));
    }

    return { created: successCount, linked: linkSuccess };
  }

  _getIconByType(type) {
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
}
