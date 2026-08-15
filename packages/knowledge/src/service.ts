import type { EventBus } from "@1122/events";
import type { IngestKnowledgeInput, KnowledgeResource, RetrievedKnowledge, RetrieveKnowledgeInput } from "./contracts.js";
import { KnowledgeNotFoundError } from "./errors.js";
import type { KnowledgeContentLoader } from "./loaders.js";
import type { KnowledgeMutation, KnowledgeRepository } from "./repository.js";
import { prepareKnowledge } from "./validation.js";

export class KnowledgeService {
  constructor(private readonly repository:KnowledgeRepository,private readonly loader:KnowledgeContentLoader,private readonly events:EventBus){}
  async ingest(input:IngestKnowledgeInput):Promise<KnowledgeResource>{const loaded=await this.loader.load(input.workerId,input.source);return this.publish(await this.repository.ingest(prepareKnowledge(input,loaded)));}
  async get(workerId:string,id:string):Promise<KnowledgeResource>{const value=await this.repository.findById(workerId,id);if(!value)throw new KnowledgeNotFoundError();return value;}
  versions(workerId:string,slug:string):Promise<readonly KnowledgeResource[]>{return this.repository.listVersions(workerId,slug);}
  retrieve(input:RetrieveKnowledgeInput):Promise<readonly RetrievedKnowledge[]>{return this.repository.retrieve(input);}
  async remove(workerId:string,id:string):Promise<KnowledgeResource>{return this.publish(await this.repository.remove(workerId,id));}
  private async publish(value:KnowledgeMutation):Promise<KnowledgeResource>{if(value.event)await this.events.publish(value.event);return value.resource;}
}
