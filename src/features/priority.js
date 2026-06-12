'use strict';
/**
 * /priority request
 *  Modal (Components V2): user select (up to 5) + priority type + duration dropdown + reason.
 *  -> Private thread in PRIORITY channel, visible to requester + staff role.
 *  -> CV2 container auto-populated from Dock (roblox link) + public Roblox APIs
 *     (username + headshot avatar) + ERLC (location/vehicle).
 *  -> Pings staff role, PMs in-game staff, and on approval runs :prty / :h / TTS in RTO.
 */
const { ChannelType, MessageFlags, PermissionsBitField } = require('discord.js');
const erlc = require('../lib/erlc');
const { ErlcClient } = require('../lib/erlc');
const dock = require('../lib/dock');
const roblox = require('../lib/roblox');
const resolver = require('../lib/resolver');
const tts = require('../lib/tts');
const config = require('../config');

const P = config.priority;

// threadId -> request state
const requests = new Map();

/* ----------------------------- modal ----------------------------- */

function buildModal(customId, preset = {}) {
  return {
    custom_id: customId,
    title: 'Priority Request',
    components: [
      {
        type: 18, // Label
        label: 'Involved users',
        description: 'Select up to five people involved in the priority.',
        component: {
          type: 5, // User Select
          custom_id: 'p_users',
          min_values: 0,
          max_values: 5,
          required: false
        }
      },
      {
        type: 18,
        label: 'Priority type',
        component: {
          type: 4, // Text Input
          custom_id: 'p_type',
          style: 1, // Short
          max_length: 100,
          required: true,
          value: preset.type || undefined
        }
      },
      {
        type: 18,
        label: 'Priority duration',
        component: {
          type: 3, // String Select
          custom_id: 'p_duration',
          required: true,
          options: [
            { label: '15 Minutes', value: '15', default: preset.duration === 15 },
            { label: '20 Minutes', value: '20', default: preset.duration === 20 },
            { label: '25 Minutes', value: '25', default: preset.duration === 25 }
          ]
        }
      },
      {
        type: 18,
        label: 'Reason for the priority',
        component: {
          type: 4,
          custom_id: 'p_reason',
          style: 2, // Paragraph
          max_length: 1000,
          required: true,
          value: preset.reason || undefined
        }
      }
    ]
  };
}

/** Works across discord.js versions: pull every submitted value by custom_id. */
function collectModalValues(interaction) {
  const out = {};
  try {
    for (const [id, comp] of interaction.fields.fields) {
      out[id] = comp.values ?? comp.value ?? null;
    }
  } catch { /* fall through to raw walk */ }
  const walk = comps => {
    for (const c of comps || []) {
      const id = c.customId || c.custom_id;
      if (id && out[id] == null) out[id] = c.values ?? c.value ?? null;
      walk(c.components || (c.component ? [c.component] : []));
    }
  };
  try { walk(interaction.components); } catch {}
  return out;
}

/* ------------------------- card rendering ------------------------ */

async function buildUserSection(guild, userId) {
  const member = await guild.members.fetch(userId).catch(() => null);
  const discordName = member ? member.user.username : `<@${userId}>`;

  // Dock: Discord -> Roblox ID, then public Roblox APIs for username + headshot
  const robloxId = await dock.robloxIdByDiscord(userId);
  const prof = robloxId ? await roblox.profile(robloxId) : null;
  let robloxName = (prof && prof.name) || null;

  // Fallback if not Dock-verified: find them in game via the nickname rule
  if (!robloxName && member) {
    const nameLower = member.displayName.toLowerCase();
    for (const p of erlc.getPlayers()) {
      const rb = ErlcClient.parsePlayer(p.Player).name;
      if (nameLower.includes(rb.toLowerCase())) { robloxName = rb; break; }
    }
  }

  let location = 'Not in game';
  let vehicle = 'None';
  if (robloxName) {
    const player = erlc.findPlayerByName(robloxName);
    if (player) {
      location = ErlcClient.formatLocation(player) || 'Unknown';
      const veh = erlc.findVehicleByOwner(robloxName);
      if (veh) vehicle = veh.Name;
    }
  }

  // Avatar photo: Roblox headshot first, Discord avatar as guaranteed fallback
  const thumb = (prof && prof.headshot) ||
    (member ? member.displayAvatarURL({ extension: 'png', size: 128 })
            : 'https://cdn.discordapp.com/embed/avatars/0.png');

  return {
    type: 9, // Section
    components: [{
      type: 10,
      content:
        `**Roblox Username:** ${robloxName || 'Unknown'}\n` +
        `**Discord Username:** ${discordName}\n` +
        `**Current Location:** ${location}\n` +
        `**Current Vehicle:** ${vehicle}`
    }],
    accessory: { type: 11, media: { url: thumb } }
  };
}

function buildContainer(state, mode) {
  const titles = {
    pending: 'Priority Request',
    approved: 'Approved Priority',
    denied: 'Denied Priority',
    voided: 'Voided Priority'
  };

  let info =
    `## Priority Information\n` +
    `**Requested Priority:** ${state.type}\n` +
    `**Priority Reason:** ${state.reason}\n` +
    `**Duration:** ${state.duration} Minutes`;
  if (mode === 'approved' && state.endsAt) {
    info += `\n**Time Remaining:** <t:${Math.floor(state.endsAt / 1000)}:R>`;
  }

  const buttons = [];
  if (mode === 'pending') {
    buttons.push(
      { type: 2, style: 3, label: 'Approve', custom_id: 'prio:approve', emoji: { id: P.approveEmoji.id, name: P.approveEmoji.name } },
      { type: 2, style: 4, label: 'Deny', custom_id: 'prio:deny', emoji: { id: P.denyEmoji.id, name: P.denyEmoji.name } }
    );
  } else if (mode === 'approved') {
    buttons.push(
      { type: 2, style: 2, label: 'Void', custom_id: 'prio:void', emoji: { id: P.denyEmoji.id, name: P.denyEmoji.name } },
      { type: 2, style: 2, label: 'Edit', custom_id: 'prio:edit', emoji: { id: P.editEmoji.id, name: P.editEmoji.name } }
    );
  }

  const container = {
    type: 17, // Container
    components: [
      { type: 12, items: [{ media: { url: P.headerImage } }] },
      { type: 10, content: `# ${P.titleEmoji} Texas State Roleplay - ${titles[mode]}\n` },
      { type: 14, spacing: 2 },
      {
        type: 10,
        content: 'You have requested a priority. A priority is so that we can ensure that our server has fair balanced and passive role play at all time. A priority can be voided by a staff member at any time. Make sure to follow all rules and have fun!'
      },
      { type: 14, spacing: 2 },
      ...state.sections,
      { type: 14, spacing: 2 },
      { type: 10, content: info },
      { type: 14, spacing: 2 },
      { type: 12, items: [{ media: { url: P.footerImage } }] }
    ]
  };

  if (buttons.length) {
    container.components.push({ type: 14, spacing: 2 }, { type: 1, components: buttons });
  }
  if (mode === 'approved') container.accent_color = P.approvedAccent;
  if (mode === 'denied' || mode === 'voided') container.accent_color = 0xed4245;

  return container;
}

/* ------------------------- in-game helpers ----------------------- */

/** PM every in-game player whose Discord member has the staff role. */
async function pmInGameStaff(guild) {
  const names = [];
  for (const p of erlc.getPlayers()) {
    const { name } = ErlcClient.parsePlayer(p.Player);
    const member = await resolver.memberForRoblox(guild, name);
    if (member && member.roles.cache.has(P.staffRoleId)) names.push(name);
  }
  if (names.length) erlc.pm(names.join(','), P.staffPm);
}

/* ----------------------------- handlers -------------------------- */

async function handleCommand(interaction) {
  if (interaction.options.getSubcommand() !== 'request') return;
  await interaction.showModal(buildModal('prio_modal'));
}

async function handleModal(interaction) {
  const guild = interaction.guild;
  const vals = collectModalValues(interaction);

  const users = Array.isArray(vals.p_users) ? vals.p_users.slice(0, 5) : [];
  const type = String(vals.p_type || 'Unknown').trim();
  const duration = parseInt(Array.isArray(vals.p_duration) ? vals.p_duration[0] : vals.p_duration, 10) || 15;
  const reason = String(vals.p_reason || 'No reason provided').trim();

  /* ----- edit flow: prio_edit:<threadId> ----- */
  if (interaction.customId.startsWith('prio_edit:')) {
    const threadId = interaction.customId.split(':')[1];
    const state = requests.get(threadId);
    if (!state) return interaction.reply({ content: 'This priority no longer exists.', flags: MessageFlags.Ephemeral });
    state.type = type;
    state.reason = reason;
    state.duration = duration;
    state.endsAt = Date.now() + duration * 60 * 1000;
    erlc.command(`:prty ${duration * 60}`);
    await updateCard(interaction.client, state, 'approved');
    return interaction.reply({ content: 'Priority updated.', flags: MessageFlags.Ephemeral });
  }

  /* ----- new request ----- */
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const parent = await guild.channels.fetch(P.channelId).catch(() => null);
  if (!parent) return interaction.editReply('Priority channel not found.');

  const thread = await parent.threads.create({
    name: `priority-${interaction.user.username}`.slice(0, 90),
    type: ChannelType.PrivateThread,
    invitable: false,
    reason: `Priority request by ${interaction.user.tag}`
  });

  // Requester first, then selected users (deduped)
  const involved = [interaction.user.id, ...users.filter(u => u !== interaction.user.id)];
  const sections = [];
  for (const uid of involved) sections.push(await buildUserSection(guild, uid));

  const state = {
    threadId: thread.id,
    messageId: null,
    requesterId: interaction.user.id,
    involved, sections, type, duration, reason,
    endsAt: null
  };
  requests.set(thread.id, state);

  // Role ping (also pulls staff-role members into the private thread) + requester
  await thread.send({
    content: `<@&${P.staffRoleId}> <@${interaction.user.id}>`,
    allowedMentions: { roles: [P.staffRoleId], users: [interaction.user.id] }
  });

  const msg = await thread.send({
    flags: MessageFlags.IsComponentsV2,
    components: [buildContainer(state, 'pending')]
  });
  state.messageId = msg.id;

  // In-game: PM staff. Fire and forget, never blocks the reply.
  pmInGameStaff(guild).catch(() => {});

  await interaction.editReply(`Priority request submitted: ${thread.toString()}`);
}

async function updateCard(client, state, mode) {
  const thread = await client.channels.fetch(state.threadId).catch(() => null);
  if (!thread) return;
  const msg = await thread.messages.fetch(state.messageId).catch(() => null);
  if (!msg) return;
  await msg.edit({
    flags: MessageFlags.IsComponentsV2,
    components: [buildContainer(state, mode)]
  }).catch(() => {});
}

async function handleButton(interaction) {
  const state = requests.get(interaction.channelId);
  if (!state) {
    return interaction.reply({ content: 'This priority is no longer tracked (bot restarted?).', flags: MessageFlags.Ephemeral });
  }
  if (!interaction.member.roles.cache.has(P.staffRoleId)) {
    return interaction.reply({ content: 'Only staff can use these buttons.', flags: MessageFlags.Ephemeral });
  }

  const action = interaction.customId.split(':')[1];
  const guild = interaction.guild;

  if (action === 'edit') {
    return interaction.showModal(buildModal(`prio_edit:${state.threadId}`, state));
  }

  await interaction.deferUpdate();

  if (action === 'approve') {
    state.endsAt = Date.now() + state.duration * 60 * 1000;
    await updateCard(interaction.client, state, 'approved');

    // In-game: start the priority timer + announce
    erlc.command(`:prty ${state.duration * 60}`);
    erlc.hint(`Priority started: ${state.type} (${state.duration} minutes). Reason: ${state.reason}`.slice(0, 200));

    // RTO voice announcement (open-source TTS via Piper)
    tts.announce(guild, P.rtoVcId,
      `Attention all units. A ${state.type} priority has been approved for ${state.duration} minutes.`
    ).catch(() => {});

  } else if (action === 'deny') {
    await updateCard(interaction.client, state, 'denied');

  } else if (action === 'void') {
    state.endsAt = null;
    await updateCard(interaction.client, state, 'voided');
    erlc.command(':prty 0');
    erlc.hint('The active priority has been voided by staff.');
  }
}

module.exports = {
  commandData: {
    name: 'priority',
    description: 'Priority management',
    options: [{
      type: 1, // SUB_COMMAND
      name: 'request',
      description: 'Request a priority'
    }]
  },
  handleCommand,
  handleModal,
  handleButton
};
