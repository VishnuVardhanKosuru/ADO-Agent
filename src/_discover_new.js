import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import config from './config.js';

const transport = new StdioClientTransport({
  command: config.npxCommand,
  args: ['-y', '@azure-devops/mcp', config.organization, '--authentication', 'pat'],
  env: { ...process.env, PERSONAL_ACCESS_TOKEN: config.pat },
});

const client = new Client({ name: 'schema-discovery', version: '1.0.0' }, { capabilities: {} });
await client.connect(transport);

try {
  const result = await client.listTools();
  
  const relevantTools = result.tools.filter(t => 
    t.name.includes('git') || 
    t.name.includes('repo') || 
    t.name.includes('build') || 
    t.name.includes('pipeline') || 
    t.name.includes('test')
  );

  console.log("Found relevant tools:");
  for (const t of relevantTools) {
    console.log(`\n--- Tool: ${t.name} ---`);
    console.log(t.description?.substring(0, 100));
    console.log("Schema:", JSON.stringify(t.inputSchema.properties, null, 2));
  }
} catch (err) {
  console.error(err);
}

await client.close();
process.exit(0);
