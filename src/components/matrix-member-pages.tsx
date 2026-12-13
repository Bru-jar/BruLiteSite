import Link from "next/link";
import { cookies, headers } from "next/headers";
import { MatrixBrand } from "@/components/nav";
import {
  betaPath, libraryPath, readBetaAccess, readWebConfig, sessionCookie, signInFor, statisticsPath,
} from "@/lib/matrix-web/auth";
import type { ReactNode } from "react";

export function MatrixMemberNav({ current }: { current?: string }) {
  return (
    <nav className="matrix-member-nav" aria-label="Matrix">
      {[[libraryPath, "Script Library"], [statisticsPath, "Statistics"], [betaPath, "Beta"]].map(([href, label]) => (
        <Link key={href} href={href} prefetch={false} aria-current={current === href ? "page" : undefined}>
          {label}
        </Link>
      ))}
    </nav>
  );
}

export async function MatrixMemberPage({ path, title, children }: {
  path: string;
  title: string;
  children: (discordId: string) => Promise<ReactNode>;
}) {
  const config = readWebConfig();
  const token = (await cookies()).get(sessionCookie)?.value;
  const atOrigin = config && (await headers()).get("host") === new URL(config.origin).host;
  const access = atOrigin && token ? await readBetaAccess(config, token) : null;
  const signIn = (config?.origin ?? "") + signInFor(path);
  let content: ReactNode;
  if (access?.status === "member") content = await children(access.session.discordId);
  else if (!config || access?.status === "unavailable") {
    content = <p role="status" className="text-muted">Matrix sign-in is temporarily unavailable.</p>;
  } else {
    content = <>
      <p className="mb-5 text-muted">{access?.status === "not_member"
        ? "Join the Matrix Discord server, then sign in with the same account."
        : `Sign in with Discord to view ${title === "Statistics" ? "your Matrix statistics" : "script access"}.`}</p>
      <a href={signIn} className="matrix-cta matrix-cta-primary">Sign in with Discord</a>
    </>;
  }
  return (
    <div className="site-container flex-1">
      <header className="matrix-launch-header"><MatrixBrand /><MatrixMemberNav current={path} /></header>
      <main className="py-10 sm:py-16">
        <h1 className="mb-7 text-4xl font-semibold tracking-tight sm:text-6xl">{title}</h1>
        {content}
      </main>
    </div>
  );
}
