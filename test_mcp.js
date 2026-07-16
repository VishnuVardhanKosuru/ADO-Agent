import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js';
import { getAccessToken } from './src/auth.js';
import config from './src/config.js';

async function testConnection(transportClass, urlStr) {
  try {
    const token = await getAccessToken(config);
    console.log(`\nTesting ${transportClass.name} with URL: ${urlStr}`);
    
    const transport = new transportClass(new URL(urlStr), {
      requestInit: { headers: { Authorization: `Bearer ${token}` } }
    });
    
    const client = new Client({ name: 'test', version: '1.0' }, { capabilities: {} });
    await client.connect(transport);
    
    console.log(`✅ Success!`);
    const tools = await client.listTools();
    console.log(`Tools available: ${tools.tools.length}`);
    await client.close();
  } catch (err) {
    console.log(`❌ Failed: ${err.message}`);
  }
}

async function runTests() {
  await testConnection(StreamableHTTPClientTransport, 'https://mcp.dev.azure.com/Rapid-AI-Team');
  await testConnection(SSEClientTransport, 'https://mcp.dev.azure.com/Rapid-AI-Team');
  await testConnection(SSEClientTransport, 'https://mcp.dev.azure.com/Rapid-AI-Team/sse');
}

runTests().catch(console.error);
