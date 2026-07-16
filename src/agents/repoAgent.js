import chalk from 'chalk';

export class RepoAgent {
  constructor(mcpClient, project) {
    this.mcpClient = mcpClient;
    this.project = project;
  }

  /**
   * Executes the creation of repositories.
   *
   * @param {Array} repositories - Array of repository objects extracted by Gemini
   * @param {Map} repoIdMap - Map to store repo names to their IDs for subsequent pipelines
   * @returns {Promise<number>} Number of repositories created
   */
  async execute(repositories, repoIdMap) {
    if (!repositories || repositories.length === 0) return 0;

    let createdCount = 0;
    for (const repo of repositories) {
      console.log(chalk.white(`   Creating 📦 [Repository] "${repo.name}"...`));
      
      const repoId = await this.mcpClient.createRepository(this.project, repo.name);
      
      if (repoId) {
        repoIdMap.set(repo.name, repoId);
      }
      createdCount++;
    }

    return createdCount;
  }
}
