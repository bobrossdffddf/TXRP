'use strict';
/**
 * VC status -> in-game location.
 * For the configured police/sheriff VCs (and any auto-created clones), the
 * voice channel status is set to the in-game location of whichever officer
 * has been in the VC the longest:  "2083 Park Street | Postal: 218"
 */
const erlc = require('../lib/erlc');
const { ErlcClient } = require('../lib/erlc');
const resolver = require('../lib/resolver');
const autoVc = require('./autoVc');
const config = require('../config');

// `${channelId}` -> Map(userId -> joinedAt) so we know who's been in longest
const joinTimes = new Map();
// channelId -> last status we set (avoid redundant PUTs)
const lastStatus = new Map();

const LEO_TEAMS = new Set(['Police', 'Sheriff']);

function init(client, guild) {
  client.on('voiceStateUpdate', (oldS, newS) => {
    if (oldS.channelId && oldS.channelId !== newS.channelId) {
      joinTimes.get(oldS.channelId)?.delete(oldS.id);
    }
    if (newS.channelId && oldS.channelId !== newS.channelId) {
      if (!joinTimes.has(newS.channelId)) joinTimes.set(newS.channelId, new Map());
      joinTimes.get(newS.channelId).set(newS.id, Date.now());
    }
  });

  setInterval(() => update(client, guild).catch(() => {}), config.vcStatus.updateEveryMs);
}

function targetChannelIds(guild) {
  const ids = new Set(config.vcStatus.channelIds);
  for (const id of autoVc.managedChannelIds(guild)) ids.add(id);
  return ids;
}

async function update(client, guild) {
  for (const channelId of targetChannelIds(guild)) {
    const channel = guild.channels.cache.get(channelId);
    if (!channel || !channel.isVoiceBased()) continue;

    let status = '';
    if (channel.members.size) {
      // Members ordered by how long they've been in the VC
      const times = joinTimes.get(channelId) || new Map();
      const ordered = [...channel.members.values()]
        .sort((a, b) => (times.get(a.id) ?? 0) - (times.get(b.id) ?? 0));

      for (const member of ordered) {
        const player = findInGame(member);
        if (!player || !LEO_TEAMS.has(player.Team)) continue;
        const loc = ErlcClient.formatLocation(player);
        if (loc) { status = loc; break; }
      }
    }

    if (lastStatus.get(channelId) === status) continue;
    lastStatus.set(channelId, status);
    // PUT /channels/{id}/voice-status  (not yet wrapped by discord.js)
    await client.rest.put(`/channels/${channelId}/voice-status`, { body: { status } })
      .catch(() => {});
  }
}

/** Reverse match: in-game player whose roblox name is inside the display name. */
function findInGame(member) {
  const nameLower = member.displayName.toLowerCase();
  for (const p of erlc.getPlayers()) {
    const rb = ErlcClient.parsePlayer(p.Player).name.toLowerCase();
    if (nameLower.includes(rb)) return p;
  }
  return null;
}

module.exports = { init, findInGame };
