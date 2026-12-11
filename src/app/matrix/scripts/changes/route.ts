import type { NextRequest } from "next/server";
import { boundedBody, privateHeaders, reply, scriptMarket, updateMarket } from "@/lib/matrix-script-market";
import { uploadLimit } from "@/lib/matrix-script-package";
import { scriptAdminPath, sessionCookie } from "@/lib/matrix-web/auth";
import { readScriptAdminConfig, readScriptStaff } from "@/lib/matrix-web/script-admin";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  const config = readScriptAdminConfig();
  if (!config || request.nextUrl.origin !== config.origin) return reply("Not found", 404);
  if (request.headers.get("origin") !== config.origin) return reply("Forbidden", 403);
  const access = await readScriptStaff(config, request.cookies.get(sessionCookie)?.value);
  if (access.status === "signed_out") return reply("Sign in to Matrix.", 401);
  if (access.status === "forbidden") return reply("Forbidden", 403);
  if (access.status !== "allowed") return reply("Matrix staff sign-in is unavailable.", 503);

  try {
    const body = new Uint8Array(await boundedBody(request, uploadLimit));
    const form = await new Response(body, {
      headers: { "Content-Type": request.headers.get("content-type") ?? "" },
    }).formData();
    await updateMarket(scriptMarket(), access.session.discordId, form);
    return new Response(null, { status: 303, headers: { ...privateHeaders, Location: scriptAdminPath + "?saved=1" } });
  } catch (error) {
    return reply(error instanceof Error && /^(Invalid |Unknown |Unsupported |This script |Script |Release |Request |Missing |Matrix script marketplace)/.test(error.message)
      ? error.message : "The marketplace update could not be saved.", 400);
  }
}
