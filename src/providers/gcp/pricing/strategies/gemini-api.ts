import type { RawSku } from '../types.ts';
import { ServicePricingStrategy } from '../strategy.ts';
import { skuUnitPriceUsd } from '../sku.ts';

// Gemini API (AEFD-7695-64FA). One flat catalog: every SKU is
// ApplicationServices / Gemini / OnDemand, priced globally.
// Rates are per-token ('count', displayed per 1M), per-second ('s', Veo/Imagen video)
// or per token-hour ('h', context-cache storage).
//
// estimate() is intentionally left to the base (unsupported): there is no monthly
// resource a Gemini deployment "holds". Cost is pure usage, and the model is metered
// across hundreds of overlapping description variants per model
// (input/output, text/image/audio/video, cached, batch, bidi, priority/flex/thinking).
// Picking one authoritative input+output rate per model would require arbitrary
// tie-breaking between these variants (e.g. "Flash" vs "Flash Lite" share a substring),
// so a faithful monthly model is not derivable from the SKU descriptions alone.
export class GeminiApiPricing extends ServicePricingStrategy {
  readonly serviceId = 'AEFD-7695-64FA';
  readonly serviceName = 'Gemini API';

  // Keep every SKU that carries a usable rate. The 6 grounding/search "free" SKUs
  // price at $0 legitimately, so they normalize as real (zero-cost) rows.
  protected isRelevant(sku: RawSku): boolean {
    return skuUnitPriceUsd(sku) >= 0 && (sku.pricingInfo?.[0]?.pricingExpression?.tieredRates?.length ?? 0) > 0;
  }
}
