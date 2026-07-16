import chalk from 'chalk';

export class WikiAgent {
  constructor(mcpClient, project) {
    this.mcpClient = mcpClient;
    this.project = project;
  }

  /**
   * Executes the creation of wiki pages.
   *
   * @param {Array} wikis - Array of wiki objects extracted by Gemini
   * @returns {Promise<number>} Number of wiki pages created
   */
  async execute(wikis) {
    if (!wikis || wikis.length === 0) return 0;

    let createdCount = 0;
    for (const wiki of wikis) {
      console.log(chalk.white(`   Creating 📝 [Wiki] "${wiki.title}"...`));
      
      await this.mcpClient.createWikiPage(
        this.project, 
        wiki.title, 
        wiki.content, 
        wiki.path
      );
      
      createdCount++;
    }

    return createdCount;
  }
}
