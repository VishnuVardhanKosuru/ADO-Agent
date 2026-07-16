# ADO-Agent Codebase Overview

This document provides a comprehensive overview of the ADO-Agent codebase. The ADO-Agent is an AI-powered CLI tool that parses project planning documents (like Markdown, PDF, DOCX) and automatically converts them into Azure DevOps (ADO) artifacts. It provisions Repositories, Pipelines, Test Plans, and builds a hierarchical backlog of Work Items (Epics, Features, User Stories, Tasks, Bugs) by leveraging Google's Gemini AI and the Azure DevOps Model Context Protocol (MCP) server.

---

## High-Level Architecture & Execution Flow

The system operates in a linear pipeline across several distinct phases.

### The 6 Steps of Execution (Orchestrated by `agent.js`)
1. **Parsing Document**: The CLI (`index.js`) calls the orchestrator (`agent.js`), which relies on `documentParser.js` to read the raw file (PDF, DOCX, MD, TXT) and extract plain text.
2. **Extracting Work Items**: `llmExtractor.js` sends the plain text to Gemini 2.5/3.5 Flash using a strict JSON schema (OpenAPI 3.0 format) to extract Repositories, Pipelines, Test Plans, and a hierarchical list of Work Items.
3. **Building Execution Plan**: `executionPlanner.js` topologically sorts the extracted work items so parent items (like Epics) are created before their children (like Features or Stories).
4. **Connecting to Azure DevOps**: Connects to the Remote Azure DevOps MCP Server (`mcp.dev.azure.com`) via `StreamableHTTPClientTransport`, authenticating securely with Microsoft Entra ID.
5. **Creating Additional Artifacts**: `mcpClient.js` provisions Repositories via REST API (bypassing MCP for this specific tool), and creates Pipelines and Test Plans using remote MCP tools.
6. **Creating Work Items**: Iterates through the sorted execution plan, creating Work Items via remote MCP and then linking them together into a parent-child hierarchy.

---

## File-by-File Breakdown

### `src/index.js`
**Purpose**: The CLI Entry Point.
- Parses command-line arguments (e.g., `--project`, `--debug`).
- Displays the welcome banner and configuration details (including the auth mode).
- Validates that the input document exists and required environment variables (from `.env`) are loaded.
- Invokes the main orchestrator: `runAgent(documentPath, project)`.

### `src/config.js`
**Purpose**: Environment variable management.
- Loads the `.env` file from the project root.
- Validates that critical secrets (`GEMINI_API_KEY`, `ADO_ORGANIZATION`) are present, as well as checking for Microsoft Entra ID variables.
- Exports a clean `config` object used by the rest of the application, including the remote MCP server URL.

### `src/auth.js`
**Purpose**: Microsoft Entra ID Token Management.
- Uses `@azure/identity` to acquire OAuth bearer tokens.
- Supports both headless service principal authentication (`ClientSecretCredential`) and developer workstation autodetect (`DefaultAzureCredential`).
- Handles automatic caching and refreshing of access tokens scoped to the Azure DevOps resource ID.

### `src/documentParser.js`
**Purpose**: Extracting plain text from various document formats.
- Exposes `parseDocument(filePath)`.
- Uses `mammoth` for `.docx` files.
- Uses `pdf-parse` for `.pdf` files.
- Uses standard `fs.readFile` for `.md` and `.txt` files.
- Returns a raw text string representing the entire document's contents.

### `src/llmExtractor.js`
**Purpose**: AI-driven artifact extraction.
- Exposes `extractWorkItems(documentText)`.
- Defines an `extractionSchema` (using Gemini's OpenAPI 3.0 SchemaType format). The schema strictly defines the structure for `workItems`, `repositories`, `pipelines`, and `testPlans`.
- Sends the document text to Gemini with a strong `SYSTEM_PROMPT` instructing it to act as an Agile coach.
- Handles API retries, rate-limiting (HTTP 429/503) with exponential backoff, and validates/cleans up the returned JSON structure.

### `src/executionPlanner.js`
**Purpose**: Topologically sorting work items.
- Exposes `buildExecutionPlan(workItems)`.
- **The Problem**: Gemini returns a flat array of work items with `tempId` and `parentTempId` properties. ADO requires parent items to exist before children can be linked to them.
- **The Solution**: 
  - Builds an adjacency list mapping parents to children.
  - Performs a Level-Order Traversal (Breadth-First Search) starting from root nodes (items without parents).
  - Sorts sibling nodes by a predefined `TYPE_ORDER` (Epic → Feature → User Story → Task/Bug).
- Returns two arrays: `createOps` (ordered list of items to create) and `linkOps` (relationships to establish after creation).

### `src/mcpClient.js`
**Purpose**: Interacting with Azure DevOps.
- Connects to the Remote Azure DevOps MCP Server via `StreamableHTTPClientTransport`, passing Microsoft Entra ID bearer tokens in the authorization header.
- Exposes high-level methods to interact with ADO:
  - `createWorkItem()`: Uses `wit_create_work_item`. Includes intelligent fallbacks (e.g., if a user doesn't exist, it retries without the assignment; if a work item type like 'Feature' isn't supported by the ADO project process, it falls back to 'Issue').
  - `linkParentChild()`: Uses `wit_work_items_link`.
  - `createPipeline()`: Uses `pipelines_create_pipeline`.
  - `createTestPlan()`: Uses `testplan_create_test_plan`.
- **REST API Fallback**: The MCP server currently lacks a tool for Repository creation. `mcpClient.js` implements `createRepository()` and an internal `_adoFetch()` helper that uses standard HTTP requests to the ADO REST API.
  - *Note*: `_adoFetch` attempts to use the Entra ID bearer token first. It retains PAT fallback support to avoid breaking existing users.

### `src/agent.js`
**Purpose**: The central orchestrator.
- Ties all the individual modules together.
- Executes the 6 distinct phases logged to the console.
- Maintains a `repoIdMap` to store the GUIDs of newly created repositories. When pipelines are subsequently created, it resolves the repo name to the stored GUID to satisfy the Pipeline API requirements.
- Maintains an `idMap` (mapping Gemini's `tempId` to actual Azure DevOps Work Item IDs) so that when `linkOps` run, they link the correct real IDs in ADO.
