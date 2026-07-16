import chalk from 'chalk';

export class PipelineAgent {
  constructor(mcpClient, project) {
    this.mcpClient = mcpClient;
    this.project = project;
  }

  /**
   * Executes the creation of pipelines.
   *
   * @param {Array} pipelines - Array of pipeline objects extracted by Gemini
   * @param {Map} repoIdMap - Map of repository names to their GUIDs
   * @returns {Promise<number>} Number of pipelines created
   */
  async execute(pipelines, repoIdMap) {
    if (!pipelines || pipelines.length === 0) return 0;

    let createdCount = 0;
    for (const pipe of pipelines) {
      console.log(chalk.white(`   Creating 🚀 [Pipeline] "${pipe.name}"...`));
      
      const repoGuid = repoIdMap.get(pipe.repositoryName) || null;
      await this.mcpClient.createPipeline(
        this.project, 
        pipe.name, 
        pipe.folder, 
        pipe.yamlPath, 
        pipe.repositoryName, 
        repoGuid
      );
      
      createdCount++;
    }

    return createdCount;
  }
}
