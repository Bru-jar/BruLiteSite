import { NextResponse, type NextRequest } from "next/server";
import {
  callbackPath, hash, landingPath, oauthCookie, oauthSeconds, randomToken, scriptAdminPath,
  sessionCookie, sessionSeconds, stateFor, verifyAttempt, webSessions, type WebConfig,
} from "./auth";
import { discord, discordRequest, guildMembership, isDiscordId } from "./discord";

const headers = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" };
const identityScope = "identify";

function redirect(location: string | URL) {
  return new NextResponse(null, { status: 303, headers: { ...headers, Location: String(location) } });
}

function setCookie(response: NextResponse, name: string, value: string, maxAge: number) {
  response.cookies.set(name, value, { path: "/", maxAge, httpOnly: true, secure: true, sameSite: "lax" });
}

function sameHost(request: NextRequest, config: WebConfig | null): config is WebConfig {
  return config !== null && request.nextUrl.origin === config.origin;
}

export function startOAuth(request: NextRequest, config: WebConfig | null) {
  if (!sameHost(request, config)) return redirect(landingPath + "?status=unavailable");
  const verifier = randomToken();
  const staffDestination = request.nextUrl.searchParams.get("next") === scriptAdminPath;
  const attempt = `${Math.floor(Date.now() / 1000)}.${verifier}${staffDestination ? ".scripts" : ""}`;
  const authorize = new URL(discord + "/oauth2/authorize");
  authorize.search = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: config.callbackOrigin + callbackPath,
    response_type: "code",
    scope: identityScope,
    state: stateFor(config, attempt),
    code_challenge: hash(verifier),
    code_challenge_method: "S256",
  }).toString();
  const response = redirect(authorize);
  setCookie(response, oauthCookie, attempt, oauthSeconds);
  return response;
}

export async function finishOAuth(
  request: NextRequest,
  config: WebConfig | null,
  sessions = config ? webSessions(config) : null,
  requestDiscord = discordRequest,
) {
  function complete(destination: string, token?: string) {
    const response = redirect(destination);
    setCookie(response, oauthCookie, "", 0);
    if (token) setCookie(response, sessionCookie, token, sessionSeconds);
    return response;
  }

  function fail(stage: string, status?: number, reason?: string) {
    console.warn("Matrix web Discord sign-in failed", stage, status ?? "", reason ?? "");
    return complete(landingPath + "?status=failed");
  }

  if (!sameHost(request, config) || !sessions) return complete(landingPath + "?status=unavailable");
  const params = request.nextUrl.searchParams;
  const [state, ...extraStates] = params.getAll("state");
  const [issuer, ...extraIssuers] = params.getAll("iss");
  const [code, ...extraCodes] = params.getAll("code");
  const attempt = request.cookies.get(oauthCookie)?.value;
  const verified = state && attempt && !extraStates.length ? verifyAttempt(config, attempt, state) : null;
  if (!verified || issuer !== discord || extraIssuers.length) return complete(landingPath + "?status=expired");
  if (params.get("error") === "access_denied" && !params.has("code")) {
    return complete(landingPath + "?status=cancelled");
  }
  if (!code || !/^[A-Za-z0-9._~-]{1,512}$/.test(code) || extraCodes.length || params.has("error")) {
    return fail("invalid-callback");
  }
  let stage = "token-exchange";
  try {
    const tokenResponse = await requestDiscord("/oauth2/token", {
      method: "POST",
      body: new URLSearchParams({
        client_id: config.clientId,
        client_secret: config.clientSecret,
        redirect_uri: config.callbackOrigin + callbackPath,
        grant_type: "authorization_code",
        code,
        code_verifier: verified.verifier,
      }),
    });
    if (!tokenResponse.ok) {
      const error = (await tokenResponse.json().catch(() => null))?.error;
      const reason = error === "invalid_client" || error === "invalid_grant" || error === "invalid_request"
        ? error
        : undefined;
      return fail(stage, tokenResponse.status, reason);
    }
    const token = await tokenResponse.json();
    if (typeof token?.access_token !== "string" || !/^[!-~]{1,2048}$/.test(token.access_token)) {
      return fail("invalid-token-response", undefined, "access-token");
    }
    if (typeof token.token_type !== "string" || token.token_type.toLowerCase() !== "bearer") {
      return fail("invalid-token-response", undefined, "token-type");
    }
    // OAuth permits omitting scope when it matches the request. This token is used only for /users/@me.
    if (token.scope !== undefined &&
        (typeof token.scope !== "string" || !token.scope.split(" ").includes(identityScope))) {
      return fail("invalid-token-response", undefined, "identity-scope");
    }
    stage = "identity-lookup";
    const identityResponse = await requestDiscord("/users/@me", {
      headers: { Authorization: "Bearer " + token.access_token },
    });
    if (!identityResponse.ok) return fail(stage, identityResponse.status);
    const identity = await identityResponse.json();
    if (!isDiscordId(identity?.id)) return fail("invalid-identity-response");
    const membership = await guildMembership(config, identity.id, requestDiscord);
    if (membership !== "member") return complete(landingPath + "?status=" + membership);
    const name = [identity.global_name, identity.username]
      .find((value): value is string => typeof value === "string" && value.trim().length > 0);
    stage = "session-create";
    const session = await sessions.create(identity.id, name?.trim().slice(0, 100) ?? "Discord user");
    if (token.scope !== identityScope) {
      console.info("Matrix web Discord sign-in succeeded", token.scope === undefined ? "implicit-scope" : "scope-list");
    }
    return complete(verified.destination, session);
  } catch (error) {
    const code = error instanceof Error && "code" in error ? error.code : undefined;
    const reason = stage === "session-create" &&
      (code === "42501" || code === "42P01" || code === "3F000" || code === "28P01") ? code : undefined;
    return fail(stage, undefined, reason);
  }
}

export async function signOut(
  request: NextRequest,
  config: WebConfig | null,
  sessions = config ? webSessions(config) : null,
) {
  if (!sameHost(request, config) || !sessions) return redirect(landingPath + "?status=unavailable");
  if (request.headers.get("origin") !== config.origin) {
    return new NextResponse("Forbidden", { status: 403, headers });
  }
  try {
    await sessions.revoke(request.cookies.get(sessionCookie)?.value);
  } catch {
    return redirect(landingPath + "?status=signout_failed");
  }
  const response = redirect(landingPath + "?status=signed_out");
  setCookie(response, sessionCookie, "", 0);
  setCookie(response, oauthCookie, "", 0);
  return response;
}
