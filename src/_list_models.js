import { GoogleGenerativeAI } from '@google/generative-ai';
import config from './config.js';

const genAI = new GoogleGenerativeAI(config.geminiApiKey);

async function run() {
  try {
    const models = await genAI.models;
    // Wait, the new SDK might not have genAI.models like that, wait let's just make a REST call
  } catch (e) {
    console.log(e.message);
  }
}
run();
