import { readWebConfig, scriptAdminPath, startPath, webSessions, type WebConfig } from "./auth";
import { discordRequest, isDiscordId } from "./discord";

export const scriptAdminSignIn = startPath + "?next=" + encodeURIComponent(scriptAdminPath);
export const scriptAdminChanges = scriptAdminPath + "/changes";

export function readScriptAdminRole() {
  const role = process.env.MATRIX_SCRIPT_ADMIN_ROLE_ID?.trim();
  return isDiscordId(role) ? role : null;
}

export function readScriptAdminConfig() {
  const web = readWebConfig();
  const roleId = readScriptAdminRole();
  return web && roleId ? { ...web, roleId } : null;
}

export async function readScriptStaff(
  config: WebConfig & { roleId: string },
  token: string | undefined,
  sessions = webSessions(config),
  request = discordRequest,
) {
  try {
    const session = await sessions.read(token);
    if (!session) return { status: "signed_out" } as const;
    const response = await request(`/guilds/${config.guildId}/members/${session.discordId}`, {
      headers: { Authorization: "Bot " + config.botToken },
    });
    if (response.status === 404 && (await response.json())?.code === 10007) return { status: "forbidden" } as const;
    if (!response.ok) return { status: "unavailable" } as const;
    const member = await response.json();
    if (!Array.isArray(member?.roles) || !member.roles.every(isDiscordId)) return { status: "unavailable" } as const;
    if (!member.roles.includes(config.roleId)) return { status: "forbidden" } as const;
    return { status: "allowed", session } as const;
  } catch {
    return { status: "unavailable" } as const;
  }
}
