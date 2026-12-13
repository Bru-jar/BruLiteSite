import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import {
  betaPath, callbackPath, hash, libraryPath, oauthCookie, readBetaAccess, readInviteUrl,
  readWebConfig, scriptAdminPath, sessionCookie, startPath, statisticsPath, webSessions,
} from "./auth";
import { discord } from "./discord";
import { finishOAuth, signOut, startOAuth } from "./routes";
import { readScriptStaff } from "./script-admin";

const member = "222222222222222222";
const nonMember = "333333333333333333";
const env = {
  MATRIX_WEB_ORIGIN: "https://matrix.example",
  MATRIX_WEB_DISCORD_CLIENT_ID: "111111111111111111",
  MATRIX_WEB_DISCORD_CLIENT_SECRET: "synthetic-discord-secret",
  MATRIX_WEB_DATABASE_URL: "postgresql://synthetic@matrix.example/preview",
  MATRIX_WEB_DISCORD_GUILD_ID: "444444444444444444",
  MATRIX_WEB_DISCORD_BOT_TOKEN: "synthetic-discord-bot-token",
  MATRIX_WEB_DISCORD_INVITE_URL: "https://discord.gg/matrix-preview-example",
};
const config = readWebConfig(env)!;
const pg = new PGlite();
const sessions = (settings = config) => webSessions(settings, async (sql, parameters) =>
  (await pg.query<Record<string, unknown>>(sql, parameters)).rows,
);

beforeAll(async () => {
  await pg.exec(readFileSync("scripts/matrix-web.sql", "utf8"));
  await pg.exec(readFileSync("scripts/matrix-auth.sql", "utf8"));
});
afterAll(() => pg.close());

function start(next?: string) {
  const url = new URL(startPath, config.origin);
  if (next) url.searchParams.set("next", next);
  const response = startOAuth(new NextRequest(url), config);
  expect(response.status).toBe(303);
  const authorize = new URL(response.headers.get("location")!);
  expect(authorize.origin).toBe(discord);
  expect(authorize.searchParams.get("scope")).toBe("identify");
  expect(authorize.searchParams.get("redirect_uri")).toBe(config.origin + callbackPath);
  expect(authorize.searchParams.get("code_challenge_method")).toBe("S256");
  expect(response.cookies.get(oauthCookie)).toMatchObject({
    secure: true, httpOnly: true, path: "/", sameSite: "lax", maxAge: 600,
  });
  return {
    state: authorize.searchParams.get("state")!,
    challenge: authorize.searchParams.get("code_challenge")!,
    cookie: response.cookies.get(oauthCookie)!.value,
  };
}

test("sign-in returns only to allowlisted Matrix destinations signed into the OAuth attempt", async () => {
  for (const [next, expected] of [
    [scriptAdminPath, scriptAdminPath], [libraryPath, libraryPath], [statisticsPath, statisticsPath],
    [statisticsPath + "?account=other", betaPath], ["https://other.example", betaPath],
  ]) {
    const attempt = start(next);
    const response = await finishOAuth(callback(attempt.state, attempt.cookie), config, sessions(),
      provider(member, attempt.challenge));
    expect(response.headers.get("location")).toBe(expected);
  }
  const attempt = start();
  const tampered = await finishOAuth(callback(attempt.state, attempt.cookie + ".scripts"), config, sessions(),
    provider(member, attempt.challenge));
  expect(tampered.headers.get("location")).toBe("/?status=expired");
  const libraryAttempt = start(libraryPath);
  const altered = await finishOAuth(callback(libraryAttempt.state, libraryAttempt.cookie.replace(".library", ".statistics")),
    config, sessions(), provider(member, libraryAttempt.challenge));
  expect(altered.headers.get("location")).toBe("/?status=expired");
});

test("script administration checks the current Matrix staff role and does not trust the prior session", async () => {
  const roleId = "555555555555555555";
  const staffConfig = { ...config, roleId };
  const registry = sessions();
  const token = await registry.create(member, "Matrix staff");
  const lookup = (roles: string[]) => membershipLookup(member, Response.json({ roles }));

  expect((await readScriptStaff(staffConfig, token, registry, lookup([roleId]))).status).toBe("allowed");
  expect((await readScriptStaff(staffConfig, token, registry, lookup([]))).status).toBe("forbidden");
  expect((await readScriptStaff(staffConfig, token, registry, lookup(["invalid"]))).status).toBe("unavailable");
  const unauthenticated = lookup([roleId]);
  expect((await readScriptStaff(staffConfig, undefined, registry, unauthenticated)).status).toBe("signed_out");
  expect(unauthenticated).not.toHaveBeenCalled();
});

function callback(state: string, cookie?: string, issuer = discord) {
  return new NextRequest(config.origin + callbackPath + "?" + new URLSearchParams({
    state, code: "synthetic-code", iss: issuer,
  }), { headers: cookie ? { Cookie: oauthCookie + "=" + cookie } : {} });
}

function membershipLookup(id: string, response: Response) {
  return vi.fn(async (path: string, options: RequestInit) => {
    expect(path).toBe(`/guilds/${config.guildId}/members/${id}`);
    expect(options.headers).toEqual({ Authorization: "Bot " + config.botToken });
    return response;
  });
}

function provider(id: string, challenge: string, membership = new Response(null, { status: 200 })) {
  const lookup = membershipLookup(id, membership);
  return vi.fn(async (path: string, options: RequestInit) => {
    if (path === "/oauth2/token") {
      const body = options.body as URLSearchParams;
      expect(body.get("redirect_uri")).toBe(config.origin + callbackPath);
      expect(hash(body.get("code_verifier")!)).toBe(challenge);
      return Response.json({ access_token: "synthetic-token", token_type: "Bearer", scope: "identify" });
    }
    if (path === "/users/@me") {
      expect(options.headers).toEqual({ Authorization: "Bearer synthetic-token" });
      return Response.json({ id, global_name: "Discord Member" });
    }
    return lookup(path, options);
  });
}

test("requires a Matrix web guild, bot, and valid Discord invite", () => {
  expect(readWebConfig({ MATRIX_DISCORD_ALLOWED_USER_ID: member })).toBeNull();
  expect(readWebConfig({ ...env, MATRIX_WEB_DISCORD_GUILD_ID: "bad" })).toBeNull();
  expect(readWebConfig({ ...env, MATRIX_WEB_DISCORD_BOT_TOKEN: "" })).toBeNull();
  expect(readWebConfig({ ...env, MATRIX_WEB_DISCORD_INVITE_URL: "" })).toBeNull();
  expect(readInviteUrl({ ...env, MATRIX_WEB_DISCORD_INVITE_URL: "https://discord.gg.evil.example/invite" })).toBeNull();
  expect(readInviteUrl({ ...env, MATRIX_WEB_DISCORD_INVITE_URL: "https://discord.com/invite/matrix" }))
    .toBe("https://discord.com/invite/matrix");
  expect(readWebConfig({ ...env, MATRIX_WEB_ORIGIN: "http://example.com" })).toBeNull();
  expect(startOAuth(new NextRequest(config.origin + "/auth/matrix/start"), null)
    .headers.get("location")).toBe("/?status=unavailable");
});

test("an existing bare-domain Discord callback can return to the canonical www session origin", async () => {
  const scoped = readWebConfig({ ...env, MATRIX_WEB_ORIGIN: "https://www.matrix.example",
    MATRIX_WEB_CALLBACK_ORIGIN: "https://matrix.example" })!;
  const response = startOAuth(new NextRequest(scoped.origin + startPath), scoped);
  const authorize = new URL(response.headers.get("location")!);
  expect(authorize.searchParams.get("redirect_uri")).toBe("https://matrix.example" + callbackPath);
  const state = authorize.searchParams.get("state")!;
  const verified = await finishOAuth(new NextRequest(
    scoped.origin + callbackPath + "?" + new URLSearchParams({ state, code: "synthetic-code", iss: discord }),
    { headers: { Cookie: oauthCookie + "=" + response.cookies.get(oauthCookie)!.value } },
  ), scoped, sessions(scoped), provider(member, authorize.searchParams.get("code_challenge")!));
  expect(verified.headers.get("location")).toBe(betaPath);
  expect(verified.cookies.get(sessionCookie)?.secure).toBe(true);
  expect(readWebConfig({ ...env, MATRIX_WEB_ORIGIN: scoped.origin, MATRIX_WEB_CALLBACK_ORIGIN: "https://other.example" })).toBeNull();
});

test("rejects mismatched, missing, expired, and wrong-issuer callbacks before contacting Discord", async () => {
  const attempt = start();
  const getDiscord = provider(member, attempt.challenge);
  const requests = [
    callback(start().state, attempt.cookie),
    callback(attempt.state),
    callback(attempt.state, attempt.cookie, "https://wrong.example"),
  ];
  const now = Date.now();
  vi.spyOn(Date, "now").mockReturnValue(now + 600_000);
  try {
    requests.push(callback(attempt.state, attempt.cookie));
    for (const request of requests) {
      const response = await finishOAuth(request, config, sessions(), getDiscord);
      expect(response.headers.get("location")).toBe("/?status=expired");
    }
  } finally {
    vi.restoreAllMocks();
  }
  expect(getDiscord).not.toHaveBeenCalled();
});

test("a non-member is prompted to join and can sign in once they join", async () => {
  const { state, cookie, challenge } = start();
  const getDiscord = provider(nonMember, challenge, Response.json({ code: 10007 }, { status: 404 }));
  const response = await finishOAuth(callback(state, cookie), config, sessions(), getDiscord);
  expect(getDiscord).toHaveBeenCalledTimes(3);
  expect(response.headers.get("location")).toBe("/?status=not_member");
  expect(response.cookies.has(sessionCookie)).toBe(false);

  const retry = start();
  const joined = await finishOAuth(callback(retry.state, retry.cookie), config, sessions(),
    provider(nonMember, retry.challenge));
  expect(joined.headers.get("location")).toBe(betaPath);
});

test("reports an OAuth rejection without logging provider text or credentials", async () => {
  const { state, cookie } = start();
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  const reject = async () => Response.json(
    { error: "invalid_client", error_description: "provider diagnostic text" }, { status: 401 },
  );
  try {
    const response = await finishOAuth(callback(state, cookie), config, sessions(), reject);
    expect(response.headers.get("location")).toBe("/?status=failed");
    expect(response.cookies.has(sessionCookie)).toBe(false);
    expect(warn.mock.calls).toEqual([
      ["Matrix web Discord sign-in failed", "token-exchange", 401, "invalid_client"],
    ]);
  } finally {
    warn.mockRestore();
  }
});

test.each([
  [undefined, true],
  ["applications.commands identify", true],
  ["applications.commands", false],
  ["identify.extra", false],
  [null, false],
])("validates the Discord identity scope in a token response (%s)", async (scope, expectedSignIn) => {
  const { state, cookie, challenge } = start();
  const getDiscord = provider(member, challenge);
  const request = async (path: string, options: RequestInit) => {
    if (path === "/oauth2/token") {
      return Response.json({ access_token: "synthetic-token", token_type: "bearer", scope });
    }
    return getDiscord(path, options);
  };
  const response = await finishOAuth(callback(state, cookie), config, sessions(), request);
  expect(response.headers.get("location")).toBe(expectedSignIn ? betaPath : "/?status=failed");
  expect(response.cookies.has(sessionCookie)).toBe(expectedSignIn);
  expect(getDiscord).toHaveBeenCalledTimes(expectedSignIn ? 2 : 0);
});

test.each([[404, 10004], [403, 50001], [429, 0], [503, 0]])(
  "Discord lookup failure (%s, %s) denies access with an unavailable status",
  async (status, code) => {
    const { state, cookie, challenge } = start();
    const getDiscord = provider(member, challenge, Response.json({ code }, { status }));
    const response = await finishOAuth(callback(state, cookie), config, sessions(), getDiscord);
    expect(response.headers.get("location")).toBe("/?status=unavailable");
    expect(response.cookies.has(sessionCookie)).toBe(false);
  },
);

test("regular members gain access, membership is rechecked, and sign-out revokes the session", async () => {
  const { state, cookie, challenge } = start();
  const response = await finishOAuth(callback(state, cookie), config, sessions(), provider(member, challenge));
  expect(response.headers.get("location")).toBe(betaPath);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(response.cookies.get(oauthCookie)?.maxAge).toBe(0);
  expect(response.cookies.get(sessionCookie)).toMatchObject({
    secure: true, httpOnly: true, path: "/", sameSite: "lax", maxAge: 3600,
  });
  const token = response.cookies.get(sessionCookie)!.value;
  expect(await readBetaAccess(config, token, sessions(), membershipLookup(member, new Response(null))))
    .toEqual({ status: "member", session: { discordId: member, displayName: "Discord Member" } });
  expect(await readBetaAccess(config, token, sessions(),
    membershipLookup(member, Response.json({ code: 10007 }, { status: 404 }))))
    .toEqual({ status: "not_member" });
  expect(await sessions({ ...config, origin: "https://other.example" }).read(token)).toBeNull();
  expect((await pg.query("SELECT 1 FROM matrix_auth.sessions WHERE token_hash = $1", [hash(token)])).rows)
    .toHaveLength(0);

  const logout = (origin: string) => new NextRequest(config.origin + "/auth/matrix/signout", {
    method: "POST", headers: { Origin: origin, Cookie: sessionCookie + "=" + token },
  });
  expect((await signOut(logout("https://wrong.example"), config, sessions())).status).toBe(403);
  expect(await sessions().read(token)).not.toBeNull();
  const signedOut = await signOut(logout(config.origin), config, sessions());
  expect(signedOut.headers.get("location")).toBe("/?status=signed_out");
  expect(signedOut.cookies.get(sessionCookie)?.maxAge).toBe(0);
  expect(await sessions().read(token)).toBeNull();
});
