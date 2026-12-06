import { ProviderRegistry } from '../core/registry.ts';
import { AwsProvider } from '../providers/aws/index.ts';
import { GcpProvider } from '../providers/gcp/index.ts';
import { HetznerProvider } from '../providers/hetzner/index.ts';

// Composition root: register every provider. Add a new provider here and the CLI picks it up.
export const registry = new ProviderRegistry();
registry.register(GcpProvider);
registry.register(AwsProvider);
registry.register(HetznerProvider);
