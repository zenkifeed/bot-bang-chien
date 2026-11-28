import config from '../config.js';
import { json, requireAdmin } from '../lib/http.js';
import { env } from '../lib/discord.js';
import { dbUrl } from '../lib/db.js';

export function GET(request) {
  const denied = requireAdmin(request);
  if (denied) return denied;
  const e = env();
  const missing = [
    ['DISCORD_TOKEN', e.token], ['DISCORD_APPLICATION_ID', e.appId], ['DISCORD_PUBLIC_KEY', e.publicKey],
    ['GUILD_ID', e.guildId], ['DATABASE_URL', dbUrl() || process.env.DEV_DB],
  ].filter(([, v]) => !v).map(([k]) => k);
  const { monPhai, groups, teamSize, lanes, teamRoles, playerRoles } = config;
  return json({ monPhai, groups, teamSize, lanes, teamRoles, playerRoles: playerRoles || [], missing });
}
