# 🤖 ADO-Agent — AI-Powered Azure DevOps Automation

> Convert project planning documents into fully implemented Azure DevOps work items using Gemini AI and Azure DevOps MCP tools.

## Overview

ADO-Agent reads your project planning documents (Word, PDF, Markdown, or text files) and automatically creates a complete Azure DevOps backlog with proper hierarchy, descriptions, acceptance criteria, priorities, assignments, and relationships — all without manual intervention.

### How It Works

```
📄 Document → 📖 Parse → 🤖 Gemini AI → 📋 Plan → 🔧 MCP → ☁️ Azure DevOps
```

1. **Parse**: Extracts text from DOCX, PDF, Markdown, or text files
2. **Extract**: Gemini AI analyzes the text and identifies all work items with types, hierarchy, descriptions, acceptance criteria, priorities, story points, and assignments
3. **Plan**: Topologically sorts work items ensuring parents are created before children
4. **Execute**: Creates all work items in Azure DevOps via the local MCP server, then sets parent-child relationships

## Quick Start

### Prerequisites

- **Node.js** v18+ installed
- **Azure DevOps** account with a Personal Access Token (PAT)
- **Google Gemini API** key ([Get one here](https://aistudio.google.com/apikey))

### Setup

```bash
# 1. Clone the repo
git clone <your-repo-url>
cd ADO-Agent

# 2. Install dependencies
npm install

# 3. Configure environment
cp .env.example .env
# Edit .env with your credentials:
#   PERSONAL_ACCESS_TOKEN=<your-ado-pat>
#   GEMINI_API_KEY=<your-gemini-api-key>
#   ADO_ORGANIZATION=<your-org-name>
#   ADO_PROJECT=<your-project-name>
```

### Usage

```bash
# Run with a document
node src/index.js <path-to-document> [--project <name>]

# Examples
node src/index.js ./sample-docs/sample-project.md
node src/index.js ./requirements.docx --project MyProject
node src/index.js ./plan.pdf -p "Web Portal"
node src/index.js ./backlog.txt --project TeamAlpha --debug
```

### CLI Options

| Option | Description |
|--------|-------------|
| `<document-path>` | Path to project planning document (required) |
| `--project`, `-p` | Azure DevOps project name (overrides .env) |
| `--debug` | Enable detailed error logging |
| `--help`, `-h` | Show help message |

## Supported Document Formats

| Format | Extension | Parser |
|--------|-----------|--------|
| Microsoft Word | `.docx` | mammoth |
| PDF | `.pdf` | pdf-parse |
| Markdown | `.md`, `.markdown` | Native |
| Plain Text | `.txt` | Native |

## What Gets Created

The agent intelligently creates a full Agile work item hierarchy:

```
🏔️ Epic
  └── ⭐ Feature
       └── 📖 User Story
            ├── ✏️ Task
            ├── 🐛 Bug
            └── 🧪 Test Case
```

### Fields Populated

- **Title**: Concise, descriptive title
- **Description**: Detailed HTML description
- **Acceptance Criteria**: Given/When/Then format (for Stories & Features)
- **Priority**: 1 (Critical) to 4 (Low)
- **Story Points**: Fibonacci estimates (for User Stories)
- **Tags**: Auto-generated from content
- **Assignments**: If mentioned in the document
- **Iteration Path**: If sprints are referenced
- **Parent-Child Links**: Proper hierarchy relationships

## Architecture

```
ADO-Agent/
├── src/
│   ├── index.js              # CLI entry point
│   ├── config.js              # Environment configuration
│   ├── documentParser.js      # DOCX/PDF/MD/TXT → plain text
│   ├── llmExtractor.js        # Gemini AI → structured work items
│   ├── executionPlanner.js    # Topological sort & execution plan
│   ├── mcpClient.js           # MCP client → Azure DevOps
│   └── agent.js               # Main orchestrator
├── sample-docs/
│   └── sample-project.md      # Example planning document
├── .env                       # Your credentials (gitignored)
├── .env.example               # Credential template
└── package.json
```

## Environment Variables

| Variable | Required | Description |
|----------|----------|-------------|
| `PERSONAL_ACCESS_TOKEN` | ✅ | Azure DevOps PAT (base64 encoded) |
| `GEMINI_API_KEY` | ✅ | Google Gemini API key |
| `ADO_ORGANIZATION` | ✅ | Azure DevOps organization name |
| `ADO_PROJECT` | ❌ | Default project name |
| `GEMINI_MODEL` | ❌ | Model name (default: `gemini-2.5-flash`) |

## Troubleshooting

| Issue | Solution |
|-------|----------|
| `Missing GEMINI_API_KEY` | Add your Gemini API key to `.env` |
| `MCP connection failed` | Ensure `npx @azure-devops/mcp` works manually |
| `PAT authentication error` | Verify your PAT has Work Items read/write scope |
| `Empty extraction` | Check your document has parseable text content |

## License

MIT
