'use strict';
/**
 * Comms enforcement.
 * Server rule: ROBLOX username must be inside the Discord nickname.
 *  - In game but no matching Discord nickname  -> in-game PM every 2.5 min:
 *      "You are not in our comms server. Please join code: R-4-c-J-m-T-S-n-6-a"
 *  - In game + in Discord but not in a VC for > 1 min -> in-game PM every 2.5 min:
 *      "You are in our comms server but not in a VC. Please join one."
 * Backed by the shared ERLC snapshot + cached nickname index, so it's cheap.
 */
const erlc = require('../lib/erlc');
const { ErlcClient } = require('../lib/erlc');
const resolver = require('../lib/resolver');
const config = require('../config');

const CHECK_EVERY_MS = 30 * 1000;

// robloxNameLower -> { lastPmAt, noVcSince }
const state = new Map();

function init(client, guild) {
  setInterval(() => run(guild).catch(() => {}), CHECK_EVERY_MS);
  client.on('guildMemberUpdate', () => resolver.invalidate());
}

async function run(guild) {
  const players = erlc.getPlayers();
  if (!players.length) { state.clear(); return; }

  const now = Date.now();
  const inGame = new Set();

  for (const p of players) {
    const { name } = ErlcClient.parsePlayer(p.Player);
    const key = name.toLowerCase();
    inGame.add(key);
    const s = state.get(key) || { lastPmAt: 0, noVcSince: null };

    const member = await resolver.memberForRoblox(guild, name);

    if (!member) {
      // Not in comms at all
      s.noVcSince = null;
      if (now - s.lastPmAt >= config.comms.pmIntervalMs) {
        s.lastPmAt = now;
        erlc.pm(name, config.comms.notInDiscordMsg);
      }
    } else if (!member.voice.channelId) {
      // In comms, in game, but not in a VC
      if (s.noVcSince == null) s.noVcSince = now;
      if (now - s.noVcSince >= config.comms.vcGraceMs &&
          now - s.lastPmAt >= config.comms.pmIntervalMs) {
        s.lastPmAt = now;
        erlc.pm(name, config.comms.notInVcMsg);
      }
    } else {
      // Compliant - reset timers so they get a fresh grace period next time
      s.noVcSince = null;
      s.lastPmAt = 0;
    }
    state.set(key, s);
  }

  // Drop players who left the game
  for (const key of state.keys()) {
    if (!inGame.has(key)) state.delete(key);
  }
}

module.exports = { init };
