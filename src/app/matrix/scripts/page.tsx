import { cookies, headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { MatrixScriptsAdmin } from "@/components/matrix-scripts-admin";
import { sessionCookie } from "@/lib/matrix-web/auth";
import { readScriptAdminConfig, readScriptStaff, scriptAdminChanges, scriptAdminSignIn } from "@/lib/matrix-web/script-admin";

export const dynamic = "force-dynamic";
export const metadata = { title: "Matrix scripts", robots: { index: false, follow: false } };

export default async function MatrixScriptsPage({ searchParams }: { searchParams: Promise<{ saved?: string }> }) {
  const config = readScriptAdminConfig();
  if (!config || (await headers()).get("host") !== new URL(config.origin).host) notFound();
  const access = await readScriptStaff(config, (await cookies()).get(sessionCookie)?.value);
  if (access.status === "signed_out") redirect(scriptAdminSignIn);
  if (access.status === "forbidden") notFound();
  if (access.status !== "allowed") return <main className="site-container py-16" role="alert">Matrix staff sign-in is unavailable.</main>;

  return <main className="site-container py-12">
    <MatrixScriptsAdmin endpoint={scriptAdminChanges} saved={(await searchParams).saved === "1"} />
  </main>;
}
