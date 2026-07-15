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
    { key: 'PERSONAL_ACCESS_TOKEN', label: 'Azure DevOps Personal Access Token' },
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
}

validateConfig();

/**
 * Application configuration loaded from environment variables.
 */
const config = {
  /** Azure DevOps Personal Access Token */
  pat: process.env.PERSONAL_ACCESS_TOKEN,

  /** Google Gemini API Key */
  geminiApiKey: process.env.GEMINI_API_KEY,

  /** Azure DevOps Organization name */
  organization: process.env.ADO_ORGANIZATION || 'Rapid-AI-Team',

  /** Default Azure DevOps Project name (can be overridden via CLI) */
  project: process.env.ADO_PROJECT || '',

  /** Gemini model to use */
  geminiModel: process.env.GEMINI_MODEL || 'gemini-2.5-flash',

  /** Path to npx command (Windows-specific) */
  npxCommand: process.platform === 'win32' ? 'npx.cmd' : 'npx',
};

export default config;
