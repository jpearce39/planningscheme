/**
 * Word documents → converter → importer → database.
 * Clauses are renumbered (55 → 59 etc.) so they do not collide with the
 * other synthetic fixtures in the shared test database.
 */
import { mkdtemp, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { getSql, withServiceDb } from "@/lib/db";
import { convertDocx } from "@/lib/ingestion/word/convert";
import { splitSchemeHtml, type ExtractedScheme } from "@/lib/ingestion/word/split";
import { convertSchemes, type ConversionResult } from "@/lib/ingestion/word/classify";
import { runBundleImport } from "@/lib/ingestion/pipeline";
import { linkCouncils } from "@/lib/ingestion/councils";
import { extraCapitalCity, syntheticSchemeDocx } from "../support/scheme-docx";

// Same leading digit, so zones (3x), overlays (4x) and policy (1x) keep their meaning.
const MAP: Record<string, string> = { "55": "59", "32": "38", "15": "18", "37": "36", "52": "54" };
const renumber = (c: string) => c.replace(/^\d{2}/, (d) => MAP[d] ?? d);

describe("importing converted Word documents", () => {
  let result: ConversionResult;
  const reports: Record<string, Awaited<ReturnType<typeof runBundleImport>>> = {};

  beforeAll(async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "planthread-word-import-"));
    const docs = [
      { file: "wordalpha.docx", o: { name: "Wordalpha", gardenArea: "35", extra: extraCapitalCity(renumber), renumber } },
      { file: "wordbravo.docx", o: { name: "Wordbravo", gardenArea: "30", typographic: true, scheduleByName: true, renumber } },
      { file: "wordcharlie.docx", o: { name: "Wordcharlie", gardenArea: "30", overlookingWord: "direct views", overlookingStamp: "01/02/2020\nVC800", renumber } },
    ];
    const extracted: ExtractedScheme[] = [];
    for (const d of docs) {
      const p = path.join(dir, d.file);
      await writeFile(p, await syntheticSchemeDocx(d.o));
      const c = await convertDocx(p);
      extracted.push({ ...splitSchemeHtml(c.html, p, d.file), styles: c.styles });
    }
    result = convertSchemes(extracted, {
      sourceName: "Synthetic Word test documents", rightsStatus: "full_text_permitted", rightsNote: "Synthetic test data", variations: "include",
      councils: new Map([
        ["wordalpha", { name: "Wordalpha Synthetic Council" }],
        ["wordbravo", { name: "Wordbravo Synthetic Council" }],
        ["wordcharlie", { name: "Wordcharlie Synthetic Council" }],
      ]),
    });
    reports.statewide = await runBundleImport(getSql(), result.statewide, { trigger: "cli" });
    for (const s of result.schemes) reports[s.slug] = await runBundleImport(getSql(), s.bundle, { trigger: "cli" });
  }, 60_000);

  it("publishes every bundle without validation errors", () => {
    for (const [name, r] of Object.entries(reports)) {
      const errors = r.report?.issues.filter((i) => i.severity === "error") ?? [];
      expect(errors, name).toEqual([]);
      expect(r.status, name).toBe("published");
    }
    expect(reports.wordcharlie!.report!.totals.localVariations).toBe(1);
    expect(reports.wordbravo!.report!.totals.localVariations).toBe(0);
  });

  it("stores one shared copy of a statewide clause, used by every scheme", async () => {
    const rows = await withServiceDb((tx) => tx<{ id: string; ownerSchemeId: string | null }[]>`
      select id, owner_scheme_id from public.provisions where slug = '59.04-6'`);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.ownerSchemeId).toBeNull();
    const [v] = await withServiceDb((tx) => tx<{ contentText: string; amendmentCode: string | null; effectiveFrom: Date | null }[]>`
      select content_text, amendment_code, effective_from from public.provision_versions where provision_id = ${rows[0]!.id} and is_current`);
    expect(v!.contentText).toContain("To limit views");
    expect(v!.amendmentCode).toBe("VC910");
    const schemes = await withServiceDb((tx) => tx<{ slug: string; hasLocalVariation: boolean }[]>`
      select s.slug, sp.has_local_variation from public.scheme_provisions sp join public.planning_schemes s on s.id = sp.scheme_id
      where sp.provision_id = ${rows[0]!.id} order by s.slug`);
    expect(schemes).toEqual([
      { slug: "wordalpha", hasLocalVariation: false },
      { slug: "wordbravo", hasLocalVariation: false },
      { slug: "wordcharlie", hasLocalVariation: true },
    ]);
  });

  it("stores the differing copy against that council only", async () => {
    const [local] = await withServiceDb((tx) => tx<{ contentText: string }[]>`
      select v.content_text from public.provisions p join public.planning_schemes s on s.id = p.owner_scheme_id
      join public.provision_versions v on v.provision_id = p.id and v.is_current
      where s.slug = 'wordcharlie' and p.slug = '59.04-6-local'`);
    expect(local!.contentText).toContain("direct views");
  });

  it("tags council clauses to their scheme and links schedules to their zone", async () => {
    const rows = await withServiceDb((tx) => tx<{ scheme: string; slug: string; type: string; appliesTo: string | null }[]>`
      select s.slug as scheme, p.slug, p.provision_type::text as type, t.slug as applies_to
      from public.provisions p join public.planning_schemes s on s.id = p.owner_scheme_id
      left join public.provisions t on t.id = p.applies_to_id
      where s.slug like 'word%' and p.slug not like '%-local' order by s.slug, p.slug`);
    expect(rows).toEqual(expect.arrayContaining([
      { scheme: "wordalpha", slug: "18.01-1l", type: "local_policy", appliesTo: null },
      { scheme: "wordalpha", slug: "38.08-schedule-1", type: "zone_schedule", appliesTo: "38.08" },
      { scheme: "wordbravo", slug: "38.08-schedule-1", type: "zone_schedule", appliesTo: "38.08" },
      { scheme: "wordcharlie", slug: "02.03", type: "municipal_specific", appliesTo: null },
    ]));
    const councils = await withServiceDb((tx) => tx<{ slug: string; council: string | null }[]>`
      select s.slug, c.name as council from public.planning_schemes s left join public.councils c on c.id = s.council_id where s.slug like 'word%' order by s.slug`);
    expect(councils.map((c) => c.council)).toEqual(["Wordalpha Synthetic Council", "Wordbravo Synthetic Council", "Wordcharlie Synthetic Council"]);
  });

  it("re-importing the same output changes nothing", async () => {
    const again = await runBundleImport(getSql(), result.statewide, { trigger: "cli" });
    expect(again.report!.totals.changed).toBe(0);
    expect(again.report!.totals.added).toBe(0);
  });

  it("links schemes to councils in one transaction, changing nothing on a dry run or an unknown slug", async () => {
    const sql = getSql();
    const councilName = async () =>
      (await sql<{ name: string }[]>`select c.name from public.planning_schemes s join public.councils c on c.id = s.council_id where s.slug = 'wordalpha'`)[0]?.name;
    const row = { schemeSlug: "wordalpha", name: "Wordalpha Renamed Synthetic Council", councilSlug: "wordalpha", websiteUrl: null };

    const unknown = await linkCouncils(sql, [row, { ...row, schemeSlug: "no-such-scheme" }]);
    expect(unknown.applied).toBe(false);
    expect(unknown.unknownSchemes).toEqual(["no-such-scheme"]);
    expect(await councilName()).toBe("Wordalpha Synthetic Council");

    const dry = await linkCouncils(sql, [row], { dryRun: true });
    expect(dry.applied).toBe(false);
    expect(dry.linked).toEqual([{ scheme: "wordalpha", council: row.name, change: "unchanged" }]);
    expect(await councilName()).toBe("Wordalpha Synthetic Council");

    const real = await linkCouncils(sql, [row]);
    expect(real.applied).toBe(true);
    expect(await councilName()).toBe(row.name);
    const [audit] = await sql<{ n: number }[]>`select count(*)::int n from public.audit_logs where action = 'councils.linked'`;
    expect(audit!.n).toBeGreaterThan(0);

    await linkCouncils(sql, [{ ...row, name: "Wordalpha Synthetic Council" }]);
    expect(await councilName()).toBe("Wordalpha Synthetic Council");
  });
});
