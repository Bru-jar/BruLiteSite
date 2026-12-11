import { requireAdminPage } from "@/lib/admin-page";
import { scriptMarket } from "@/lib/matrix-script-market";
import { PageHeader } from "@/components/ui";

const endpoint = "/api/admin/matrix-scripts";
const input = "rounded border border-border bg-surface px-2 py-1";
const form = "flex flex-wrap items-end gap-3";

export const metadata = { title: "Matrix scripts" };
export const dynamic = "force-dynamic";

export default async function MatrixScriptsPage({ searchParams }: { searchParams: Promise<{ saved?: string }> }) {
  await requireAdminPage();
  const saved = (await searchParams).saved === "1";
  const list = async () => {
    const market = scriptMarket();
    return market.sql`
      SELECT l.id, l.published_version, r.version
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
          const published = version !== null && row.published_version === version;
          return <li key={script + ":" + (version ?? "")} className="flex flex-wrap items-center gap-3">
            <span>{script} {version ?? "has no releases"} {published && "· Published"}</span>
            {version && <form action={endpoint} method="post">
              <input type="hidden" name="script" value={script} />
              <input type="hidden" name="version" value={version} />
              <button className={input} name="action" value={published ? "withdraw" : "publish"}>
                {published ? "Withdraw" : "Publish"}
              </button>
            </form>}
          </li>;
        })}
      </ul>
    </section>
    <section className="space-y-3" aria-labelledby="access-heading">
      <h2 id="access-heading" className="text-lg font-semibold">Account access</h2>
      <form action={endpoint} method="post" className={form}>
        <label className="grid gap-1">Matrix account Discord ID <input className={input} name="account" pattern="[0-9]{17,20}" required /></label>
        <label className="grid gap-1">Script <select className={input} name="script"><option value="mining">Mining</option>
          <option value="woodcutting">Woodcutting</option></select></label>
        <label className="grid gap-1">Expiry date (UTC, optional) <input className={input} type="date" name="expires" /></label>
        <button className={input} name="action" value="grant">Grant access</button>
        <button className={input} name="action" value="revoke">Revoke access</button>
      </form>
    </section>
  </div>;
}
