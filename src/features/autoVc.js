'use strict';
/**
 * Auto VC creation.
 * For each base VC ("Scene 1" etc): when every channel in its family is occupied,
 * create the next number ("Scene 4" -> "Scene 5"). Clones empty for > 1 min are
 * deleted; the base channel always stays. Channel-limit errors are swallowed
 * silently per spec.
 */
const { ChannelType } = require('discord.js');
const config = require('../config');

const families = []; // { baseId, prefix, parentId, baseNum }
const emptySince = new Map(); // channelId -> timestamp

function parseName(name) {
  const m = name.match(/^(.*?)(\d+)\s*$/);
  if (!m) return { prefix: name.trim(), num: null };
  return { prefix: m[1].trim(), num: parseInt(m[2], 10) };
}

async function init(client, guild) {
  for (const id of config.autoVc.baseChannelIds) {
    const ch = await guild.channels.fetch(id).catch(() => null);
    if (!ch || !ch.isVoiceBased()) continue;
    const { prefix, num } = parseName(ch.name);
    families.push({ baseId: ch.id, prefix, parentId: ch.parentId, baseNum: num ?? 1 });
  }

  client.on('voiceStateUpdate', () => sweep(guild).catch(() => {}));
  setInterval(() => sweep(guild).catch(() => {}), 20 * 1000);
}

function familyChannels(guild, fam) {
  return guild.channels.cache
    .filter(c =>
      c.type === ChannelType.GuildVoice &&
      c.parentId === fam.parentId &&
      (() => { const p = parseName(c.name); return p.prefix === fam.prefix && p.num != null; })()
    )
    .sort((a, b) => parseName(a.name).num - parseName(b.name).num);
}

/** Channel ids managed by auto-VC (bases + live clones) - used by vcStatus. */
function managedChannelIds(guild) {
  const ids = new Set();
  for (const fam of families) {
    for (const c of familyChannels(guild, fam).values()) ids.add(c.id);
  }
  return ids;
}

async function sweep(guild) {
  const now = Date.now();

  for (const fam of families) {
    const chans = familyChannels(guild, fam);
    if (!chans.size) continue;

    // ---- create next when all are occupied ----
    const allFull = chans.every(c => c.members.size > 0);
    if (allFull) {
      const maxNum = Math.max(...chans.map(c => parseName(c.name).num));
      try {
        await guild.channels.create({
          name: `${fam.prefix} ${maxNum + 1}`,
          type: ChannelType.GuildVoice,
          parent: fam.parentId,
          reason: 'Auto VC scaling'
        });
      } catch { /* too many channels / missing perms - silent per spec */ }
    }

    // ---- delete clones empty for > 1 min (never the base) ----
    for (const c of chans.values()) {
      if (c.id === fam.baseId) { emptySince.delete(c.id); continue; }
      if (c.members.size > 0) { emptySince.delete(c.id); continue; }
      if (!emptySince.has(c.id)) { emptySince.set(c.id, now); continue; }
      if (now - emptySince.get(c.id) >= config.autoVc.emptyDeleteMs) {
        emptySince.delete(c.id);
        await c.delete('Auto VC cleanup').catch(() => {});
      }
    }
  }
}

module.exports = { init, managedChannelIds };
