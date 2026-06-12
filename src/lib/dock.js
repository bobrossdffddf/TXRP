'use strict';
/**
 * Dock API client (https://docs.docksys.xyz).
 * Discord -> Roblox link lookups, cached 10 min, honors retryAfter on 429.
 */
const { request } = require('undici');
const config = require('../config');

const BASE = 'https://api.docksys.xyz';
const CACHE_TTL = 10 * 60 * 1000;

const cache = new Map(); // discordId -> { at, robloxId|null }
let backoffUntil = 0;

/** Roblox ID linked to a Discord user in this guild, or null. */
async function robloxIdByDiscord(discordId) {
  const hit = cache.get(discordId);
  if (hit && Date.now() - hit.at < CACHE_TTL) return hit.robloxId;
  if (Date.now() < backoffUntil) return hit ? hit.robloxId : null;

  let robloxId = null;
  try {
    const res = await request(
      `${BASE}/api/v1/public/discord-to-roblox?discordId=${discordId}&guildId=${config.guildId}`,
      { headers: { authorization: `Bearer ${config.dockApiKey}` } }
    );
    const body = await res.body.json().catch(() => ({}));
    if (res.statusCode === 200) {
      robloxId = (body.data && body.data.robloxId) || null;
    } else if (res.statusCode === 429) {
      backoffUntil = Date.now() + ((body.retryAfter || 5) * 1000);
      return hit ? hit.robloxId : null; // don't cache a rate-limited miss
    }
    // 404 = not linked -> cache null so we don't re-ask for 10 min
  } catch { return hit ? hit.robloxId : null; }

  cache.set(discordId, { at: Date.now(), robloxId });
  return robloxId;
}

module.exports = { robloxIdByDiscord };
