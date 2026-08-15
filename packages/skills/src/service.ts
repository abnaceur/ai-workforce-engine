import type { LoadedSkill, Skill } from "@1122/worker-protocol";

import { SkillNotFoundError } from "./errors.js";
import type { SkillFileLoader } from "./loader.js";
import type { SkillRepository } from "./repository.js";

export class SkillService {
  constructor(
    private readonly repository: SkillRepository,
    private readonly loader: SkillFileLoader,
  ) {}

  async register(definitionPath: string): Promise<LoadedSkill> {
    return this.repository.register(await this.loader.load(definitionPath));
  }

  list(): Promise<readonly Skill[]> {
    return this.repository.list();
  }

  async get(id: string): Promise<LoadedSkill> {
    const skill = await this.repository.findById(id);
    if (!skill) throw new SkillNotFoundError(id);
    return skill;
  }

  listForWorker(workerId: string): Promise<readonly Skill[]> {
    return this.repository.listForWorker(workerId);
  }

  async assign(workerId: string, skillId: string): Promise<void> {
    await this.repository.assign(workerId, skillId);
  }

  async unassign(workerId: string, skillId: string): Promise<void> {
    await this.repository.unassign(workerId, skillId);
  }
}
