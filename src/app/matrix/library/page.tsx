import Image from "next/image";
import { MatrixMemberPage } from "@/components/matrix-member-pages";
import { readCatalogue, scriptMarket } from "@/lib/matrix-script-market";
import { libraryPath } from "@/lib/matrix-web/auth";

export const dynamic = "force-dynamic";
export const metadata = { title: "Script Library", robots: { index: false, follow: false } };

const titles = {
  mining: "Mining",
  woodcutting: "Woodcutting",
  thieving: "Thieving",
  "account-builder": "Account Builder",
  wintertodt: "Wintertodt",
  "motherlode-mine": "Motherlode Mine",
} as const;

async function library(account: string) {
  try {
    const scripts = await readCatalogue(scriptMarket(), account);
    if (!scripts.length) return <p className="text-muted">No scripts have been published yet.</p>;
    return (
      <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {scripts.map(script => (
          <li key={script.script} className="overflow-hidden rounded-xl border border-white/12 bg-surface">
            {script.image && <Image src={script.image} width={180} height={80} alt="" unoptimized
              className="aspect-[9/4] w-full object-cover [image-rendering:pixelated]" />}
            <div className="p-5">
              <h2 className="text-xl font-semibold">{titles[script.script] ?? script.script}</h2>
              <div className="mt-3 flex items-center justify-between gap-2">
                <span className={script.available ? "font-medium text-accent" : "font-medium text-muted"}>{script.available ? "Available" : "No access"}</span>
                <span className="text-sm tabular-nums text-muted">{script.version}</span>
              </div>
            </div>
          </li>
        ))}
      </ul>
    );
  } catch {
    return <p role="status" className="text-muted">The script library is temporarily unavailable.</p>;
  }
}

export default function MatrixLibrary() {
  return <MatrixMemberPage path={libraryPath} title="Script Library">{library}</MatrixMemberPage>;
}
