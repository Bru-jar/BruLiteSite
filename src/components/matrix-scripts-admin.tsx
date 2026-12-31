import { ScriptAccess } from "./script-access";
import { ScriptReleases, type ScriptGroup } from "./script-releases";
import { candidateScripts, isCandidateScript } from "@/lib/matrix-script-package";
import { scriptMarket } from "@/lib/matrix-script-market";
import { PageHeader } from "@/components/ui";

import names from "@/lib/matrix-quest-names.json";

// QuestTab.catalogForModule(SCENE_QUALIFICATION_SHA256), keyed by signed package ID.
function label(id: string, fallback = id) {
  return Object.hasOwn(names, id) ? names[id as keyof typeof names] : fallback;
}

const input = "rounded border border-border bg-surface px-2 py-1";
const form = "flex flex-wrap items-end gap-3";

export async function MatrixScriptsAdmin({ endpoint, saved }: { endpoint: string; saved: boolean }) {
  const list = async () => {
    const market = scriptMarket();
    return market.sql`
      SELECT l.id, to_jsonb(l)->>'artwork_digest' AS artwork_digest, l.published_version, l.development_version, r.version
      FROM matrix_scripts.listings l
      LEFT JOIN matrix_scripts.releases r ON r.script_id = l.id
      ORDER BY l.id, r.created_at DESC`;
  };
  let rows;
  try { rows = await list(); }
  catch {
    return <div><PageHeader title="Matrix scripts" subtitle="Publishing and account access" />
      <p role="alert">The Matrix script marketplace is unavailable.</p></div>;
  }

  const groups = new Map<string, ScriptGroup>();
  for (const row of rows) {
    const id = String(row.id);
    let group = groups.get(id);
    if (!group) {
      group = {
        id, customArtwork: Boolean(row.artwork_digest), title: label(id), canTest: id.startsWith("quest-") || isCandidateScript(id),
        published: null, candidate: null, history: [],
      };
      groups.set(id, group);
    }
    if (!row.version) continue;
    const version = String(row.version);
    if (row.published_version === version) group.published = version;
    if (row.development_version === version) group.candidate = version;
    if (version !== group.published && version !== group.candidate) group.history.push(version);
  }

  return <div className="space-y-8">
    <PageHeader title="Matrix scripts" subtitle="Publishing and account access" />
    <nav aria-label="Script management" className="flex flex-wrap gap-x-5 gap-y-2 text-sm text-primary">
      <a className="hover:underline" href="#versions-heading">Releases</a>
      <a className="hover:underline" href="#candidate-heading">Candidate access</a>
      <a className="hover:underline" href="#access-heading">Account access</a>
    </nav>
    {saved && <p role="status">Marketplace update saved.</p>}
    <section className="space-y-3" aria-labelledby="upload-heading">
      <h2 id="upload-heading" className="text-lg font-semibold">Upload a draft</h2>
      <form action={endpoint} method="post" encType="multipart/form-data" className={form}>
        <input type="hidden" name="action" value="upload" />
        <label className="grid gap-1">Script JAR <input className={input} type="file" name="jar" accept=".jar" required /></label>
        <label className="grid gap-1">Manifest <input className={input} type="file" name="manifest" required /></label>
        <label className="grid gap-1">Signature <input className={input} type="file" name="signature" required /></label>
        <button className={input} type="submit">Upload draft</button>
      </form>
    </section>
    <ScriptReleases groups={Array.from(groups.values())} endpoint={endpoint} />
    <ScriptAccess endpoint={endpoint} candidates={candidateScripts}
      listings={Array.from(groups.values(), ({ id, published, candidate }) => ({
        id, title: label(id, id.replaceAll("-", " ")), published, candidate,
      })).sort((a, b) => a.title.localeCompare(b.title, "en"))} />
  </div>;
}
