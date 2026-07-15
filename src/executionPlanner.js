import chalk from 'chalk';

/**
 * Work item type hierarchy order (top-down).
 * Items at lower indices are created first.
 */
const TYPE_ORDER = {
  'Epic': 0,
  'Feature': 1,
  'User Story': 2,
  'Task': 3,
  'Bug': 3,
  'Test Case': 3,
};

/**
 * Builds a topologically sorted execution plan from extracted work items.
 * Ensures parents are always created before their children.
 *
 * @param {Array} workItems - Array of work item objects from the LLM extractor
 * @returns {{ createOps: Array, linkOps: Array }} Ordered execution plan
 */
export function buildExecutionPlan(workItems) {
  console.log(chalk.blue('📋 Building execution plan...'));

  // Build a lookup map
  const itemMap = new Map();
  workItems.forEach(wi => itemMap.set(wi.tempId, wi));

  // Build adjacency list (parent → children)
  const children = new Map();
  const roots = [];

  workItems.forEach(wi => {
    if (wi.parentTempId && itemMap.has(wi.parentTempId)) {
      if (!children.has(wi.parentTempId)) {
        children.set(wi.parentTempId, []);
      }
      children.get(wi.parentTempId).push(wi.tempId);
    } else {
      roots.push(wi.tempId);
    }
  });

  // Topological sort via BFS (level-order traversal from roots)
  // This guarantees parents appear before children
  const sorted = [];
  const visited = new Set();
  const queue = [...roots];

  // Sort roots by type order first
  queue.sort((a, b) => {
    const typeA = TYPE_ORDER[itemMap.get(a)?.type] ?? 99;
    const typeB = TYPE_ORDER[itemMap.get(b)?.type] ?? 99;
    return typeA - typeB;
  });

  while (queue.length > 0) {
    const current = queue.shift();
    if (visited.has(current)) continue;
    visited.add(current);
    sorted.push(current);

    // Add children to queue, sorted by type order
    const kids = children.get(current) || [];
    kids.sort((a, b) => {
      const typeA = TYPE_ORDER[itemMap.get(a)?.type] ?? 99;
      const typeB = TYPE_ORDER[itemMap.get(b)?.type] ?? 99;
      return typeA - typeB;
    });
    queue.push(...kids);
  }

  // Handle any orphaned items not reached by BFS
  workItems.forEach(wi => {
    if (!visited.has(wi.tempId)) {
      console.log(chalk.yellow(`⚠️  Orphaned work item: ${wi.tempId} (${wi.title}) — adding to plan`));
      sorted.push(wi.tempId);
    }
  });

  // Build creation operations
  const createOps = sorted.map((tempId, index) => {
    const wi = itemMap.get(tempId);
    return {
      order: index + 1,
      operation: 'create',
      tempId: wi.tempId,
      type: wi.type,
      title: wi.title,
      fields: buildFields(wi),
      parentTempId: wi.parentTempId,
    };
  });

  // Build link operations (parent-child relationships)
  // These run after all items are created, since we need real IDs
  const linkOps = [];
  workItems.forEach(wi => {
    if (wi.parentTempId && itemMap.has(wi.parentTempId)) {
      linkOps.push({
        operation: 'link',
        childTempId: wi.tempId,
        parentTempId: wi.parentTempId,
        childTitle: wi.title,
        parentTitle: itemMap.get(wi.parentTempId).title,
      });
    }
  });

  console.log(chalk.green(`✅ Execution plan built: ${createOps.length} items to create, ${linkOps.length} links to set`));
  logExecutionPlan(createOps);

  return { createOps, linkOps };
}

/**
 * Builds the Azure DevOps fields object for a work item.
 */
function buildFields(wi) {
  const fields = {
    'System.Title': wi.title,
    'System.Description': wi.description || '',
    'Microsoft.VSTS.Common.Priority': wi.priority || 3,
  };

  // State
  if (wi.state && wi.state !== 'New') {
    fields['System.State'] = wi.state;
  }

  // Acceptance Criteria (for User Stories and Features)
  if (wi.acceptanceCriteria && ['User Story', 'Feature'].includes(wi.type)) {
    fields['Microsoft.VSTS.Common.AcceptanceCriteria'] = wi.acceptanceCriteria;
  }

  // Story Points (for User Stories)
  if (wi.storyPoints && wi.type === 'User Story') {
    fields['Microsoft.VSTS.Scheduling.StoryPoints'] = wi.storyPoints;
  }

  // Effort (for Features and Epics)
  if (wi.storyPoints && ['Feature', 'Epic'].includes(wi.type)) {
    fields['Microsoft.VSTS.Scheduling.Effort'] = wi.storyPoints;
  }

  // Assigned To
  if (wi.assignedTo) {
    fields['System.AssignedTo'] = wi.assignedTo;
  }

  // Tags (semicolon-separated)
  if (wi.tags && wi.tags.length > 0) {
    fields['System.Tags'] = wi.tags.join('; ');
  }

  return fields;
}

/**
 * Logs the execution plan in a readable format.
 */
function logExecutionPlan(createOps) {
  console.log(chalk.cyan('\n🗂️  Execution Order:'));
  createOps.forEach(op => {
    const indent = getIndentByType(op.type);
    const icon = getIconByType(op.type);
    const parent = op.parentTempId ? chalk.dim(` ← parent: ${op.parentTempId}`) : '';
    console.log(chalk.cyan(`   ${op.order}. ${indent}${icon} [${op.type}] ${op.title}${parent}`));
  });
  console.log('');
}

function getIndentByType(type) {
  const indents = {
    'Epic': '',
    'Feature': '  ',
    'User Story': '    ',
    'Task': '      ',
    'Bug': '      ',
    'Test Case': '      ',
  };
  return indents[type] || '';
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
