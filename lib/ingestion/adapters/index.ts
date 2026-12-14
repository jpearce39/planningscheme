import type { SourceAdapter } from "../types";
import { htmlDocumentAdapter } from "./html-document";
import { ckanRegistryAdapter } from "./ckan-registry";

/**
 * Registered source adapters. The "manual-bundle" route (admin upload and
 * `npm run ingest -- --file`) bypasses adapters and feeds the pipeline a
 * bundle directly.
 */
export const ADAPTERS: Record<string, SourceAdapter> = {
  [htmlDocumentAdapter.id]: htmlDocumentAdapter,
  [ckanRegistryAdapter.id]: ckanRegistryAdapter,
};
