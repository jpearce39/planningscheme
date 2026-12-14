import { randomBytes } from "node:crypto";
import { getSql, withServiceDb } from "@/lib/db";

let n = 0;

/** Creates a verified user directly (test only). Trust level defaults to trusted so posts publish immediately. */
export async function createUser(opts: { trust?: "new" | "trusted"; role?: "moderator" | "admin"; verified?: boolean; ageDays?: number } = {}) {
  const username = `t_${Date.now().toString(36)}_${(n++).toString(36)}_${randomBytes(2).toString("hex")}`;
  return withServiceDb(async (tx) => {
    const [u] = await tx<{ id: string }[]>`
      insert into auth.users (email, encrypted_password, email_confirmed_at, raw_user_meta_data, created_at)
      values (${`${username}@example.invalid`}, 'x', ${opts.verified === false ? null : new Date()}, ${tx.json({ username, display_name: username })},
              now() - make_interval(days => ${opts.ageDays ?? 30}))
      returning id`;
    await tx`update public.profiles set trust_level = ${opts.trust ?? "trusted"}, created_at = now() - make_interval(days => ${opts.ageDays ?? 30}) where id = ${u!.id}`;
    if (opts.role) await tx`insert into public.user_roles (user_id, role) values (${u!.id}, ${opts.role})`;
    return { id: u!.id, username };
  });
}

export async function idOf(query: TemplateStringsArray, ...args: unknown[]): Promise<string> {
  const rows = await getSql()(query, ...(args as never[]));
  const r = rows[0] as { id?: string } | undefined;
  if (!r?.id) throw new Error("not found");
  return r.id;
}

export async function provisionInScheme(schemeSlug: string, slug: string) {
  const [r] = await getSql()<{ schemeId: string; provisionId: string; councilId: string | null; versionId: string | null }[]>`
    select s.id as scheme_id, p.id as provision_id, s.council_id,
           (select v.id from public.provision_versions v where v.provision_id = p.id and v.is_current) as version_id
    from public.scheme_provisions sp
    join public.planning_schemes s on s.id = sp.scheme_id
    join public.provisions p on p.id = sp.provision_id
    where s.slug = ${schemeSlug} and sp.slug = ${slug}`;
  if (!r) throw new Error(`no ${slug} in ${schemeSlug}`);
  return r;
}
