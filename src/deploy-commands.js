'use strict';
/** Registers the /priority command on your guild. Run once: npm run deploy */
const { REST, Routes } = require('discord.js');
const config = require('./config');
const priority = require('./features/priority');

(async () => {
  const rest = new REST().setToken(config.token);
  await rest.put(
    Routes.applicationGuildCommands(config.clientId, config.guildId),
    { body: [priority.commandData] }
  );
  console.log('Commands deployed.');
})().catch(console.error);
