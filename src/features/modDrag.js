'use strict';
/**
 * Mod scene auto-drag.
 * When a mod answers a mod call in game and then joins a staff scene VC,
 * the caller is dragged into the same VC. All "not found" cases are silent.
 */
const erlc = require('../lib/erlc');
const { ErlcClient } = require('../lib/erlc');
const resolver = require('../lib/resolver');
const config = require('../config');

// key "caller:timestamp" -> { callerName, modName, expiresAt, done }
const pending = new Map();

function init(client, guild) {
  setInterval(() => scanCalls(), 15 * 1000);
  setInterval(() => tryDrags(guild).catch(() => {}), 10 * 1000);
  client.on('voiceStateUpdate', (oldS, newS) => {
    if (newS.channelId && config.modDrag.staffSceneVcIds.includes(newS.channelId)) {
      tryDrags(guild).catch(() => {});
    }
  });
}

function scanCalls() {
  const now = Date.now();
  for (const call of erlc.getModCalls()) {
    if (!call.Moderator) continue; // not answered yet
    const ts = (call.Timestamp || 0) * 1000;
    if (now - ts > config.modDrag.modCallWindowMs) continue;
    const key = `${call.Caller}:${call.Timestamp}`;
    if (pending.has(key)) continue;
    pending.set(key, {
      callerName: ErlcClient.parsePlayer(call.Caller).name,
      modName: ErlcClient.parsePlayer(call.Moderator).name,
      expiresAt: ts + config.modDrag.modCallWindowMs,
      done: false
    });
  }
  for (const [key, p] of pending) {
    if (p.done || now > p.expiresAt) pending.delete(key);
  }
}

async function tryDrags(guild) {
  for (const p of pending.values()) {
    if (p.done) continue;

    const modMember = await resolver.memberForRoblox(guild, p.modName);
    if (!modMember) continue;
    const modVc = modMember.voice.channelId;
    if (!modVc || !config.modDrag.staffSceneVcIds.includes(modVc)) continue;

    const callerMember = await resolver.memberForRoblox(guild, p.callerName);
    if (!callerMember || !callerMember.voice.channelId) { continue; } // can't drag if not in voice - silent
    if (callerMember.voice.channelId === modVc) { p.done = true; continue; }

    await callerMember.voice.setChannel(modVc, 'Mod call auto-drag').catch(() => {});
    p.done = true;
  }
}

module.exports = { init };
