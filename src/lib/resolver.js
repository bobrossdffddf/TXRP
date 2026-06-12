'use strict';
/**
 * Fast roblox-username <-> guild-member matching.
 * Server rule: members keep their ROBLOX username inside their Discord nickname,
 * so the primary match is "display name contains roblox username".
 * A lowercase index of display names is cached and rebuilt at most every 30s.
 */
const CACHE_MS = 30 * 1000;

let index = [];     // [{ member, nameLower }]
let builtAt = 0;
let building = null;

async function buildIndex(guild) {
  const members = await guild.members.fetch();
  index = members.map(m => ({ member: m, nameLower: m.displayName.toLowerCase() }));
  builtAt = Date.now();
  return index;
}

async function getIndex(guild) {
  if (Date.now() - builtAt < CACHE_MS) return index;
  if (!building) {
    building = buildIndex(guild).finally(() => { building = null; });
  }
  return building;
}

/** Force a rebuild next read (call on guildMemberUpdate etc). */
function invalidate() { builtAt = 0; }

/** GuildMember whose display name contains the roblox username, or null. */
async function memberForRoblox(guild, robloxName) {
  const idx = await getIndex(guild);
  const needle = String(robloxName).toLowerCase();
  const hit = idx.find(e => e.nameLower.includes(needle));
  return hit ? hit.member : null;
}

module.exports = { memberForRoblox, getIndex, invalidate };
