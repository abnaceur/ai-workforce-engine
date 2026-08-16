import type {
  SocialProviderDescriptor,
  SocialPublishingProvider,
} from "./contracts.js";
import { SocialPublishingError } from "./errors.js";
import { validateDescriptor } from "./validation.js";

export class SocialProviderRegistry {
  private readonly providers = new Map<string, SocialPublishingProvider>();

  register(provider: SocialPublishingProvider): void {
    validateDescriptor(provider.descriptor);
    if (this.providers.has(provider.descriptor.id))
      throw new SocialPublishingError(
        "SOCIAL_PROVIDER_INVALID",
        `Social provider ${provider.descriptor.id} is already registered`,
      );
    this.providers.set(provider.descriptor.id, provider);
  }

  resolve(id: string): SocialPublishingProvider {
    const provider = this.providers.get(id);
    if (!provider)
      throw new SocialPublishingError(
        "SOCIAL_PROVIDER_NOT_FOUND",
        `Social provider ${id} is not registered`,
      );
    return provider;
  }

  list(): readonly SocialProviderDescriptor[] {
    return Object.freeze(
      [...this.providers.values()]
        .map(({ descriptor }) => Object.freeze({ ...descriptor }))
        .sort((left, right) => left.id.localeCompare(right.id)),
    );
  }
}
