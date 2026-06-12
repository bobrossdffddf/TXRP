'use strict';
/**
 * Public Roblox APIs (no key needed), cached 10 min:
 *  - username:  users.roblox.com/v1/users/{id}
 *  - headshot:  thumbnails.roblox.com/v1/users/avatar-headshot
 */
const { request } = require('undici');

const CACHE_TTL = 10 * 60 * 1000;
const cache = new Map(); // robloxId -> { at, name, headshot }

async function profile(robloxId) {
  if (!robloxId) return null;
  const hit = cache.get(robloxId);
  if (hit && Date.now() - hit.at < CACHE_TTL) return hit;

  const entry = { at: Date.now(), name: null, headshot: null };

  try {
    const res = await request(`https://users.roblox.com/v1/users/${robloxId}`);
    if (res.statusCode === 200) {
      const body = await res.body.json();
      entry.name = body.name || null;
    } else { await res.body.text().catch(() => {}); }
  } catch {}

  try {
    const res = await request(
      `https://thumbnails.roblox.com/v1/users/avatar-headshot?userIds=${robloxId}&size=150x150&format=Png&isCircular=false`
    );
    if (res.statusCode === 200) {
      const body = await res.body.json();
      const item = body.data && body.data[0];
      if (item && item.state === 'Completed') entry.headshot = item.imageUrl;
    } else { await res.body.text().catch(() => {}); }
  } catch {}

  // Only cache if we got something, so transient failures retry next call
  if (entry.name || entry.headshot) cache.set(robloxId, entry);
  return entry;
}

module.exports = { profile };
