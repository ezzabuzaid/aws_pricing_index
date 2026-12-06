import type { PricingProvider } from './interfaces.ts';

export class ProviderRegistry {
  readonly #providers = new Map<string, PricingProvider>();

  register(provider: PricingProvider): this {
    this.#providers.set(provider.id, provider);
    return this;
  }

  get(id: string): PricingProvider {
    const provider = this.#providers.get(id);
    if (!provider) throw new Error(`No provider registered: ${id}`);
    return provider;
  }

  has(id: string): boolean {
    return this.#providers.has(id);
  }

  all(): PricingProvider[] {
    return [...this.#providers.values()];
  }

  ids(): string[] {
    return [...this.#providers.keys()];
  }
}
