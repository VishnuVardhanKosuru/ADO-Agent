import https from 'https';
import fs from 'fs';
import http from 'http';
import crypto from 'crypto';
import querystring from 'querystring';
import { exec } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';
import chalk from 'chalk';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const tenantId = "2f2180dc-e652-45f1-b0d5-676060cf1071";
const clientId = "04b07795-8ddb-461a-bbee-02f9e1bf7b46";
const redirectUri = "http://localhost:8400/";
const scope = "https://mcp.dev.azure.com/.default";
const configPath = path.join(__dirname, '..', 'token.json');

function base64url(buffer) {
  return buffer.toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=/g, '');
}

/**
 * Executes the interactive auth flow to acquire a new token.
 */
function acquireNewToken() {
  return new Promise((resolve, reject) => {
    const verifier = base64url(crypto.randomBytes(32));
    const challenge = base64url(crypto.createHash('sha256').update(verifier).digest());

    const server = http.createServer((req, res) => {
      const urlObj = new URL(req.url, `http://${req.headers.host}`);
      const code = urlObj.searchParams.get('code');
      
      if (code) {
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end("<html><body style='font-family:sans-serif;text-align:center;padding-top:50px;'><h2>Authentication Successful!</h2><p>You can close this window now and return to your terminal.</p></body></html>");
        
        server.close();
        
        exchangeCode(code, verifier).then(resolve).catch(reject);
      } else {
        res.writeHead(400);
        res.end("No code received.");
      }
    });

    server.listen(8400, () => {
      const authUrl = `https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/authorize?` +
        `client_id=${clientId}&` +
        `response_type=code&` +
        `redirect_uri=${encodeURIComponent(redirectUri)}&` +
        `scope=${encodeURIComponent(scope)}&` +
        `code_challenge=${challenge}&` +
        `code_challenge_method=S256`;

      console.log(chalk.bold.yellow("\n======================================================================"));
      console.log(chalk.bold.yellow("ACTION REQUIRED: Open this URL in your browser to sign in:"));
      console.log(chalk.cyan(authUrl));
      console.log(chalk.bold.yellow("======================================================================\n"));
      
      const startCmd = process.platform === 'win32' ? 'start ""' : process.platform === 'darwin' ? 'open' : 'xdg-open';
      exec(`${startCmd} "${authUrl}"`);
    });
  });
}

/**
 * Exchanges the auth code for an access token.
 */
function exchangeCode(code, verifier) {
  return new Promise((resolve, reject) => {
    const postData = querystring.stringify({
      grant_type: "authorization_code",
      client_id: clientId,
      code: code,
      redirect_uri: redirectUri,
      code_verifier: verifier
    });

    const options = {
      hostname: 'login.microsoftonline.com',
      path: `/${tenantId}/oauth2/v2.0/token`,
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Content-Length': Buffer.byteLength(postData)
      }
    };

    const req = https.request(options, (res) => {
      let body = '';
      res.on('data', (chunk) => body += chunk);
      res.on('end', () => {
        const parsed = JSON.parse(body);
        if (res.statusCode === 200) {
          const token = parsed.access_token;
          console.log(chalk.green("   ✅ Token retrieved successfully!"));

          const tokenData = {
            "access_token": token,
            "retrieved_at": new Date().toISOString()
          };
          fs.writeFileSync(configPath, JSON.stringify(tokenData, null, 2), 'utf8');
          resolve(token);
        } else {
          reject(new Error(`Token exchange failed: ${JSON.stringify(parsed)}`));
        }
      });
    });

    req.on('error', (e) => {
      reject(e);
    });
    
    req.write(postData);
    req.end();
  });
}

/**
 * Checks if token exists and is still reasonably fresh.
 * @returns {string|null} The token or null if it needs refreshing.
 */
function getCachedToken() {
  if (!fs.existsSync(configPath)) {
    return null;
  }
  
  try {
    const data = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    
    if (data && data.access_token) {
      // Decode JWT to check expiry
      const parts = data.access_token.split('.');
      if (parts.length === 3) {
        const payload = JSON.parse(Buffer.from(parts[1], 'base64').toString());
        const expiryTime = payload.exp * 1000; // convert to ms
        const currentTime = Date.now();
        
        // Add 5 minutes buffer
        if (currentTime >= (expiryTime - 300000)) {
          console.log(chalk.yellow('   ⚠️  Cached token has expired. Requesting a new one...'));
          return null;
        }
      }
      return data.access_token;
    }
  } catch (err) {
    console.log(chalk.yellow('   ⚠️  Failed to read or parse cached token, will require fresh login.'));
  }
  
  return null;
}

/**
 * Acquires a fresh (or cached) Entra ID access token for Azure DevOps.
 *
 * @param {Object} cfg - Config object from config.js
 * @returns {Promise<string>} Bearer token string
 */
export async function getAccessToken(cfg) {
  let token = getCachedToken();
  
  if (token) {
    console.log(chalk.dim('   Auth: Using cached token from token.json'));
    return token;
  }
  
  console.log(chalk.dim('   Auth: Interactive browser login required'));
  return await acquireNewToken();
}

/**
 * Resets the cached credential (useful for testing or re-initialization).
 */
export function resetCredential() {
  if (fs.existsSync(configPath)) {
    fs.unlinkSync(configPath);
  }
}
