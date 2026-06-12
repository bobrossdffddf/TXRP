'use strict';
/**
 * Open-source TTS via Piper (https://github.com/rhasspy/piper) + @discordjs/voice.
 * announce(guild, vcId, text) joins the VC, speaks, then leaves.
 */
const { spawn } = require('node:child_process');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const {
  joinVoiceChannel, createAudioPlayer, createAudioResource,
  entersState, AudioPlayerStatus, VoiceConnectionStatus, NoSubscriberBehavior
} = require('@discordjs/voice');
const config = require('../config');

function synth(text) {
  return new Promise((resolve, reject) => {
    const dir = mkdtempSync(path.join(tmpdir(), 'tts-'));
    const out = path.join(dir, 'out.wav');
    const args = ['--output_file', out];
    if (config.tts.piperModel) args.unshift('--model', config.tts.piperModel);
    const proc = spawn(config.tts.piperBin, args, { stdio: ['pipe', 'ignore', 'ignore'] });
    proc.on('error', reject);
    proc.on('close', code => (code === 0 ? resolve({ file: out, dir }) : reject(new Error(`piper exit ${code}`))));
    proc.stdin.write(text);
    proc.stdin.end();
  });
}

async function announce(guild, vcId, text) {
  let wav = null;
  let connection = null;
  try {
    wav = await synth(text);
    const channel = await guild.channels.fetch(vcId).catch(() => null);
    if (!channel || !channel.isVoiceBased()) return false;

    connection = joinVoiceChannel({
      channelId: channel.id,
      guildId: guild.id,
      adapterCreator: guild.voiceAdapterCreator,
      selfDeaf: false
    });
    await entersState(connection, VoiceConnectionStatus.Ready, 15_000);

    const player = createAudioPlayer({ behaviors: { noSubscriber: NoSubscriberBehavior.Play } });
    connection.subscribe(player);
    player.play(createAudioResource(wav.file));
    await entersState(player, AudioPlayerStatus.Playing, 10_000);
    await entersState(player, AudioPlayerStatus.Idle, 60_000);
    return true;
  } catch {
    return false;
  } finally {
    try { if (connection) connection.destroy(); } catch {}
    try { if (wav) rmSync(wav.dir, { recursive: true, force: true }); } catch {}
  }
}

module.exports = { announce, synth };
