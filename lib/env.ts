import "server-only";
import { z } from "zod";

const bool = z
  .enum(["true", "false", "1", "0", ""])
  .optional()
  .transform((v) => v === "true" || v === "1");

const schema = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  NEXT_PUBLIC_SITE_URL: z.string().url().default("http://localhost:3000"),
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  DATABASE_POOLED: bool,
  AUTH_PROVIDER: z.enum(["supabase", "local"]).default("local"),
  AUTH_SECRET: z.string().optional(),
  PLANTHREAD_ALLOW_LOCAL_AUTH: bool,
  NEXT_PUBLIC_SUPABASE_URL: z.string().optional(),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().optional(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().optional(),
  STORAGE_PROVIDER: z.enum(["local", "supabase"]).default("local"),
  LOCAL_STORAGE_DIR: z.string().default(".data/storage"),
  MALWARE_SCANNER: z.enum(["none", "clamav-http"]).default("none"),
  CLAMAV_SCAN_URL: z.string().optional(),
  EMAIL_PROVIDER: z.enum(["none", "resend"]).default("none"),
  RESEND_API_KEY: z.string().optional(),
  EMAIL_FROM: z.string().optional(),
  CRON_SECRET: z.string().optional(),
  AI_SUMMARIES_ENABLED: bool,
  ANTHROPIC_API_KEY: z.string().optional(),
  AI_SUMMARY_MODEL: z.string().default("claude-opus-5-5"),
  INGEST_USER_AGENT: z.string().default("PlanThread-ingest/0.1"),
  OPERATOR_NAME: z.string().optional(),
  OPERATOR_CONTACT_URL: z.string().url().optional().or(z.literal("").transform(() => undefined)),
});

export type Env = z.infer<typeof schema>;

let cached: Env | null = null;

export function env(): Env {
  if (cached) return cached;
  const parsed = schema.safeParse({ ...process.env, NEXT_PUBLIC_SITE_URL: process.env.NEXT_PUBLIC_SITE_URL || undefined });
  if (!parsed.success) {
    throw new Error(`Invalid environment configuration: ${parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`);
  }
  const e = parsed.data;
  if (e.AUTH_PROVIDER === "local") {
    if (e.NODE_ENV === "production" && !e.PLANTHREAD_ALLOW_LOCAL_AUTH) {
      throw new Error("AUTH_PROVIDER=local is a development provider and is refused in production. Configure Supabase Auth.");
    }
    if (!e.AUTH_SECRET || e.AUTH_SECRET.length < 32) {
      if (e.NODE_ENV === "production") throw new Error("AUTH_SECRET must be at least 32 characters");
      // Development convenience only: a per-process random secret (sessions reset on restart).
      e.AUTH_SECRET = devSecret();
    }
  }
  if (e.AUTH_PROVIDER === "supabase" && (!e.NEXT_PUBLIC_SUPABASE_URL || !e.NEXT_PUBLIC_SUPABASE_ANON_KEY)) {
    throw new Error("AUTH_PROVIDER=supabase requires NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY");
  }
  if (e.STORAGE_PROVIDER === "supabase" && (!e.NEXT_PUBLIC_SUPABASE_URL || !e.SUPABASE_SERVICE_ROLE_KEY)) {
    throw new Error("STORAGE_PROVIDER=supabase requires NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY");
  }
  cached = e;
  return e;
}

function devSecret(): string {
  const g = globalThis as { __ptDevSecret?: string };
  if (!g.__ptDevSecret) {
    g.__ptDevSecret = Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, "0")).join("");
    console.warn("[planthread] AUTH_SECRET not set; using an ephemeral development secret.");
  }
  return g.__ptDevSecret;
}

/** Non-secret integration status for the admin "System" page. */
export function integrationStatus() {
  const e = env();
  return {
    auth: { provider: e.AUTH_PROVIDER, developmentOnly: e.AUTH_PROVIDER === "local" },
    storage: { provider: e.STORAGE_PROVIDER },
    malwareScanner: { provider: e.MALWARE_SCANNER, configured: e.MALWARE_SCANNER === "none" ? false : !!e.CLAMAV_SCAN_URL },
    email: { provider: e.EMAIL_PROVIDER, configured: e.EMAIL_PROVIDER === "resend" ? !!e.RESEND_API_KEY && !!e.EMAIL_FROM : false },
    cron: { configured: !!e.CRON_SECRET },
    aiSummaries: { enabled: e.AI_SUMMARIES_ENABLED, configured: e.AI_SUMMARIES_ENABLED && !!e.ANTHROPIC_API_KEY, model: e.AI_SUMMARY_MODEL },
    supabase: { configured: !!e.NEXT_PUBLIC_SUPABASE_URL },
  };
}
