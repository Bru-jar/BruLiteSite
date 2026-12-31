"use client";

import { ScriptArtwork } from "./script-artwork";
import { useState } from "react";

export type ScriptGroup = {
  id: string;
  title: string;
  canTest: boolean;
  customArtwork: boolean;
  published: string | null;
  candidate: string | null;
  history: string[];
};

const button = "rounded border border-border bg-surface px-3 py-1 hover:border-primary";

export function searchReleases(groups: ScriptGroup[], search: string) {
  const terms = search.trim().toLowerCase().split(/\s+/);
  return groups.flatMap(group => {
    const identity = [group.title, group.id, group.id.replaceAll("-", " ")].join(" ").toLowerCase();
    const remaining = terms.filter(term => !identity.includes(term));
    if (!remaining.length) return [{ group, history: group.history, expand: false }];
    const matches = (version: string) => remaining.every(term => version.toLowerCase().includes(term));
    const history = group.history.filter(matches);
    if (!history.length && ![group.published, group.candidate].some(v => v && matches(v))) return [];
    return [{ group, history, expand: true }];
  });
}

export function ScriptReleases({ groups, endpoint }: { groups: ScriptGroup[]; endpoint: string }) {
  const [search, setSearch] = useState("");
  const results = searchReleases(groups, search);

  return <section className="space-y-3" aria-labelledby="versions-heading">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 id="versions-heading" className="text-lg font-semibold">Releases</h2>
      <input type="search" aria-label="Search releases by script, ID or version"
        placeholder="Search script, ID or version" value={search} onChange={e => setSearch(e.target.value)}
        className="w-full rounded border border-border bg-surface px-3 py-2 sm:w-80" />
    </div>
    {!results.length && <p role="status">{groups.length ? "No releases match your search." : "No scripts available."}</p>}
    {results.map(({ group, history, expand }) => {
      const { id, title, published, candidate, canTest } = group;
      function release(version: string) {
        const live = version === published;
        const testing = version === candidate;
        return <form key={version} action={endpoint} method="post" aria-label={title + " " + version}
          className="flex flex-wrap items-center gap-2 border-t border-border py-2 text-sm">
          <input type="hidden" name="script" value={id} />
          <input type="hidden" name="version" value={version} />
          <span className="font-mono">{version}</span>
          {live && <span className="rounded bg-primary/10 px-2 text-primary">Published</span>}
          {testing && <span className="rounded bg-sky-400/10 px-2 text-sky-300">Candidate</span>}
          <div className="ml-auto flex flex-wrap gap-2">
            {canTest && !live &&
              <button className={button} name="action" value={testing ? "end-development" : "develop"}>
                {testing ? "Stop testing" : "Release to testers"}
              </button>}
            <button className={button} name="action" value={live ? "withdraw" : "publish"}>
              {live ? "Withdraw" : "Publish"}
            </button>
          </div>
        </form>;
      }
      return <article key={id} className="rounded-lg border border-border bg-surface px-4 py-2">
        <h3 className="py-1 font-semibold">{title}
          {title !== id && <span className="ml-2 text-sm font-normal text-muted">{id}</span>}
        </h3>
        {!id.startsWith("quest-") && <ScriptArtwork id={id} custom={group.customArtwork} endpoint={endpoint} />}
        {published && release(published)}
        {candidate && candidate !== published && release(candidate)}
        {!published && !candidate && <p className="py-1 text-sm text-muted">
          {history.length ? "No published or candidate version" : "No releases"}
        </p>}
        {history.length > 0 && <details key={expand ? search : "history"} open={expand} className="border-t border-border">
          <summary className="cursor-pointer py-2 text-sm text-muted hover:text-primary">
            Version history ({history.length}{expand && " of " + group.history.length})
          </summary>
          {history.map(release)}
        </details>}
      </article>;
    })}
  </section>;
}
