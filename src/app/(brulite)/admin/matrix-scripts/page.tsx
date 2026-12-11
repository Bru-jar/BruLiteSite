import { notFound } from "next/navigation";
import { MatrixScriptsAdmin } from "@/components/matrix-scripts-admin";
import { requireAdminPage } from "@/lib/admin-page";
import { readScriptAdminRole } from "@/lib/matrix-web/script-admin";

export const metadata = { title: "Matrix scripts" };
export const dynamic = "force-dynamic";

export default async function PreviewScriptsPage({ searchParams }: { searchParams: Promise<{ saved?: string }> }) {
  if (process.env.VERCEL_ENV === "production" || readScriptAdminRole()) notFound();
  await requireAdminPage();
  return <MatrixScriptsAdmin endpoint="/api/admin/matrix-scripts" saved={(await searchParams).saved === "1"} />;
}
