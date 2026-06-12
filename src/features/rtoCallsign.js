'use strict';
/**
 * RTO enforcement.
 *  - No callsign (4 digits: HCSO 1000s / TXDPS 2000s / HPD 3000s) in nickname
 *    -> dragged to a private staff-only VC "Callsign Correction" + told to fix it.
 *       Fixed nickname -> dragged back, channel deleted. Left VC -> channel deleted.
 *  - In game but not on an LEO team -> same flow with VC "LEO team".
 */
const { ChannelType, PermissionFlagsBits } = require('discord.js');
const erlc = require('../lib/erlc');
const { ErlcClient } = require('../lib/erlc');
const vcStatus = require('./vcStatus');
const config = require('../config');

const R = config.rto;

// userId -> { channelId, reason: 'callsign'|'leo' }
const holds = new Map();

function init(client, guild) {
  client.on('voiceStateUpdate', (oldS, newS) => onVoice(guild, oldS, newS).catch(() => {}));
  client.on('guildMemberUpdate', (_o, m) => recheck(guild, m).catch(() => {}));
  setInterval(() => sweep(guild).catch(() => {}), 30 * 1000);
}

function hasCallsign(member) {
  return R.callsignRegex.test(member.displayName);
}

/** null = fine, 'callsign' or 'leo' = violation */
function violation(member) {
  if (!hasCallsign(member)) return 'callsign';
  const player = vcStatus.findInGame(member);
  if (player && !R.leoTeams.includes(player.Team)) return 'leo';
  return null;
}

async function onVoice(guild, oldS, newS) {
  const member = newS.member;
  if (!member || member.user.bot) return;

  // Left a hold channel -> delete it
  const hold = holds.get(member.id);
  if (hold && oldS.channelId === hold.channelId && newS.channelId !== hold.channelId) {
    await release(guild, member.id, /*moveBack*/ false);
    return;
  }

  // Joined RTO -> enforce
  if (newS.channelId === R.vcId) {
    const v = violation(member);
    if (v) await pullOut(guild, member, v);
  }
}

async function pullOut(guild, member, reason) {
  if (holds.has(member.id)) return;
  try {
    const rto = guild.channels.cache.get(R.vcId);
    const channel = await guild.channels.create({
      name: reason === 'callsign' ? R.callsignChannelName : R.leoChannelName,
      type: ChannelType.GuildVoice,
      parent: rto ? rto.parentId : null,
      permissionOverwrites: [
        { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
        { id: config.priority.staffRoleId, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect] },
        { id: member.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect] }
      ],
      reason: 'RTO enforcement'
    });
    holds.set(member.id, { channelId: channel.id, reason });
    await member.voice.setChannel(channel, 'RTO enforcement');
    await channel.send({
      content: `<@${member.id}> ${reason === 'callsign' ? R.callsignMsg : R.leoMsg}`,
      allowedMentions: { users: [member.id] }
    }).catch(() => {});
  } catch {
    // silent: missing perms / member left voice mid-move
    const h = holds.get(member.id);
    if (h) await release(guild, member.id, false).catch(() => {});
  }
}

async function release(guild, userId, moveBack) {
  const hold = holds.get(userId);
  if (!hold) return;
  holds.delete(userId);
  const member = await guild.members.fetch(userId).catch(() => null);
  if (moveBack && member && member.voice.channelId === hold.channelId) {
    await member.voice.setChannel(R.vcId, 'RTO enforcement resolved').catch(() => {});
  }
  const channel = guild.channels.cache.get(hold.channelId);
  if (channel) await channel.delete('RTO enforcement resolved').catch(() => {});
}

async function recheck(guild, member) {
  const hold = holds.get(member.id);
  if (!hold) return;
  const v = violation(member);
  if (v == null || v !== hold.reason) {
    await release(guild, member.id, /*moveBack*/ true);
  }
}

async function sweep(guild) {
  // Re-validate everyone currently held (covers in-game team changes)
  for (const userId of [...holds.keys()]) {
    const member = await guild.members.fetch(userId).catch(() => null);
    if (!member) { await release(guild, userId, false); continue; }
    if (!member.voice.channelId || member.voice.channelId !== holds.get(userId)?.channelId) {
      await release(guild, userId, false);
      continue;
    }
    await recheck(guild, member);
  }

  // And catch anyone sitting in RTO who slipped through
  const rto = guild.channels.cache.get(R.vcId);
  if (rto && rto.isVoiceBased()) {
    for (const member of rto.members.values()) {
      if (member.user.bot) continue;
      const v = violation(member);
      if (v) await pullOut(guild, member, v).catch(() => {});
    }
  }
}

module.exports = { init };
