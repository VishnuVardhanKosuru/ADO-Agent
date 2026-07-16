# ADO-Agent: AI-Powered Azure DevOps Automation

**ADO-Agent** is an intelligent CLI tool that converts project planning documents (Markdown, PDF, DOCX, TXT) into a fully structured Azure DevOps (ADO) backlog. 

It leverages **Google Gemini** to extract and structure requirements, and the **Remote Azure DevOps MCP Server** (`mcp.dev.azure.com`) to automatically provision Repositories, Pipelines, Test Plans, and hierarchical Work Items (Epics → Features → User Stories → Tasks/Bugs).

---

## 🌟 Key Features

- **Multi-Format Support**: Reads `.md`, `.pdf`, `.docx`, and `.txt` files.
- **AI Extraction**: Uses Gemini (Flash or Pro) to infer work item types, priorities, estimates, and parent-child hierarchies based on Agile best practices.
- **Remote MCP Architecture**: Connects to the hosted `mcp.dev.azure.com` server via `StreamableHTTPClientTransport`, requiring zero local MCP server setup.
- **Enterprise Security**: Authenticates exclusively via **Microsoft Entra ID (OAuth)** for enterprise-grade security and access control.
- **Topological Execution**: Intelligently sorts operations to ensure parents (e.g., Epics) are created before children (e.g., Features), then links them automatically.

---

## 🚀 Prerequisites

1. **Node.js**: v18 or higher.
2. **Azure DevOps (Entra ID)**: Your Azure DevOps organization must be backed by Microsoft Entra ID. Standalone MSA organizations are not supported.
3. **Google Gemini API Key**: For the LLM extraction.

---

## 🛠️ Setup & Installation

1. **Clone the repository**:
   ```bash
   git clone https://github.com/your-org/ADO-Agent.git
   cd ADO-Agent
   ```

2. **Install dependencies**:
   ```bash
   npm install
   ```

3. **Configure Environment Variables**:
   Copy the example environment file and fill in your details:
   ```bash
   cp .env.example .env
   ```

   **`.env` Configuration:**
   ```env
   # Microsoft Entra ID Configuration (for Remote MCP)
   # Required for headless / service principal authentication
   AZURE_TENANT_ID=your_tenant_id_here
   AZURE_CLIENT_ID=your_client_id_here
   AZURE_CLIENT_SECRET=your_client_secret_here

   # Azure DevOps PAT (Optional fallback for REST API, base64 encoded)
   PERSONAL_ACCESS_TOKEN=your_pat_here

   # Gemini API Key
   GEMINI_API_KEY=your_gemini_api_key_here

   # Azure DevOps Organization
   ADO_ORGANIZATION=Rapid-AI-Team

   # Default Azure DevOps Project (used if not passed via CLI)
   ADO_PROJECT=your_project_name_here
   ```

   *Note on Authentication: If `AZURE_TENANT_ID`, `CLIENT_ID`, and `SECRET` are omitted, the agent will attempt to auto-detect your Entra ID login (e.g., from Azure CLI `az login` or Managed Identity) via `DefaultAzureCredential`.*

---

## 💻 Usage

Run the agent by pointing it to a project document. You can specify the target ADO project via the `--project` or `-p` flag.

```bash
# Basic usage with a Markdown file
node src/index.js ./docs/project-plan.md --project "My Web Portal"

# Parsing a PDF document
node src/index.js ./specs/requirements.pdf -p "Mobile App v2"

# Parsing a Word document with debug logging
node src/index.js ./specs/business-requirements.docx -p "Backend Revamp" --debug
```

### How It Works (The 6-Step Pipeline)

1. **Parsing**: Extracts plain text from the provided document format.
2. **Extraction**: Sends the text to Gemini with a strict OpenAPI schema to extract Repositories, Pipelines, Test Plans, and Work Items.
3. **Planning**: Builds a directed graph of the work items and topologically sorts them to ensure parents are created first.
4. **Connection**: Authenticates with Microsoft Entra ID and connects to the Remote Azure DevOps MCP server via SSE/Streamable HTTP.
5. **Artifact Creation**: Provisions repos, pipelines, and test plans via REST/MCP.
6. **Work Item Creation**: Creates all work items and establishes parent-child relationships (e.g., Epic → Feature).

---

## 🏗️ Architecture

- **`index.js`**: CLI entry point and argument parsing.
- **`agent.js`**: Central orchestrator for the 6-step pipeline.
- **`documentParser.js`**: Extracts text from PDF, DOCX, MD, and TXT.
- **`llmExtractor.js`**: Interfaces with Gemini and enforces the extraction schema.
- **`executionPlanner.js`**: Handles topological sorting of the parent-child hierarchy.
- **`mcpClient.js`**: Manages the `StreamableHTTPClientTransport` connection to the Remote MCP Server and executes tool calls.
- **`auth.js`**: Manages Microsoft Entra ID authentication and token caching using `@azure/identity`.
- **`config.js`**: Environment variable validation and loading.
