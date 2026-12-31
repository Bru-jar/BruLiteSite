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
      SELECT l.id, l.published_version, l.development_version, r.version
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

  return <div className="space-y-8">
    <PageHeader title="Matrix scripts" subtitle="Publishing and account access" />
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
    <section className="space-y-3" aria-labelledby="versions-heading">
      <h2 id="versions-heading" className="text-lg font-semibold">Releases</h2>
      <ul className="space-y-2">
        {rows.map(row => {
          const script = String(row.id);
          const version = row.version ? String(row.version) : null;
          const testing = version !== null && row.development_version === version;
          const published = version !== null && row.published_version === version;
          return <li key={script + ":" + (version ?? "")} className="flex flex-wrap items-center gap-3">
            <span>{label(script)} {version ?? "has no releases"} {testing && "Development "} {published && "· Published"}</span>
            {version && <form action={endpoint} method="post">
              <input type="hidden" name="script" value={script} />
              <input type="hidden" name="version" value={version} />
              {(script.startsWith("quest-") || isCandidateScript(script)) && !published &&
                <button className={input} name="action" value={testing ? "end-development" : "develop"}>
                  {testing ? "Stop testing" : "Release to testers"}
                </button>}
              <button className={input} name="action" value={published ? "withdraw" : "publish"}>
                {published ? "Withdraw" : "Publish"}
              </button>
            </form>}
          </li>;
        })}
      </ul>
    </section>
    <section className="space-y-3" aria-labelledby="candidate-heading">
      <h2 id="candidate-heading" className="text-lg font-semibold">Candidate access</h2>
      <p>Grant each script separately for the selected version. Published access stays separate.</p>
      {candidateScripts.map(script => {
        const version = rows.find(row => row.id === script)?.development_version;
        return <form key={script} action={endpoint} method="post" className={form}>
          <span>{script} · {version || "No candidate"}</span>
          <input type="hidden" name="script" value={script} />
          <input type="hidden" name="version" value={version ?? ""} />
          <label className="grid gap-1">Matrix account Discord ID <input className={input} name="account" pattern="[0-9]{17,20}" required /></label>
          <label className="grid gap-1">Expiry date (UTC, optional) <input className={input} type="date" name="expires" /></label>
          <button className={input} name="action" value="grant-candidate" disabled={!version}>Grant candidate</button>
          <button className={input} name="action" value="revoke-candidate">Revoke candidate</button>
        </form>;
      })}
    </section>
    <section className="space-y-3" aria-labelledby="access-heading">
      <h2 id="access-heading" className="text-lg font-semibold">Account access</h2>
      <p>Quest testers receive the development version when available. Grant access returns them to published releases.</p>
      <form action={endpoint} method="post" className={form}>
        <label className="grid gap-1">Matrix account Discord ID <input className={input} name="account" pattern="[0-9]{17,20}" required /></label>
        <label className="grid gap-1">Script <select className={input} name="script">
          {Array.from(new Set(rows.map(row => String(row.id)))).map(id =>
            <option key={id} value={id}>{label(id, id.replaceAll("-", " "))}</option>)}
        </select></label>
        <label className="grid gap-1">Expiry date (UTC, optional) <input className={input} type="date" name="expires" /></label>
        <button className={input} name="action" value="grant">Grant access</button>
        <button className={input} name="action" value="grant-test">Grant quest tester access</button>
        <button className={input} name="action" value="revoke">Revoke access</button>
      </form>
    </section>
  </div>;
}
