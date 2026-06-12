'use strict';
const { Client, GatewayIntentBits, Events, MessageFlags } = require('discord.js');
const config = require('./config');
const erlc = require('./lib/erlc');

const commsEnforcement = require('./features/commsEnforcement');
const priority = require('./features/priority');
const autoVc = require('./features/autoVc');
const modDrag = require('./features/modDrag');
const vcStatus = require('./features/vcStatus');
const rtoCallsign = require('./features/rtoCallsign');

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildVoiceStates
  ]
});

client.once(Events.ClientReady, async () => {
  console.log(`Logged in as ${client.user.tag}`);

  const guild = await client.guilds.fetch(config.guildId);
  await guild.members.fetch().catch(() => {}); // warm member cache

  erlc.start(); // shared cached ERLC poller

  commsEnforcement.init(client, guild);
  autoVc.init(client, guild).catch(console.error);
  modDrag.init(client, guild);
  vcStatus.init(client, guild);
  rtoCallsign.init(client, guild);

  console.log('All features initialized.');
});

client.on(Events.InteractionCreate, async interaction => {
  try {
    if (interaction.isChatInputCommand() && interaction.commandName === 'priority') {
      return await priority.handleCommand(interaction);
    }
    if (interaction.isModalSubmit() &&
        (interaction.customId === 'prio_modal' || interaction.customId.startsWith('prio_edit:'))) {
      return await priority.handleModal(interaction);
    }
    if (interaction.isButton() && interaction.customId.startsWith('prio:')) {
      return await priority.handleButton(interaction);
    }
  } catch (err) {
    console.error('Interaction error:', err);
    const payload = { content: 'Something went wrong.', flags: MessageFlags.Ephemeral };
    if (interaction.deferred || interaction.replied) {
      interaction.followUp(payload).catch(() => {});
    } else {
      interaction.reply(payload).catch(() => {});
    }
  }
});

process.on('unhandledRejection', err => console.error('Unhandled rejection:', err));

client.login(config.token);
