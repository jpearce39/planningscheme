import type { NextConfig } from "next";

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), interest-cohort=()" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  // HTTPS only in production builds (localhost development stays on http).
  ...(process.env.NODE_ENV === "production" ? [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" }] : []),
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Do not write framework-generated agent instruction files into the repository.
  agentRules: false,
  reactStrictMode: true,
  // sanitize-html is bundled, not external: it require()s htmlparser2, which is ESM-only, and
  // Node versions without require(esm) (such as some serverless runtimes) fail to load it at runtime.
  serverExternalPackages: ["postgres"],
  experimental: {
    // Bundle uploads and decision source text need more than the 1 MB default.
    // Hosting platforms cap request bodies (Vercel: 4.5 MB); larger imports use the CLI.
    serverActions: { bodySizeLimit: "4mb" },
    authInterrupts: true,
    agentUpgrade: false,
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
