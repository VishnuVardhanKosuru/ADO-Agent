import { GoogleGenerativeAI, SchemaType } from '@google/generative-ai';
import chalk from 'chalk';
import config from './config.js';

/**
 * JSON Schema for the structured work items output from Gemini.
 * Uses OpenAPI 3.0 schema format as required by the Gemini API.
 */
const extractionSchema = {
  type: SchemaType.OBJECT,
  description: 'Extracted Azure DevOps artifacts from the project document',
  properties: {
    workItems: {
      type: SchemaType.ARRAY,
      description: 'Array of extracted work items from the project document',
      items: {
        type: SchemaType.OBJECT,
        properties: {
      tempId: {
        type: SchemaType.STRING,
        description: 'Temporary unique identifier for this work item (e.g., WI-1, WI-2). Used to reference parent-child relationships before real IDs exist.',
      },
      type: {
        type: SchemaType.STRING,
        description: 'Azure DevOps work item type',
        enum: ['Epic', 'Feature', 'User Story', 'Task', 'Bug', 'Test Case'],
      },
      title: {
        type: SchemaType.STRING,
        description: 'Concise, descriptive title for the work item',
      },
      description: {
        type: SchemaType.STRING,
        description: 'Detailed description of the work item in HTML format. Include context, technical details, and any relevant information.',
      },
      acceptanceCriteria: {
        type: SchemaType.STRING,
        description: 'Acceptance criteria in HTML format. Use for User Stories and Features. Leave empty for Epics and Tasks.',
        nullable: true,
      },
      priority: {
        type: SchemaType.INTEGER,
        description: 'Priority level: 1 (Critical), 2 (High), 3 (Medium), 4 (Low). Infer from context if not explicitly stated.',
      },
      storyPoints: {
        type: SchemaType.NUMBER,
        description: 'Story points estimate (Fibonacci: 1, 2, 3, 5, 8, 13, 21). Use for User Stories. Infer based on complexity.',
        nullable: true,
      },
      assignedTo: {
        type: SchemaType.STRING,
        description: 'Display name or email of the person assigned. Leave empty if not mentioned.',
        nullable: true,
      },
      tags: {
        type: SchemaType.ARRAY,
        description: 'Relevant tags inferred from the content (e.g., "backend", "frontend", "security", "performance")',
        items: { type: SchemaType.STRING },
      },
      parentTempId: {
        type: SchemaType.STRING,
        description: 'tempId of the parent work item. Null for top-level items (Epics). Features should reference an Epic, Stories reference a Feature, Tasks/Bugs reference a Story.',
        nullable: true,
      },
      iterationPath: {
        type: SchemaType.STRING,
        description: 'Iteration/Sprint path if mentioned (e.g., "Sprint 1", "Iteration 2"). Leave empty if not mentioned.',
        nullable: true,
      },
      state: {
        type: SchemaType.STRING,
        description: 'Initial state of the work item',
        enum: ['New', 'Active', 'Resolved', 'Closed'],
      },
        },
        required: ['tempId', 'type', 'title', 'description', 'priority', 'tags', 'state'],
      },
    },
    repositories: {
      type: SchemaType.ARRAY,
      description: 'Array of Git repositories to create',
      items: {
        type: SchemaType.OBJECT,
        properties: {
          name: { type: SchemaType.STRING, description: 'Repository name' },
          description: { type: SchemaType.STRING, description: 'Repository description', nullable: true }
        },
        required: ['name']
      }
    },
    pipelines: {
      type: SchemaType.ARRAY,
      description: 'Array of CI/CD pipelines to create',
      items: {
        type: SchemaType.OBJECT,
        properties: {
          name: { type: SchemaType.STRING, description: 'Pipeline name' },
          repositoryName: { type: SchemaType.STRING, description: 'Name of the repository this pipeline is for', nullable: true },
          folder: { type: SchemaType.STRING, description: 'Folder path for pipeline (e.g. \\)', nullable: true },
          yamlPath: { type: SchemaType.STRING, description: 'Path to yaml file (e.g. azure-pipelines.yml)', nullable: true },
          description: { type: SchemaType.STRING, description: 'Pipeline description', nullable: true }
        },
        required: ['name', 'repositoryName']
      }
    },
    testPlans: {
      type: SchemaType.ARRAY,
      description: 'Array of Test Plans to create',
      items: {
        type: SchemaType.OBJECT,
        properties: {
          name: { type: SchemaType.STRING, description: 'Test Plan name' },
          description: { type: SchemaType.STRING, description: 'Test Plan description', nullable: true },
          iteration: { type: SchemaType.STRING, description: 'Iteration path', nullable: true },
          areaPath: { type: SchemaType.STRING, description: 'Area path', nullable: true }
        },
        required: ['name']
      }
    },
    wikis: {
      type: SchemaType.ARRAY,
      description: 'Array of Wiki pages to create',
      items: {
        type: SchemaType.OBJECT,
        properties: {
          title: { type: SchemaType.STRING, description: 'Wiki page title' },
          content: { type: SchemaType.STRING, description: 'Wiki page markdown content' },
          path: { type: SchemaType.STRING, description: 'Wiki page path (e.g. /Overview/Architecture)', nullable: true }
        },
        required: ['title', 'content']
      }
    }
  },
  required: ['workItems', 'repositories', 'pipelines', 'testPlans', 'wikis']
};

/**
 * System prompt that guides Gemini to extract work items from project documents.
 */
const SYSTEM_PROMPT = `You are an expert Azure DevOps project manager and Agile coach. Your task is to analyze a project planning document and extract ALL artifacts that should be created in Azure DevOps.

## Your Responsibilities:

1. **Identify Work Items**: Extract every actionable item from the document — epics, features, user stories, tasks, bugs, and test cases.

2. **Identify Other Artifacts**: Look for any mentions of source control (Repositories), CI/CD (Pipelines), and QA Plans (Test Plans) and extract them.

3. **Infer Work Item Types**: Based on context and Agile best practices:
   - **Epic**: Large body of work that can be broken down (themes, initiatives, major goals)
   - **Feature**: Distinct functionality or capability within an Epic
   - **User Story**: User-facing requirements written as "As a [role], I want [feature], so that [benefit]"
   - **Task**: Technical implementation steps, specific actions to complete
   - **Bug**: Defects, issues, problems to fix
   - **Test Case**: Testing requirements, validation scenarios

3. **Build Hierarchy**: Create proper parent-child relationships:
   - Epic → Feature → User Story → Task/Bug
   - Every Feature must belong to an Epic
   - Every User Story must belong to a Feature
   - Tasks and Bugs should belong to a User Story (or Feature if no Story fits)
   - If only flat items exist, create appropriate parent Epics/Features

4. **Infer Missing Information**:
   - Generate descriptive titles if vague
   - Write detailed descriptions with technical context
   - Add acceptance criteria for User Stories and Features
   - Estimate story points based on complexity (Fibonacci: 1, 2, 3, 5, 8, 13, 21)
   - Set priorities based on business impact and urgency
   - Generate relevant tags from content keywords
   - Infer assignments if names/roles are mentioned

5. **Quality Standards**:
   - Descriptions should be in HTML format with proper formatting
   - Acceptance criteria should use Given/When/Then or checklist format in HTML
   - Every work item must have a meaningful, unique title
   - Ensure complete coverage — don't miss any requirement from the document
   - Create at least one Epic as the top-level container

## Output Rules:
- Return a JSON array of work item objects
- Use tempId format: "WI-1", "WI-2", etc.
- parentTempId must reference a valid tempId or be null for top-level items
- Default state is "New" unless the document indicates otherwise
- Priority defaults to 3 (Medium) if not inferable`;

/**
 * Extracts structured work items from document text using Gemini LLM.
 *
 * @param {string} documentText - Plain text content extracted from the document
 * @returns {Promise<Array>} Array of structured work item objects
 */
export async function extractWorkItems(documentText) {
  console.log(chalk.blue('🤖 Sending document to Gemini for analysis...'));

  const genAI = new GoogleGenerativeAI(config.geminiApiKey);

  const model = genAI.getGenerativeModel({
    model: config.geminiModel,
    systemInstruction: SYSTEM_PROMPT,
    generationConfig: {
      temperature: 0.1, // Low temperature for consistent extraction
      responseMimeType: 'application/json',
      responseSchema: extractionSchema,
    },
  });

  const prompt = `Analyze the following project planning document and extract ALL work items, repositories, pipelines, test plans, and wikis.

--- DOCUMENT START ---
${documentText}
--- DOCUMENT END ---

Extract every actionable item and create a complete Agile work item hierarchy. Ensure no requirement is missed.`;

  const maxRetries = 4;
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      const result = await model.generateContent(prompt);
      const response = result.response;
      const text = response.text();

      let parsed;
      try {
        parsed = JSON.parse(text);
      } catch (parseErr) {
        throw new Error(`Failed to parse Gemini response as JSON: ${parseErr.message}\nRaw response: ${text.substring(0, 500)}`);
      }

      let workItems = parsed.workItems || [];
      const repositories = parsed.repositories || [];
      const pipelines = parsed.pipelines || [];
      const testPlans = parsed.testPlans || [];
      const wikis = parsed.wikis || [];

      if (!Array.isArray(workItems)) {
        throw new Error('Gemini returned an invalid work items array');
      }

      // Validate and clean up work items
      workItems = validateWorkItems(workItems);

      console.log(chalk.green(`✅ Extracted ${workItems.length} work items, ${repositories.length} repos, ${pipelines.length} pipelines, ${testPlans.length} test plans, ${wikis.length} wiki pages`));
      logWorkItemSummary(workItems);

      return { workItems, repositories, pipelines, testPlans, wikis };
    } catch (err) {
      const isRetryable = err.message.includes('503') ||
                          err.message.includes('429') ||
                          err.message.includes('Service Unavailable') ||
                          err.message.includes('Too Many Requests') ||
                          err.message.includes('high demand') ||
                          err.message.includes('quota');

      if (isRetryable && attempt < maxRetries) {
        const waitSec = Math.pow(2, attempt) * 5; // 10s, 20s, 40s
        console.log(chalk.yellow(`⚠️  Gemini API temporarily unavailable (attempt ${attempt}/${maxRetries}). Retrying in ${waitSec}s...`));
        await new Promise(resolve => setTimeout(resolve, waitSec * 1000));
        continue;
      }

      if (err.message.includes('API key')) {
        throw new Error('Invalid Gemini API key. Please check your GEMINI_API_KEY in .env');
      }
      throw new Error(`Gemini extraction failed: ${err.message}`);
    }
  }
}

/**
 * Validates and cleans up the extracted work items.
 */
function validateWorkItems(workItems) {
  const validTypes = ['Epic', 'Feature', 'User Story', 'Task', 'Bug', 'Test Case'];
  const tempIds = new Set(workItems.map(wi => wi.tempId));

  return workItems.map((wi, index) => {
    // Ensure tempId exists
    if (!wi.tempId) {
      wi.tempId = `WI-${index + 1}`;
    }

    // Validate type
    if (!validTypes.includes(wi.type)) {
      wi.type = 'Task'; // Default fallback
    }

    // Ensure title exists
    if (!wi.title || wi.title.trim().length === 0) {
      wi.title = `Work Item ${wi.tempId}`;
    }

    // Ensure description exists
    if (!wi.description || wi.description.trim().length === 0) {
      wi.description = `<p>${wi.title}</p>`;
    }

    // Validate priority range
    if (!wi.priority || wi.priority < 1 || wi.priority > 4) {
      wi.priority = 3;
    }

    // Validate parentTempId references exist
    if (wi.parentTempId && !tempIds.has(wi.parentTempId)) {
      console.log(chalk.yellow(`⚠️  ${wi.tempId}: parentTempId "${wi.parentTempId}" not found, setting to null`));
      wi.parentTempId = null;
    }

    // Default state
    if (!wi.state) {
      wi.state = 'New';
    }

    // Ensure tags is an array
    if (!Array.isArray(wi.tags)) {
      wi.tags = [];
    }

    return wi;
  });
}

/**
 * Logs a formatted summary of extracted work items.
 */
function logWorkItemSummary(workItems) {
  const typeCounts = {};
  workItems.forEach(wi => {
    typeCounts[wi.type] = (typeCounts[wi.type] || 0) + 1;
  });

  console.log(chalk.cyan('\n📊 Work Item Summary:'));
  Object.entries(typeCounts)
    .sort(([a], [b]) => {
      const order = ['Epic', 'Feature', 'User Story', 'Task', 'Bug', 'Test Case'];
      return order.indexOf(a) - order.indexOf(b);
    })
    .forEach(([type, count]) => {
      const icon = {
        'Epic': '🏔️',
        'Feature': '⭐',
        'User Story': '📖',
        'Task': '✏️',
        'Bug': '🐛',
        'Test Case': '🧪',
      }[type] || '📌';
      console.log(chalk.cyan(`   ${icon} ${type}: ${count}`));
    });
  console.log('');
}
