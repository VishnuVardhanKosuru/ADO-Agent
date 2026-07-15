import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import chalk from 'chalk';
import config from './config.js';

/**
 * MCP Client for Azure DevOps.
 * Connects to the local @azure-devops/mcp server via stdio transport
 * and provides methods to create/update work items.
 */
export class AdoMcpClient {
  constructor() {
    this.client = null;
    this.transport = null;
    this.availableTools = [];
  }

  /**
   * Connect to the Azure DevOps MCP server.
   * Spawns the server as a child process via npx.
   */
  async connect() {
    console.log(chalk.blue('🔌 Connecting to Azure DevOps MCP server...'));

    this.transport = new StdioClientTransport({
      command: config.npxCommand,
      args: ['-y', '@azure-devops/mcp', config.organization, '--authentication', 'pat'],
      env: {
        ...process.env,
        PERSONAL_ACCESS_TOKEN: config.pat,
      },
    });

    this.client = new Client(
      { name: 'ado-agent', version: '1.0.0' },
      { capabilities: {} }
    );

    await this.client.connect(this.transport);

    // Discover available tools
    const toolsResult = await this.client.listTools();
    this.availableTools = toolsResult.tools || [];
    console.log(chalk.green(`✅ Connected to MCP server (${this.availableTools.length} tools available)`));

    // Log available work item tools
    const witTools = this.availableTools
      .filter(t => t.name.includes('wit') || t.name.includes('work'))
      .map(t => t.name);
    if (witTools.length > 0) {
      console.log(chalk.dim(`   Work item tools: ${witTools.join(', ')}`));
    }
  }

  /**
   * Call an MCP tool by name with arguments.
   * Includes retry logic for transient failures.
   *
   * @param {string} toolName - Name of the MCP tool to call
   * @param {Object} args - Arguments for the tool
   * @param {number} retries - Number of retry attempts
   * @returns {Promise<Object>} Tool call result
   */
  async callTool(toolName, args, retries = 3) {
    for (let attempt = 1; attempt <= retries; attempt++) {
      try {
        const result = await this.client.callTool({
          name: toolName,
          arguments: args,
        });

        // Check for error in result content
        if (result.isError) {
          throw new Error(`MCP tool error: ${JSON.stringify(result.content)}`);
        }

        return result;
      } catch (err) {
        if (attempt < retries) {
          console.log(
            chalk.yellow(`⚠️  Tool call "${toolName}" failed (attempt ${attempt}/${retries}): ${err.message}`)
          );
          // Exponential backoff: 1s, 2s, 4s
          await new Promise(resolve => setTimeout(resolve, 1000 * Math.pow(2, attempt - 1)));
        } else {
          throw new Error(`MCP tool "${toolName}" failed after ${retries} attempts: ${err.message}`);
        }
      }
    }
  }

  /**
   * Create a work item in Azure DevOps.
   *
   * The MCP tool `wit_create_work_item` expects:
   *   - workItemType: string (e.g., "Epic", "User Story", "Task", "Bug")
   *   - fields: array of { name, value, format? } objects
   *   - project: string (optional)
   *
   * @param {string} project - Project name
   * @param {string} workItemType - Type of work item
   * @param {Object} fieldsObj - Field name-value pairs (key: ADO field ref name, value: field value)
   * @returns {Promise<number>} Created work item ID
   */
  async createWorkItem(project, workItemType, fieldsObj) {
    const formatFields = (fObj) => {
      const fields = [];
      for (const [name, value] of Object.entries(fObj)) {
        if (value === undefined || value === null || value === '') continue;
        const field = { name, value: String(value) };
        if (['System.Description', 'Microsoft.VSTS.Common.AcceptanceCriteria', 'Microsoft.VSTS.TCM.ReproSteps'].includes(name)) {
          field.format = 'Html';
        }
        fields.push(field);
      }
      return fields;
    };

    let currentType = workItemType;
    let currentFieldsObj = { ...fieldsObj };
    let lastErr;

    // Retry loop for intelligent fallbacks
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const fields = formatFields(currentFieldsObj);
        
        // Call tool with retries=1 so we control the fallback loop
        const result = await this.callTool('wit_create_work_item', {
          project: project,
          workItemType: currentType,
          fields: fields,
        }, 1);

        return this.extractWorkItemId(result);
      } catch (err) {
        lastErr = err;
        const errMsg = err.message || '';

        // 1. Handle Unknown Identity error
        if (errMsg.includes('unknown identity') && currentFieldsObj['System.AssignedTo']) {
          console.log(chalk.yellow(`   ⚠️  Identity '${currentFieldsObj['System.AssignedTo']}' not found in ADO. Retrying without assignment.`));
          delete currentFieldsObj['System.AssignedTo'];
          attempt--; // Don't count this against our max retries
          continue;
        }

        // 2. Handle Invalid Work Item Type (Project process template mismatches)
        // e.g. "Work item was not created" usually means Feature/User Story isn't available in a Basic project
        if (errMsg.includes('not created') || errMsg.includes('Work item type')) {
          const typeMap = {
            'Feature': 'Issue',
            'User Story': 'Issue',
            'Product Backlog Item': 'Issue',
            'Bug': 'Task'
          };
          
          if (typeMap[currentType]) {
            console.log(chalk.yellow(`   ⚠️  Type '${currentType}' not allowed in this project. Falling back to '${typeMap[currentType]}'.`));
            currentType = typeMap[currentType];
            attempt--; // Don't count against max retries
            continue;
          }
        }

        // Generic error, wait and retry
        if (attempt < 3) {
          await new Promise(resolve => setTimeout(resolve, 1000 * Math.pow(2, attempt)));
        }
      }
    }

    throw new Error(`Failed to create ${currentType} after 3 attempts. Last error: ${lastErr.message}`);
  }

  /**
   * Link existing work items with parent-child relationships using wit_work_items_link.
   *
   * The MCP tool `wit_work_items_link` expects:
   *   - project: string
   *   - updates: array of { id, linkToId, type, comment? }
   *
   * @param {string} project - Project name
   * @param {number} parentId - Parent work item ID
   * @param {number[]} childIds - Array of child work item IDs
   */
  async linkParentChild(project, parentId, childIds) {
    const updates = childIds.map(childId => ({
      id: childId,
      linkToId: parentId,
      type: 'parent',
    }));

    await this.callTool('wit_work_items_link', {
      project: project,
      updates: updates,
    });
  }

  /**
   * Update an existing work item.
   *
   * The MCP tool `wit_update_work_item` expects:
   *   - id: number
   *   - updates: array of { op, path, value }
   *
   * @param {number} workItemId - Work item ID to update
   * @param {Object} fieldsObj - Fields to update (key: ADO field ref name, value: field value)
   */
  async updateWorkItem(workItemId, fieldsObj) {
    const updates = [];

    for (const [name, value] of Object.entries(fieldsObj)) {
      if (value === undefined || value === null) continue;
      updates.push({
        op: 'add',
        path: `/fields/${name}`,
        value: String(value),
      });
    }

    await this.callTool('wit_update_work_item', {
      id: workItemId,
      updates: updates,
    });
  }

  /**
   * Extract the work item ID from an MCP tool result.
   * Handles various response formats.
   */
  extractWorkItemId(result) {
    if (!result || !result.content) {
      throw new Error('Empty result from create work item');
    }

    // The result content is usually an array of content blocks
    const content = Array.isArray(result.content) ? result.content : [result.content];

    for (const block of content) {
      const text = typeof block === 'string' ? block : (block.text || JSON.stringify(block));

      // Try to parse as JSON and find an ID field
      try {
        const parsed = JSON.parse(text);
        if (parsed.id) return parsed.id;
        if (parsed.workItemId) return parsed.workItemId;
        if (parsed.data?.id) return parsed.data.id;
      } catch {
        // Not JSON, try regex patterns
      }

      // Try regex patterns for work item ID
      const patterns = [
        /Work item #(\d+)/i,
        /work item (\d+)/i,
        /Created.*?#(\d+)/i,
        /id[:\s"]+(\d+)/i,
        /#(\d+)/,
      ];

      for (const pattern of patterns) {
        const match = text.match(pattern);
        if (match && match[1]) {
          const id = parseInt(match[1], 10);
          if (id > 0) return id;
        }
      }
    }

    throw new Error(`Could not extract work item ID from result: ${JSON.stringify(result.content).substring(0, 300)}`);
  }

  /**
   * Disconnect from the MCP server and clean up.
   */
  async disconnect() {
    try {
      if (this.client) {
        await this.client.close();
      }
      console.log(chalk.dim('🔌 Disconnected from MCP server'));
    } catch {
      // Ignore disconnect errors
    }
  }

  /**
   * Creates a pipeline via MCP tool
   */
  async createPipeline(project, name, folder, yamlPath, repositoryName) {
    try {
      const targetRepo = repositoryName || project; // Default to project name if none provided
      await this.callTool('pipelines_create_pipeline', {
        project: project,
        name: name,
        folder: folder || '\\',
        yamlPath: yamlPath || 'azure-pipelines.yml',
        repositoryType: 'AzureReposGit',
        repositoryId: targetRepo,
        repositoryName: targetRepo
      }, 1);
    } catch (err) {
      console.log(chalk.yellow(`   ⚠️  Pipeline creation failed or needs manual config: ${err.message}`));
    }
  }

  /**
   * Creates a test plan via MCP tool
   */
  async createTestPlan(project, name, description, iteration, areaPath) {
    try {
      const args = { project, name };
      if (description) args.description = description;
      if (iteration) args.iteration = iteration;
      if (areaPath) args.areaPath = areaPath;
      
      await this.callTool('testplan_create_test_plan', args, 1);
    } catch (err) {
      console.log(chalk.yellow(`   ⚠️  Test plan creation failed: ${err.message}`));
    }
  }

  /**
   * Creates a repository via REST API (since MCP doesn't support it yet)
   */
  async createRepository(project, name) {
    try {
      // Import config dynamically to avoid circular dependencies
      const { default: config } = await import('./config.js');
      const auth = Buffer.from(`:${config.pat}`).toString('base64');
      const url = `https://dev.azure.com/${config.organization}/${project}/_apis/git/repositories?api-version=7.1`;
      
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Basic ${auth}`
        },
        body: JSON.stringify({
          name: name,
          project: { name: project }
        })
      });

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`HTTP ${response.status}: ${errorText}`);
      }
    } catch (err) {
      console.log(chalk.yellow(`   ⚠️  Repository creation failed: ${err.message}`));
    }
  }
}
