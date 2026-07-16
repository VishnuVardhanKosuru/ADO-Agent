import chalk from 'chalk';

export class TestPlanAgent {
  constructor(mcpClient, project) {
    this.mcpClient = mcpClient;
    this.project = project;
  }

  /**
   * Executes the creation of test plans.
   *
   * @param {Array} testPlans - Array of test plan objects extracted by Gemini
   * @returns {Promise<number>} Number of test plans created
   */
  async execute(testPlans) {
    if (!testPlans || testPlans.length === 0) return 0;

    let createdCount = 0;
    for (const tp of testPlans) {
      console.log(chalk.white(`   Creating 🧪 [Test Plan] "${tp.name}"...`));
      
      await this.mcpClient.createTestPlan(
        this.project, 
        tp.name, 
        tp.description, 
        tp.iteration, 
        tp.areaPath
      );
      
      createdCount++;
    }

    return createdCount;
  }
}
