import { GoogleGenerativeAI } from '@google/generative-ai';
import chalk from 'chalk';
import config from './config.js';

const SYSTEM_PROMPT = `You are a strict data extraction and summarization agent.
Your ONLY job is to take a raw project planning document and compress it down to its core actionable requirements.

Remove all boilerplate, excessive marketing language, background context, table of contents, or formatting noise.
Output MUST be a highly dense Markdown document that captures:
1. Every Epic, Feature, User Story, Task, Bug, and Test Case mentioned or implied.
2. Every mention of a repository, pipeline, environment, Wiki page, or test plan.
3. Relevant roles, technical constraints, priorities, acceptance criteria, and estimates.

Do not lose any actionable details. If a specific technical instruction or requirement is mentioned, KEEP IT.
Your output will be fed directly into an Azure DevOps artifact extraction pipeline, so ensure it is clean and information-dense.`;

/**
 * Compresses raw document text to remove noise and reduce token usage for the downstream extraction.
 *
 * @param {string} rawText - The original document text
 * @returns {Promise<string>} The dense, compressed text
 */
export async function compressDocument(rawText) {
  console.log(chalk.blue('🤖 Sending document to Token Optimizer Agent...'));

  const genAI = new GoogleGenerativeAI(config.geminiApiKey);

  // Use a faster, cheaper model for optimization if desired, but here we'll stick to the configured model
  // (usually Gemini Flash) which is fast and cost-effective.
  const model = genAI.getGenerativeModel({
    model: config.geminiModel,
    systemInstruction: SYSTEM_PROMPT,
    generationConfig: {
      temperature: 0.1, // Low temperature for deterministic compression
    },
  });

  const prompt = `Compress the following document into a dense markdown summary containing only project requirements and artifacts. Do NOT add conversational filler.\n\n--- DOCUMENT START ---\n${rawText}\n--- DOCUMENT END ---`;

  const maxRetries = 3;
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      const result = await model.generateContent(prompt);
      const text = result.response.text();
      
      const originalTokens = rawText.split(/\s+/).length;
      const newTokens = text.split(/\s+/).length;
      
      console.log(chalk.green(`   ✅ Optimization complete. Reduced words from ~${originalTokens} to ~${newTokens}.`));
      
      return text;
    } catch (err) {
      if (attempt < maxRetries) {
        console.log(chalk.yellow(`   ⚠️  Optimizer failed (attempt ${attempt}/${maxRetries}): ${err.message}. Retrying...`));
        await new Promise(resolve => setTimeout(resolve, 2000 * attempt));
      } else {
        console.log(chalk.red(`   ❌ Token Optimizer failed: ${err.message}. Falling back to original document text.`));
        return rawText; // Fallback to raw text if compression fails completely
      }
    }
  }
}
