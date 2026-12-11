import { requireAdmin } from "@/lib/auth";
import { boundedBody, privateHeaders, reply, scriptMarket, updateMarket } from "@/lib/matrix-script-market";
import { uploadLimit } from "@/lib/matrix-script-package";
import { readScriptAdminRole } from "@/lib/matrix-web/script-admin";

export const runtime = "nodejs";

export async function POST(request: Request) {
  if (process.env.VERCEL_ENV === "production" || readScriptAdminRole()) return reply("Not found", 404);
  try {
    if (request.headers.get("origin") !== new URL(process.env.NEXT_PUBLIC_APP_URL || request.url).origin)
      return reply("Forbidden", 403);
    const admin = await requireAdmin();
    const body = new Uint8Array(await boundedBody(request, uploadLimit));
    const form = await new Response(body, {
      headers: { "Content-Type": request.headers.get("content-type") ?? "" },
    }).formData();
    await updateMarket(scriptMarket(), admin.discordId, form);
    return new Response(null, { status: 303, headers: { ...privateHeaders, Location: "/admin/matrix-scripts?saved=1" } });
  } catch (error) {
    if (error instanceof Response) return error;
    return reply(error instanceof Error && /^(Invalid |Unknown |Unsupported |This script |Script |Release |Request |Missing |Matrix script marketplace)/.test(error.message)
      ? error.message : "The marketplace update could not be saved.", 400);
  }
}
