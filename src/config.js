import dotenv from 'dotenv';
import { fileURLToPath } from 'url';
import { dirname, resolve } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Load .env from project root
dotenv.config({ path: resolve(__dirname, '..', '.env') });

/**
 * Validates that all required environment variables are set.
 * Throws descriptive errors if any are missing.
 */
function validateConfig() {
  const required = [
    { key: 'GEMINI_API_KEY', label: 'Google Gemini API Key' },
    { key: 'ADO_ORGANIZATION', label: 'Azure DevOps Organization' },
  ];

  const missing = required.filter(({ key }) => !process.env[key] || process.env[key].includes('your_'));

  if (missing.length > 0) {
    const details = missing.map(({ key, label }) => `  - ${key} (${label})`).join('\n');
    throw new Error(
      `Missing required environment variables:\n${details}\n\nPlease set them in the .env file. See .env.example for reference.`
    );
  }
  
  if (!process.env.PERSONAL_ACCESS_TOKEN && !process.env.AZURE_TENANT_ID && !process.env.AZURE_CLIENT_ID && !process.env.AZURE_CLIENT_SECRET) {
      // NOTE: We don't strictly throw if neither is provided, because DefaultAzureCredential
      // can automatically pick up CLI logins or managed identities. But we can leave a debug trace.
  }
}

validateConfig();

const org = process.env.ADO_ORGANIZATION || 'Rapid-AI-Team';

/**
 * Application configuration loaded from environment variables.
 */
const config = {
  /** Azure DevOps Personal Access Token (Optional: Used for REST API fallback) */
  pat: process.env.PERSONAL_ACCESS_TOKEN,

  /** Entra ID Tenant ID */
  azureTenantId: process.env.AZURE_TENANT_ID,

  /** Entra ID Client ID (App Registration) */
  azureClientId: process.env.AZURE_CLIENT_ID,

  /** Entra ID Client Secret (for service principal auth) */
  azureClientSecret: process.env.AZURE_CLIENT_SECRET,

  /** Google Gemini API Key */
  geminiApiKey: process.env.GEMINI_API_KEY,

  /** Azure DevOps Organization name */
  organization: org,

  /** Default Azure DevOps Project name (can be overridden via CLI) */
  project: process.env.ADO_PROJECT || '',

  /** Gemini model to use */
  geminiModel: process.env.GEMINI_MODEL || 'gemini-2.0-flash',

  /** Remote Azure DevOps MCP Server URL */
  mcpServerUrl: `https://mcp.dev.azure.com/${org}`,
};

export default config;
