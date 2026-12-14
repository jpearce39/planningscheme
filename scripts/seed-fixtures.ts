/**
 * Loads SYNTHETIC development fixtures through the real ingestion pipeline.
 *
 *   npm run db:seed:fixtures                         statewide + Nillumbik + Banyule fixtures
 *   npm run db:seed:fixtures -- --amend              also apply synthetic amendment FX-1 (creates a historical version)
 *   npm run db:seed:fixtures -- --with-community     add clearly-labelled synthetic users and discussions
 *
 * Refuses to run with NODE_ENV=production.
 */
import { randomBytes } from "node:crypto";
import { scriptSql, flag } from "./db";
import { hashPassword } from "./password";
import { runBundleImport } from "@/lib/ingestion/pipeline";
import { statewideBundle, nillumbikBundle, banyuleBundle } from "@/fixtures/synthetic";

type Sql = ReturnType<typeof scriptSql>;

async function main() {
  if (process.env.NODE_ENV === "production" && !flag("force")) throw new Error("Refusing to load synthetic fixtures in production.");
  const sql = scriptSql();
  try {
    const bundles = [
      ["statewide", statewideBundle(1)],
      ["nillumbik", nillumbikBundle()],
      ["banyule", banyuleBundle()],
    ] as const;
    for (const [name, bundle] of bundles) {
      const r = await runBundleImport(sql, bundle, { trigger: "cli" });
      console.log(`${name}: ${r.status}`, JSON.stringify(r.report?.totals ?? r.error ?? ""));
      if (r.status !== "published") console.log(JSON.stringify(r.report?.issues, null, 2));
    }
    if (flag("amend")) {
      const r = await runBundleImport(sql, statewideBundle(2), { trigger: "cli" });
      console.log(`amendment FX-1: ${r.status}`, JSON.stringify(r.report?.totals ?? ""));
    }
    if (flag("with-community")) await seedCommunity(sql);
  } finally {
    await sql.end();
  }
}

async function seedCommunity(sql: Sql) {
  const password = process.env.FIXTURE_USER_PASSWORD || randomBytes(9).toString("base64url");
  const hash = await hashPassword(password);
  const users: Record<string, string> = {};
  const people = [
    ["fixture_planner", "Synthetic Planner (fixture)"],
    ["fixture_designer", "Synthetic Designer (fixture)"],
  ] as const;
  for (const [username, display] of people) {
    const [existing] = await sql<{ id: string }[]>`select id from public.profiles where username = ${username}`;
    if (existing) {
      users[username] = existing.id;
      continue;
    }
    const [u] = await sql<{ id: string }[]>`
      insert into auth.users (email, encrypted_password, email_confirmed_at, raw_user_meta_data, created_at)
      values (${`${username}@example.invalid`}, ${hash}, now(), ${sql.json({ username, display_name: display })}, now() - interval '30 days')
      returning id`;
    await sql`update public.profiles set trust_level = 'trusted', created_at = now() - interval '30 days' where id = ${u!.id}`;
    users[username] = u!.id;
  }
  const [p55] = await sql<{ id: string }[]>`select id from public.provisions where owner_scheme_id is null and slug = '55'`;
  const [nil] = await sql<{ id: string }[]>`select id from public.councils where slug = 'nillumbik'`;
  const [ban] = await sql<{ id: string }[]>`select id from public.councils where slug = 'banyule'`;
  const create = async (author: string, title: string, body: string, scope: "statewide" | "council", councilId?: string, category = "general") => {
    await sql.begin(async (tx) => {
      const [c] = await tx<{ id: string }[]>`
        insert into public.contributions (kind, author_id, title, body, status)
        values ('discussion', ${author}, ${title}, ${body}, 'published') returning id`;
      await tx`insert into public.discussions (id, category, scope, provision_id, provision_version_id)
               values (${c!.id}, ${category}, ${scope}, ${p55!.id},
                       (select id from public.provision_versions where provision_id = ${p55!.id} and is_current))`;
      if (councilId) await tx`insert into public.discussion_councils (discussion_id, council_id) values (${c!.id}, ${councilId})`;
    });
  };
  const already = await sql`select 1 from public.contributions where title like '[Synthetic example]%' limit 1`;
  if (!already.length) {
    await create(users.fixture_planner!, "[Synthetic example] How should the fixture site analysis be presented?",
      "SYNTHETIC EXAMPLE DISCUSSION. This post is fixture content for local development. It shows a statewide discussion shared by every scheme that applies the provision.",
      "statewide");
    await create(users.fixture_designer!, "[Synthetic example] Fixture council request for further information",
      "SYNTHETIC EXAMPLE DISCUSSION. This fictional post illustrates a council-specific discussion associated with one council only.",
      "council", nil!.id, "council_rfi");
    await create(users.fixture_planner!, "[Synthetic example] Fixture permit condition wording",
      "SYNTHETIC EXAMPLE DISCUSSION. This fictional post is associated with a different council and must not appear as the first council's interpretation.",
      "council", ban!.id, "permit_conditions");
  }
  console.log(`Synthetic community content ready. Fixture users: fixture_planner, fixture_designer (emails @example.invalid). Password: ${password}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
