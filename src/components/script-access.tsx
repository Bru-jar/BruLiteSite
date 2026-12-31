"use client";

import { useState } from "react";

type Listing = { id: string; title: string; published: string | null; candidate: string | null };

const field = "grid min-w-0 gap-1.5 text-sm font-medium";
const input = "min-w-0 w-full rounded-md border border-border bg-background px-3 py-2 font-normal focus:border-primary";
const grant = "rounded-md bg-primary px-3 py-2 font-semibold text-background hover:bg-primary-bright disabled:opacity-40";
const revoke = "rounded-md border border-rose-400/35 px-3 py-2 text-rose-300 hover:bg-rose-400/10";

export function ScriptAccess({ endpoint, listings, candidates }: {
  endpoint: string; listings: Listing[]; candidates: readonly string[];
}) {
  const scripts = listings.filter(item => !item.id.startsWith("quest-"));
  const quests = listings.filter(item => item.id.startsWith("quest-"));
  const eligible = candidates.map(id => scripts.find(item => item.id === id) ??
    { id, title: id.replaceAll("-", " "), candidate: null, published: null });
  return <div className="grid gap-5 lg:grid-cols-2">
    <AccessPanel endpoint={endpoint} scripts={eligible} quests={[]} candidate />
    <AccessPanel endpoint={endpoint} scripts={scripts} quests={quests} candidate={false} />
  </div>;
}

function accessHint(item: Listing | undefined, candidate: boolean) {
  if (!item) return "Leave expiry blank for access with no end date.";
  if (candidate) return item.candidate
    ? "Candidate " + item.candidate + " only. A new version needs a new grant."
    : "No candidate selected for this script. You can still revoke access.";
  if (item.id.startsWith("quest-")) {
    const testing = item.candidate ? "Testers receive " + item.candidate + ". "
      : "Testers receive published releases until a test version is available. ";
    return testing + "Grant access returns testers to published releases.";
  }
  return item.published ? "Published version " + item.published + ". Access follows future releases."
    : "No published version yet. Access begins when a release is published.";
}

function AccessPanel({ endpoint, scripts, quests, candidate }: {
  endpoint: string; scripts: Listing[]; quests: Listing[]; candidate: boolean;
}) {
  const [selection, setSelection] = useState("");
  const selected = [...scripts, ...quests].find(item => item.id === selection);
  const quest = selected?.id.startsWith("quest-");
  const version = candidate ? selected?.candidate : selected?.published;
  const heading = candidate ? "candidate-heading" : "access-heading";
  const options = (items: Listing[]) => items.map(item =>
    <option key={item.id} value={item.id}>
      {candidate ? item.title + " · " + (item.candidate ?? "No candidate") : item.title}
    </option>);

  return <section className="flex min-w-0 scroll-mt-6 flex-col gap-4 rounded-xl border border-border bg-surface p-5"
    aria-labelledby={heading}>
    <div className="space-y-1">
      <h2 id={heading} className="text-lg font-semibold">{candidate ? "Candidate access" : "Account access"}</h2>
      <p className="text-sm text-muted">{candidate
        ? "Allow one test version. Published access stays unchanged."
        : "Allow published releases or give a quest tester early access."}</p>
    </div>
    <form action={endpoint} method="post" className="flex flex-1 flex-col gap-4" aria-labelledby={heading}>
      <label className={field}>{candidate ? "Script and candidate version" : "Script or quest"}
        <select className={input} name="script" required value={selection} onChange={e => setSelection(e.target.value)}>
          <option value="" disabled>Choose a script</option>
          {candidate ? options(scripts) : <>
            {!!scripts.length && <optgroup label="Scripts">{options(scripts)}</optgroup>}
            {!!quests.length && <optgroup label="Quests">{options(quests)}</optgroup>}
          </>}
        </select>
      </label>
      {candidate && <input type="hidden" name="version" value={version ?? ""} />}
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_11rem]">
        <label className={field}>Matrix account Discord ID
          <input className={input} name="account" inputMode="numeric" autoComplete="off"
            pattern="[0-9]{17,20}" placeholder="17–20 digits" required />
        </label>
        <label className={field}>Expiry (UTC, optional)
          <input className={input} type="date" name="expires" />
        </label>
      </div>
      <p role="status" className="text-sm text-muted">
        {accessHint(selected, candidate)}
      </p>
      <div className="mt-auto flex flex-wrap items-center gap-2 border-t border-border pt-4 text-sm">
        <button className={grant} name="action" value={candidate ? "grant-candidate" : "grant"}
          disabled={!selected || (candidate && !version)}>{candidate ? "Grant candidate" : "Grant access"}</button>
        {quest && <button className="rounded-md border border-primary/50 px-3 py-2 text-primary hover:bg-primary/10"
          name="action" value="grant-test">Grant quest tester access</button>}
        <button className={revoke + " ml-auto disabled:opacity-40"} name="action" disabled={!selected}
          value={candidate ? "revoke-candidate" : "revoke"}>{candidate ? "Revoke candidate" : "Revoke access"}</button>
      </div>
    </form>
  </section>;
}
