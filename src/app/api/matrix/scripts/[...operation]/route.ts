import { reply, serveMarket } from "@/lib/matrix-script-market";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function handle(request: Request, { params }: { params: Promise<{ operation: string[] }> }) {
  try {
    return await serveMarket(request, (await params).operation);
  } catch {
    return reply("Matrix script service is unavailable.", 503);
  }
}

export const GET = handle;
export const POST = handle;
