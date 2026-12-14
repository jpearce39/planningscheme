import { z } from "zod";

/**
 * The PlanThread import bundle: the normalised format every source adapter
 * produces and the pipeline consumes. Administrators can also upload a
 * bundle directly (manual import).
 */
const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const provisionTypes = ["vpp", "statewide", "local_policy", "municipal_specific", "zone_schedule", "overlay_schedule", "incorporated_document", "other"] as const;

export const bundleProvisionSchema = z.object({
  /** Stable reference within the bundle, e.g. "state:55" or "local:32.08-schedule-1". */
  ref: z.string().min(1).max(200),
  scope: z.enum(["statewide", "local"]),
  clauseNumber: z.string().max(40).nullable().optional(),
  slug: z.string().regex(/^[a-z0-9]+([.\-][a-z0-9]+)*$/).max(120).optional(),
  title: z.string().min(1).max(400),
  type: z.enum(provisionTypes),
  parentRef: z.string().nullable().optional(),
  appliesToRef: z.string().nullable().optional(),
  scheduleNumber: z.string().max(20).nullable().optional(),
  sourceUrl: z.string().url().nullable().optional(),
  sourceIdentifier: z.string().max(200).nullable().optional(),
  availability: z.enum(["full_text", "excerpt", "metadata_only"]),
  html: z.string().max(2_000_000).nullable().optional(),
  amendmentCode: z.string().max(60).nullable().optional(),
  effectiveFrom: dateStr.nullable().optional(),
  effectiveCertainty: z.enum(["known", "approximate", "unknown"]).default("unknown"),
  relationships: z.array(z.object({ toRef: z.string(), type: z.enum(["references", "related", "supersedes"]) })).max(50).default([]),
});
export type BundleProvision = z.infer<typeof bundleProvisionSchema>;

export const bundleSchema = z.object({
  format: z.literal("planthread-bundle/1"),
  synthetic: z.boolean().default(false),
  completeness: z.enum(["complete", "partial"]).default("partial"),
  source: z.object({
    name: z.string().min(1),
    url: z.string().url().nullable().optional(),
    retrievedAt: z.string().datetime().nullable().optional(),
    rightsStatus: z.enum(["unknown", "metadata_only", "excerpts_only", "full_text_permitted"]),
    rightsNote: z.string().max(2000).nullable().optional(),
  }),
  scheme: z
    .object({
      slug: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/),
      name: z.string().min(3),
      schemeCode: z.string().max(40).nullable().optional(),
      authority: z.object({ name: z.string().min(2), type: z.enum(["municipal_council", "minister", "other_authority"]) }).nullable().optional(),
      council: z.object({ slug: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/), name: z.string().min(2), websiteUrl: z.string().url().nullable().optional() }).nullable().optional(),
      officialSourceUrl: z.string().url().nullable().optional(),
      currentAmendmentCode: z.string().max(60).nullable().optional(),
      metadataVerified: z.boolean().default(false),
    })
    .nullable(),
  amendments: z
    .array(z.object({
      code: z.string().min(1).max(60),
      scope: z.enum(["statewide", "scheme"]),
      title: z.string().max(400).nullable().optional(),
      gazettalDate: dateStr.nullable().optional(),
      dateCertainty: z.enum(["known", "approximate", "unknown"]).default("unknown"),
      sourceUrl: z.string().url().nullable().optional(),
    }))
    .default([]),
  provisions: z.array(bundleProvisionSchema).max(20000),
});
export type ImportBundle = z.infer<typeof bundleSchema>;

/** A scheme registry record discovered from an authoritative source. */
export interface RegistryRecord {
  slug: string;
  name: string;
  schemeCode?: string | null;
  authorityName?: string | null;
  authorityType?: "municipal_council" | "minister" | "other_authority";
  councilName?: string | null;
  councilSlug?: string | null;
  officialSourceUrl?: string | null;
  currentAmendmentCode?: string | null;
}

export interface SourceAdapter {
  readonly id: string;
  readonly description: string;
  /** Discovers planning schemes (registry import). */
  discoverSchemes?(ctx: AdapterContext): Promise<RegistryRecord[]>;
  /** Produces an import bundle for one scheme (or statewide content when schemeSlug is null). */
  fetchBundle?(ctx: AdapterContext, schemeSlug: string | null): Promise<ImportBundle>;
}

export interface AdapterContext {
  config: Record<string, unknown>;
  userAgent: string;
  minIntervalMs: number;
  log: (level: "info" | "warning" | "error", code: string, message: string, context?: Record<string, unknown>) => void;
}
