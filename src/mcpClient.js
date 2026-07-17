import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import chalk from 'chalk';
import config from './config.js';
import { getAccessToken } from './auth.js';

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
   * Connect to the Remote Azure DevOps MCP server.
   */
  async connect() {
    console.log(chalk.blue(' Connecting to Azure DevOps Remote MCP server...'));

    const token = await getAccessToken(config);
    const mcpUrl = new URL(config.mcpServerUrl);

    this.transport = new StreamableHTTPClientTransport(mcpUrl, {
      requestInit: {
        headers: {
          'Authorization': `Bearer ${token}`
        }
      }
    });

    this.client = new Client(
      { name: 'ado-agent', version: '1.0.0' },
      { capabilities: {} }
    );

    await this.client.connect(this.transport);

    // Discover available tools
    const toolsResult = await this.client.listTools();
    this.availableTools = toolsResult.tools || [];
    console.log(chalk.green(` Connected to MCP server (${this.availableTools.length} tools available)`));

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
        console.log(chalk.magenta(`[MCP] Executing Tool: ${toolName}`));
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
            chalk.yellow(`  Tool call "${toolName}" failed (attempt ${attempt}/${retries}): ${err.message}`)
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
          console.log(chalk.yellow(`     Identity '${currentFieldsObj['System.AssignedTo']}' not found in ADO. Retrying without assignment.`));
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
            console.log(chalk.yellow(`     Type '${currentType}' not allowed in this project. Falling back to '${typeMap[currentType]}'.`));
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
   * Link existing work items with parent-child relationships using wit_work_item_link_write.
   *
   * The MCP tool `wit_work_item_link_write` expects:
   *   - action: 'link'
   *   - project: string
   *   - id: childId
   *   - linkToId: parentId
   *   - linkType: 'parent'
   *
   * @param {string} project - Project name
   * @param {number} parentId - Parent work item ID
   * @param {number[]} childIds - Array of child work item IDs
   */
  async linkParentChild(project, parentId, childIds) {
    for (const childId of childIds) {
      await this.callTool('wit_work_item_link_write', {
        action: 'link',
        project: project,
        id: childId,
        linkToId: parentId,
        linkType: 'parent',
      });
    }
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
      console.log(chalk.dim(' Disconnected from MCP server'));
    } catch {
      // Ignore disconnect errors
    }
  }

  /**
   * Creates a pipeline via MCP tool.
   *
   * @param {string} project - Project name
   * @param {string} name - Pipeline name
   * @param {string} folder - Folder path
   * @param {string} yamlPath - Path to YAML file in the repo
   * @param {string} repositoryName - Name of the repository
   * @param {string} [repositoryId] - GUID of the repository (if already known)
   */
  async createPipeline(project, name, folder, yamlPath, repositoryName, repositoryId) {
    try {
      const targetRepoName = repositoryName || project;
      let repoGuid = repositoryId;

      // If we don't have a GUID, resolve the repo name to its GUID via REST API
      if (!repoGuid) {
        repoGuid = await this.resolveRepositoryId(project, targetRepoName);
      }

      if (!repoGuid) {
        throw new Error(`Could not resolve repository "${targetRepoName}" to a GUID. Ensure the repository exists in the project.`);
      }

      await this.callTool('pipelines_create_pipeline', {
        project: project,
        name: name,
        folder: folder || '\\',
        yamlPath: yamlPath || 'azure-pipelines.yml',
        repositoryType: 'AzureReposGit',
        repositoryId: repoGuid,
        repositoryName: targetRepoName
      }, 1);
      console.log(chalk.green(`    Created Pipeline "${name}"`));
    } catch (err) {
      if (err.message.includes('already exists')) {
        console.log(chalk.green(`    Pipeline "${name}" already exists.`));
      } else {
        console.log(chalk.yellow(`     Pipeline creation failed or needs manual config: ${err.message}`));
      }
    }
  }

  /**
   * Makes an authenticated Azure DevOps REST API call with safe response handling.
   * Handles the common Azure DevOps pitfall where a 203 status returns an HTML
   * login page instead of JSON (when the PAT lacks required scopes).
   *
   * @param {string} url - Full API URL
   * @param {Object} [options] - Fetch options (method, body, etc.)
   * @returns {Promise<Object>} Parsed JSON response
   * @throws {Error} On non-success status, non-JSON response, or network errors
   */
  async _adoFetch(url, options = {}) {
    const { default: cfg } = await import('./config.js');

    // The PAT may be stored as either:
    //   1. Already base64-encoded ("user:token" → base64) — use directly
    //   2. A raw PAT string — needs base64(":rawPAT") encoding
    let authHeader;

    if (cfg.pat) {
      try {
        const decoded = Buffer.from(cfg.pat, 'base64').toString('utf-8');
        if (decoded.includes(':') && !decoded.includes(' ')) {
          // Already base64-encoded in "user:token" format — use as-is
          authHeader = `Basic ${cfg.pat}`;
        } else {
          authHeader = `Basic ${Buffer.from(`:${cfg.pat}`).toString('base64')}`;
        }
      } catch {
        // Not valid base64, treat as raw PAT
        authHeader = `Basic ${Buffer.from(`:${cfg.pat}`).toString('base64')}`;
      }
    } else {
       // Use Entra ID token as primary auth if PAT is absent
       const token = await getAccessToken(cfg);
       authHeader = `Bearer ${token}`;
    }

    const response = await fetch(url, {
      ...options,
      headers: {
        'Authorization': authHeader,
        ...(options.headers || {}),
      },
    });

    // Azure DevOps returns 203 with an HTML login page when the PAT
    // doesn't have the required scope — treat it as an auth error.
    if (response.status === 203) {
      throw new Error(
        `HTTP 203 (Non-Authoritative) — the PAT may lack the required scope (e.g. Code Read/Write). ` +
        `Azure DevOps returned a login page instead of JSON.`
      );
    }

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`HTTP ${response.status}: ${errorText}`);
    }

    // Verify the response is actually JSON before parsing
    const contentType = response.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      const bodyPreview = (await response.text()).substring(0, 200);
      throw new Error(
        `Expected JSON response but got "${contentType}". Body preview: ${bodyPreview}`
      );
    }

    return response.json();
  }

  /**
   * Resolves a repository name to its GUID via the Azure DevOps REST API.
   *
   * @param {string} project - Project name
   * @param {string} repoName - Repository name to look up
   * @returns {Promise<string|null>} Repository GUID, or null if not found
   */
  async resolveRepositoryId(project, repoName) {
    try {
      const { default: cfg } = await import('./config.js');
      const url = `https://dev.azure.com/${cfg.organization}/${encodeURIComponent(project)}/_apis/git/repositories/${encodeURIComponent(repoName)}?api-version=7.1`;

      const data = await this._adoFetch(url, { method: 'GET' });
      return data.id || null;
    } catch (err) {
      console.log(chalk.yellow(`     Repository lookup failed for "${repoName}": ${err.message}`));
      return null;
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
      console.log(chalk.yellow(`     Test plan creation failed: ${err.message}`));
    }
  }

  /**
   * Creates a repository via REST API (since MCP doesn't support it yet).
   *
   * @param {string} project - Project name
   * @param {string} name - Repository name
   * @returns {Promise<string|null>} The GUID of the created repository, or null on failure
   */
  async createRepository(project, name) {
    try {
      const { default: cfg } = await import('./config.js');
      const url = `https://dev.azure.com/${cfg.organization}/${encodeURIComponent(project)}/_apis/git/repositories?api-version=7.1`;

      const data = await this._adoFetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: name })
      });

      console.log(chalk.green(`    Created Repository "${name}"`));
      return data.id || null;
    } catch (err) {
      if (err.message.includes('already exists') || err.message.includes('409')) {
        console.log(chalk.green(`    Repository "${name}" already exists.`));
        return await this.resolveRepositoryId(project, name);
      }
      console.log(chalk.yellow(`     Repository creation failed: ${err.message}`));
      return null;
    }
  }

  /**
   * Creates a wiki page via REST API (since MCP doesn't support it yet).
   *
   * @param {string} project - Project name
   * @param {string} title - Wiki page title
   * @param {string} content - Markdown content
   * @param {string} [path] - Wiki page path (optional)
   */
  async createWikiPage(project, title, content, path) {
    try {
      const { default: cfg } = await import('./config.js');
      // Default project wiki identifier is often <project>.wiki
      const wikiId = `${project}.wiki`;
      const pagePath = path || `/${title.replace(/[^a-zA-Z0-9 -]/g, '')}`;
      
      const url = `https://dev.azure.com/${cfg.organization}/${encodeURIComponent(project)}/_apis/wiki/wikis/${encodeURIComponent(wikiId)}/pages?path=${encodeURIComponent(pagePath)}&api-version=7.1`;

      await this._adoFetch(url, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: content })
      });

      console.log(chalk.green(`    Created Wiki page "${title}"`));
    } catch (err) {
      if (err.message.includes('409') || err.message.includes('already exists')) {
        console.log(chalk.green(`    Wiki page "${title}" already exists.`));
      } else {
        console.log(chalk.yellow(`     Wiki page creation failed: ${err.message}`));
      }
    }
  }
}
