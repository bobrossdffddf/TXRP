'use strict';
/**
 * Cached ER:LC API client.
 *  - One poller fetches /v2/server (players, vehicles, mod calls) on an interval;
 *    every feature reads the shared snapshot, so we never hammer the API.
 *  - Honors X-RateLimit-* headers and 429 retry_after.
 *  - Commands go through a serialized queue (POST /command bucket is ~1 req / 5s).
 */
const { request } = require('undici');
const config = require('../config');

const BASE = 'https://api.erlc.gg';

class ErlcClient {
  constructor() {
    this.snapshot = null;          // last good /v2/server payload
    this.snapshotAt = 0;
    this.cmdQueue = [];
    this.cmdRunning = false;
    this.nextCmdAt = 0;
    this.nextGetAt = 0;
    this._timer = null;
  }

  start() {
    if (this._timer) return;
    const tick = () => this.refresh().catch(() => {});
    tick();
    this._timer = setInterval(tick, config.erlcPollMs);
  }

  async _get(path) {
    if (Date.now() < this.nextGetAt) return null;
    const res = await request(BASE + path, {
      method: 'GET',
      headers: { 'server-key': config.erlcServerKey }
    });
    this._noteRateLimit(res.headers);
    if (res.statusCode === 429) {
      const body = await res.body.json().catch(() => ({}));
      this.nextGetAt = Date.now() + ((body.retry_after || 5) * 1000);
      return null;
    }
    if (res.statusCode !== 200) {
      await res.body.text().catch(() => {});
      return null;
    }
    return res.body.json();
  }

  _noteRateLimit(headers) {
    const remaining = Number(headers['x-ratelimit-remaining']);
    const reset = Number(headers['x-ratelimit-reset']);
    if (!Number.isNaN(remaining) && remaining <= 0 && !Number.isNaN(reset)) {
      this.nextGetAt = Math.max(this.nextGetAt, reset * 1000);
    }
  }

  /** Refresh the shared snapshot (players + vehicles + mod calls in ONE request). */
  async refresh() {
    const data = await this._get('/v2/server?Players=true&Vehicles=true&ModCalls=true');
    if (data) {
      this.snapshot = data;
      this.snapshotAt = Date.now();
    }
    return this.snapshot;
  }

  /** Players currently in game. [{Team, Player:"Name:Id", Callsign, Location, Permission}] */
  getPlayers() {
    return (this.snapshot && this.snapshot.Players) || [];
  }

  getVehicles() {
    return (this.snapshot && this.snapshot.Vehicles) || [];
  }

  getModCalls() {
    return (this.snapshot && this.snapshot.ModCalls) || [];
  }

  /** Split "Name:Id" -> { name, id } */
  static parsePlayer(playerStr) {
    const i = playerStr.lastIndexOf(':');
    if (i === -1) return { name: playerStr, id: null };
    return { name: playerStr.slice(0, i), id: playerStr.slice(i + 1) };
  }

  /** Case-insensitive lookup of an in-game player by roblox username. */
  findPlayerByName(robloxName) {
    const lower = String(robloxName).toLowerCase();
    return this.getPlayers().find(
      p => ErlcClient.parsePlayer(p.Player).name.toLowerCase() === lower
    ) || null;
  }

  /** Vehicle currently owned/driven by a roblox username, if any. */
  findVehicleByOwner(robloxName) {
    const lower = String(robloxName).toLowerCase();
    return this.getVehicles().find(v => String(v.Owner).toLowerCase() === lower) || null;
  }

  /** "2083 Park Street | Postal: 218" or null */
  static formatLocation(player) {
    const loc = player && player.Location;
    if (!loc) return null;
    const parts = [];
    if (loc.BuildingNumber) parts.push(loc.BuildingNumber);
    if (loc.StreetName) parts.push(loc.StreetName);
    if (!parts.length) return null;
    return `${parts.join(' ')} | Postal: ${loc.PostalCode || '?'}`;
  }

  /** Queue an in-game command (":pm user msg", ":h msg", ":prty 900"...). Fire-and-forget safe. */
  command(cmd) {
    return new Promise(resolve => {
      this.cmdQueue.push({ cmd, resolve });
      this._drainCommands();
    });
  }

  pm(robloxName, message) {
    return this.command(`:pm ${robloxName} ${message}`);
  }

  hint(message) {
    return this.command(`:h ${message}`);
  }

  async _drainCommands() {
    if (this.cmdRunning) return;
    this.cmdRunning = true;
    while (this.cmdQueue.length) {
      const wait = this.nextCmdAt - Date.now();
      if (wait > 0) await sleep(wait);
      const { cmd, resolve } = this.cmdQueue.shift();
      let ok = false;
      try {
        const res = await request(BASE + '/v2/server/command', {
          method: 'POST',
          headers: {
            'server-key': config.erlcServerKey,
            'content-type': 'application/json'
          },
          body: JSON.stringify({ command: cmd })
        });
        if (res.statusCode === 429) {
          const body = await res.body.json().catch(() => ({}));
          this.nextCmdAt = Date.now() + ((body.retry_after || 5) * 1000);
          this.cmdQueue.unshift({ cmd, resolve }); // retry once window resets
          continue;
        }
        await res.body.text().catch(() => {});
        ok = res.statusCode === 200;
      } catch { /* server offline etc - silent */ }
      // command bucket: 1 req / 5s
      this.nextCmdAt = Date.now() + 5100;
      resolve(ok);
    }
    this.cmdRunning = false;
  }
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

module.exports = new ErlcClient();
module.exports.ErlcClient = ErlcClient;
