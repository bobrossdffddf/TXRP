require('dotenv').config();

module.exports = {
  token: process.env.DISCORD_TOKEN,
  clientId: process.env.CLIENT_ID,
  guildId: process.env.GUILD_ID,

  erlcServerKey: process.env.ERLC_SERVER_KEY,
  dockApiKey: process.env.DOCK_API_KEY,

  // ---- Comms enforcement ----
  comms: {
    joinCode: 'R-4-c-J-m-T-S-n-6-a',
    notInDiscordMsg: 'You are not in our comms server. Please join code: R-4-c-J-m-T-S-n-6-a',
    notInVcMsg: 'You are in our comms server but not in a VC. Please join one.',
    pmIntervalMs: 2.5 * 60 * 1000, // PM every 2.5 minutes
    vcGraceMs: 60 * 1000           // in game + in discord but no VC for > 1 min
  },

  // ---- Priority request ----
  priority: {
    channelId: '1513940136813924489',  // thread parent channel
    staffRoleId: '1513940135228473347',// can see thread + press buttons + gets pinged/PMed
    rtoVcId: '1513940138252833002',    // VC the bot joins to TTS-announce
    headerImage: 'https://i.postimg.cc/FRtPb5QZ/Copy-of-Your-paragraph-text-20260610-141356-0000.png',
    footerImage: 'https://i.postimg.cc/fyDBFcLG/smallbanner.png',
    titleEmoji: '<:unknown:1513944681350959386>',
    approveEmoji: { id: '1513943838870208682', name: 'unknown' },
    denyEmoji: { id: '1513943861611729058', name: 'unknown' },
    editEmoji: { id: '1513943406706167939', name: 'unknown' },
    approvedAccent: 4940824,
    staffPm: 'A priority has been requested. Check comms.',
    durations: { '15': 15, '20': 20, '25': 25 } // minutes
  },

  // ---- Auto VC creation ----
  autoVc: {
    // Base VCs the system manages ("Scene 1" style). One of each family always stays.
    baseChannelIds: [
      '1513940138252833006',
      '1513940138730848349',
      '1513940138730848353',
      '1513940139020128297'
    ],
    emptyDeleteMs: 60 * 1000 // delete empty clones after > 1 min
  },

  // ---- Mod scene auto-drag ----
  modDrag: {
    staffSceneVcIds: (process.env.STAFF_SCENE_VC_IDS || '')
      .split(',').map(s => s.trim()).filter(Boolean),
    modCallWindowMs: 15 * 60 * 1000 // consider mod calls answered in the last 15 min
  },

  // ---- VC status -> in-game location ----
  vcStatus: {
    channelIds: [
      '1513940138252833006',
      '1513940138730848346',
      '1513940138730848347',
      '1513940138730848349',
      '1513940138730848350',
      '1513940138730848351'
    ],
    updateEveryMs: 30 * 1000
  },

  // ---- RTO callsign / LEO team enforcement ----
  rto: {
    vcId: '1513940138252833002',
    // HCSO 1000s, TXDPS 2000s, HPD 3000s -> any 4 consecutive digits in the nickname
    callsignRegex: /\d{4}/,
    leoTeams: ['Police', 'Sheriff'], // ERLC teams that count as LEO
    callsignChannelName: 'Callsign Correction',
    leoChannelName: 'LEO team',
    callsignMsg: 'We have detected that you do not have a callsign in your name. To return to RTO please add one to your name.',
    leoMsg: 'We have detected that you are not apart of an LEO team. You must join one to join the RTO.'
  },

  tts: {
    piperBin: process.env.PIPER_BIN || 'piper',
    piperModel: process.env.PIPER_MODEL || ''
  },

  // ERLC poll cadence (cache TTL). All features share one cached snapshot.
  erlcPollMs: 15 * 1000
};
