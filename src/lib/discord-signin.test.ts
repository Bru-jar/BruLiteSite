import { afterEach, describe, expect, it, vi } from "vitest";
import { GET as callback } from "@/app/api/auth/callback/discord/route";
import { buildOAuthUrl, getGuildMember, memberIsAdmin } from "@/lib/discord";

vi.mock("@/lib/db/client", () => ({ db: {} }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock("@/lib/auth", () => ({
  SESSION_COOKIE: "test-session",
  OAUTH_COOKIE: "test-oauth",
  verifyOAuthState: async () => ({ next: "/admin/matrix-scripts" }),
  createSessionToken: vi.fn(),
}));

const guild = "111111111111111111";
const user = "222222222222222222";
const adminRole = "333333333333333333";
const api = "https://discord.com/api/v10";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("read-only Discord sign-in", () => {
  it("checks current roles in the configured server without requesting join access", async () => {
    vi.stubEnv("DISCORD_CLIENT_ID", "444444444444444444");
    vi.stubEnv("DISCORD_BOT_TOKEN", "test-bot-token");
    vi.stubEnv("DISCORD_GUILD_ID", "555555555555555555");
    vi.stubEnv("DISCORD_READ_ONLY_AUTH_GUILD_ID", guild);
    vi.stubEnv("DISCORD_ADMIN_ROLE_IDS", adminRole);
    const fetchDiscord = vi.fn(async () => Response.json({ roles: [adminRole] }));
    vi.stubGlobal("fetch", fetchDiscord);

    expect(new URL(buildOAuthUrl("test-state")).searchParams.get("scope")).toBe("identify email");
    expect(memberIsAdmin(await getGuildMember(user))).toBe(true);
    expect(fetchDiscord).toHaveBeenCalledExactlyOnceWith(
      `${api}/guilds/${guild}/members/${user}`,
      expect.objectContaining({ cache: "no-store" }),
    );
  });

  it("denies a nonmember without trying to add them to either server", async () => {
    vi.stubEnv("DISCORD_CLIENT_ID", "444444444444444444");
    vi.stubEnv("DISCORD_CLIENT_SECRET", "test-client-secret");
    vi.stubEnv("DISCORD_BOT_TOKEN", "test-bot-token");
    vi.stubEnv("DISCORD_READ_ONLY_AUTH_GUILD_ID", guild);
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://preview.example");
    const fetchDiscord = vi.fn(async (input: string) => {
      if (input === `${api}/oauth2/token`) return Response.json({ access_token: "test-token" });
      if (input === `${api}/users/@me`) return Response.json({ id: user, username: "test" });
      return Response.json({ code: 10007 }, { status: 404 });
    });
    vi.stubGlobal("fetch", fetchDiscord);

    const response = await callback(new Request(
      "https://preview.example/api/auth/callback/discord?code=test-code&state=test-state",
    ));

    expect(response.headers.get("location")).toBe("https://preview.example/auth/signin?error=guild_required");
    expect(fetchDiscord).toHaveBeenCalledTimes(3);
    expect(fetchDiscord).toHaveBeenLastCalledWith(
      `${api}/guilds/${guild}/members/${user}`,
      expect.not.objectContaining({ method: "PUT" }),
    );
  });
});
