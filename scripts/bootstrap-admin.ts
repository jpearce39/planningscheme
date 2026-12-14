/**
 * Grants the administrator role to an account.
 *
 *   npm run admin:bootstrap -- --email you@example.org
 *
 * Supabase Auth: register in the app first, then run this to grant the role.
 * Local development auth: if the account does not exist it is created with a
 * random password printed once (or ADMIN_PASSWORD if set). There is no
 * default password.
 */
import { randomBytes } from "node:crypto";
import { scriptSql, arg } from "./db";
import { hashPassword } from "./password";

async function main() {
  const email = (arg("email") ?? process.env.ADMIN_EMAIL ?? "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("Usage: npm run admin:bootstrap -- --email you@example.org");
  const sql = scriptSql();
  try {
    let [user] = await sql<{ id: string }[]>`select id from auth.users where lower(email) = ${email}`;
    if (!user) {
      if ((process.env.AUTH_PROVIDER ?? "local") !== "local") {
        throw new Error("No account with that email. Register in the app first, then rerun this command.");
      }
      const password = process.env.ADMIN_PASSWORD || randomBytes(12).toString("base64url");
      if (password.length < 12) throw new Error("ADMIN_PASSWORD must be at least 12 characters.");
      const username = (arg("username") ?? "admin").toLowerCase();
      [user] = await sql<{ id: string }[]>`
        insert into auth.users (email, encrypted_password, email_confirmed_at, raw_user_meta_data)
        values (${email}, ${await hashPassword(password)}, now(), ${sql.json({ username, display_name: "Administrator" })})
        returning id`;
      console.log(`Created local account ${email} (username @${username}).`);
      if (!process.env.ADMIN_PASSWORD) console.log(`Generated password (shown once): ${password}`);
    }
    await sql`insert into public.user_roles (user_id, role) values (${user!.id}, 'admin') on conflict do nothing`;
    await sql`insert into public.user_roles (user_id, role) values (${user!.id}, 'moderator') on conflict do nothing`;
    await sql`update public.profiles set trust_level = 'trusted', trust_locked = true where id = ${user!.id}`;
    await sql`insert into public.audit_logs (actor_id, action, entity_type, entity_id, details)
              values (null, 'role.bootstrap_admin', 'user', ${user!.id}, ${sql.json({ via: "cli" })})`;
    console.log(`Granted admin and moderator roles to ${email}.`);
  } finally {
    await sql.end();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
