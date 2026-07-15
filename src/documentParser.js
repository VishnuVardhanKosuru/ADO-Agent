import fs from 'fs/promises';
import path from 'path';
import chalk from 'chalk';

/**
 * Parses a project planning document and extracts plain text content.
 * Supports: .docx, .pdf, .md, .txt
 *
 * @param {string} filePath - Absolute or relative path to the document
 * @returns {Promise<string>} Extracted plain text content
 */
export async function parseDocument(filePath) {
  const absolutePath = path.resolve(filePath);

  // Verify file exists
  try {
    await fs.access(absolutePath);
  } catch {
    throw new Error(`File not found: ${absolutePath}`);
  }

  const ext = path.extname(absolutePath).toLowerCase();
  console.log(chalk.blue(`📄 Parsing document: ${path.basename(absolutePath)} (${ext})`));

  switch (ext) {
    case '.docx':
      return await parseDocx(absolutePath);
    case '.pdf':
      return await parsePdf(absolutePath);
    case '.md':
    case '.markdown':
      return await parseText(absolutePath);
    case '.txt':
      return await parseText(absolutePath);
    default:
      throw new Error(
        `Unsupported file format: ${ext}\nSupported formats: .docx, .pdf, .md, .txt`
      );
  }
}

/**
 * Parse DOCX files using mammoth
 */
async function parseDocx(filePath) {
  try {
    const mammoth = await import('mammoth');
    const result = await mammoth.default.extractRawText({ path: filePath });

    if (!result.value || result.value.trim().length === 0) {
      throw new Error('No text content could be extracted from the DOCX file');
    }

    // Log any conversion warnings
    if (result.messages && result.messages.length > 0) {
      const warnings = result.messages.filter(m => m.type === 'warning');
      if (warnings.length > 0) {
        console.log(chalk.yellow(`⚠️  ${warnings.length} warning(s) during DOCX parsing`));
      }
    }

    console.log(chalk.green(`✅ Extracted ${result.value.length} characters from DOCX`));
    return result.value;
  } catch (err) {
    if (err.message.includes('No text content')) throw err;
    throw new Error(`Failed to parse DOCX file: ${err.message}`);
  }
}

/**
 * Parse PDF files using pdf-parse
 */
async function parsePdf(filePath) {
  try {
    const pdfParse = (await import('pdf-parse')).default;
    const buffer = await fs.readFile(filePath);
    const data = await pdfParse(buffer);

    if (!data.text || data.text.trim().length === 0) {
      throw new Error('No text content could be extracted from the PDF file');
    }

    console.log(
      chalk.green(`✅ Extracted ${data.text.length} characters from PDF (${data.numpages} pages)`)
    );
    return data.text;
  } catch (err) {
    if (err.message.includes('No text content')) throw err;
    throw new Error(`Failed to parse PDF file: ${err.message}`);
  }
}

/**
 * Parse plain text / markdown files
 */
async function parseText(filePath) {
  try {
    const content = await fs.readFile(filePath, 'utf-8');

    if (!content || content.trim().length === 0) {
      throw new Error('The file is empty');
    }

    console.log(chalk.green(`✅ Read ${content.length} characters from text file`));
    return content;
  } catch (err) {
    if (err.message.includes('empty')) throw err;
    throw new Error(`Failed to read text file: ${err.message}`);
  }
}
