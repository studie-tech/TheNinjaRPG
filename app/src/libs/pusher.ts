import crypto from "node:crypto";
import type { UserRank, UserStatus } from "@/drizzle/constants";
import { env } from "@/env/server.mjs";
import type { MapMovement } from "@/libs/sector-map/footing";
import { isUserCurrentlyStealthed } from "@/libs/stealth";
import { chunkArray } from "@/utils/array";

/** Pusher and Soketi accept at most this many channels in one event request. */
export const PUSHER_MAX_CHANNELS_PER_EVENT = 100;

// declare Pusher class with async send method
// Taken from https://github.com/pusher/pusher-http-node/issues/173
// REASON: works with edge deployments, which the official package does not
export class Pusher {
  private app_id: string;
  private key: string;
  private secret: string;

  constructor(app_id: string, key: string, secret: string, _cluster: string) {
    this.app_id = app_id;
    this.key = key;
    this.secret = secret;
  }

  /**
   * Triggers the same event on one or more channels. A channel list is sent as one
   * request per {@link PUSHER_MAX_CHANNELS_PER_EVENT} channels, the HTTP API's limit.
   * @param channels - channel name, or the channels that all receive this payload
   * @param event - event name
   * @param data - JSON object or string to send
   */
  async trigger(channels: string | string[], event: string, data: object | string) {
    const payload = typeof data === "string" ? data : JSON.stringify(data);
    if (typeof channels === "string") {
      return this._send({ name: event, data: payload, channel: channels });
    }
    const batches = chunkArray([...new Set(channels)], PUSHER_MAX_CHANNELS_PER_EVENT);
    await Promise.all(
      batches.map((batch) =>
        this._send({ name: event, data: payload, channels: batch }),
      ),
    );
  }

  private async _send(event: {
    name: string;
    data: string;
    channel?: string;
    channels?: string[];
  }) {
    const timestamp = (Date.now() / 1000) | 0;
    const body = JSON.stringify(event);
    const md5 = this._md5(body);
    const signature = await this._createSignature(timestamp, body, md5);

    // Send event to pusher using fetch, use try/catch to handle errors
    try {
      const endpoint =
        env.NODE_ENV === "development"
          ? `http://127.0.0.1:6001/apps/${this.app_id}/events?auth_key=${this.key}&auth_timestamp=${timestamp}&auth_version=1.0&body_md5=${md5}&auth_signature=${signature}`
          : `https://soketi.theninja-rpg.com/apps/${this.app_id}/events?auth_key=${this.key}&auth_timestamp=${timestamp}&auth_version=1.0&body_md5=${md5}&auth_signature=${signature}`;
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: body,
      });
      if (!response.ok) console.error("Pusher event request failed", response.status);
    } catch (error) {
      console.error("Error", error);
    }
  }
  private _md5(str: string) {
    return crypto.createHash("md5").update(str).digest("hex");
  }

  private async _createSignature(timestamp: number, _body: string, md5: string) {
    const stringToSign = `POST\n/apps/${this.app_id}/events\nauth_key=${this.key}&auth_timestamp=${timestamp}&auth_version=1.0&body_md5=${md5}`;
    const encoder = new TextEncoder();
    const encodedData = encoder.encode(stringToSign);
    const encodedSecret = encoder.encode(this.secret);
    const importedKey = await crypto.subtle.importKey(
      "raw",
      encodedSecret,
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    );
    const signature = await crypto.subtle.sign(
      { name: "HMAC", hash: "SHA-256" },
      importedKey,
      encodedData,
    );
    const signatureArray = Array.from(new Uint8Array(signature));
    const signatureHex = signatureArray
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
    return signatureHex;
  }
}

export const getServerPusher = () => {
  const pusher = new Pusher(
    process.env.PUSHER_APP_ID,
    process.env.NEXT_PUBLIC_PUSHER_APP_KEY,
    process.env.PUSHER_APP_SECRET,
    process.env.NEXT_PUBLIC_PUSHER_APP_CLUSTER,
  );
  return pusher;
};
export type PusherClient = ReturnType<typeof getServerPusher>;

/** Pusher socket ids are two decimal numbers joined by a dot. */
export const PUSHER_SOCKET_ID_PATTERN = /^\d+\.\d+$/;

/**
 * Signs a private channel subscription for one socket, in the Pusher protocol's
 * `key:HMAC-SHA256(secret, "socketId:channel")` form. Callers decide whether the
 * account may join the channel before signing.
 */
export const authorizePrivateChannel = (socketId: string, channelName: string) => {
  const signature = crypto
    .createHmac("sha256", process.env.PUSHER_APP_SECRET)
    .update(`${socketId}:${channelName}`)
    .digest("hex");
  return `${process.env.NEXT_PUBLIC_PUSHER_APP_KEY}:${signature}`;
};

/**
 * Broadcast positions and status only. Viewer-specific identity and allegiance come
 * from the authenticated sector snapshot so anonymous fighters cannot leak through presence events.
 * experience and rank are required so bracket filters never fail closed on a missing field
 * for a non-stealth presence update.
 * @param pusher - The Pusher client instance.
 * @param user - The user object containing the updated information.
 */
export const updateUserOnMap = async (
  pusher: PusherClient,
  sector: number,
  user: MapMovement & {
    userId: string;
    sector: number;
    longitude: number;
    latitude: number;
    location: string | null;
    villageId?: string | null;
    battleId?: string | null;
    curHealth?: number;
    maxHealth?: number;
    level: number;
    experience: number;
    rank: UserRank;
    isElder?: boolean;
    status: UserStatus;
    stealthActive?: boolean;
    stealthActivatedAt?: Date | string | null;
    stealth?: number;
  },
) => {
  const { stealthActive = false, stealth } = user;
  // Battle snapshots store dates as JSON strings.
  const stealthActivatedAt =
    typeof user.stealthActivatedAt === "string"
      ? new Date(user.stealthActivatedAt)
      : user.stealthActivatedAt;
  await pusher.trigger(sector.toString(), "event", {
    ...(user.movedAt !== undefined ? { movedAt: user.movedAt } : {}),
    ...(user.arrival && sector === user.sector ? { arrival: user.arrival } : {}),
    userId: user.userId,
    longitude: user.longitude,
    latitude: user.latitude,
    sector: user.sector,
    status: user.status,
    location: user.location,
    villageId: user?.villageId ?? null,
    battleId: user?.battleId ?? null,
    level: user.level,
    experience: user.experience,
    rank: user.rank,
    ...(user.isElder !== undefined ? { isElder: user.isElder } : {}),
    // Stored flags can outlive stealth. Explicit hide and reveal events omit expiry data.
    stealthActive:
      stealthActivatedAt !== undefined && stealth !== undefined
        ? isUserCurrentlyStealthed({ stealthActive, stealthActivatedAt, stealth })
        : stealthActive,
    ...(user.curHealth ? { curHealth: user.curHealth } : {}),
    ...(user.maxHealth ? { maxHealth: user.maxHealth } : {}),
  });
};

/**
 * Triggers a raid team update event on the sector channel.
 * This notifies all users in the sector that raid teams have changed.
 * @param pusher - The Pusher client instance.
 * @param sector - The sector number where the raid team update occurred.
 */
export const updateRaidTeamsOnSector = async (
  pusher: PusherClient,
  sector: number | null,
) => {
  if (sector === null) return;
  await pusher.trigger(sector.toString(), "raidTeamUpdate", {
    type: "raidTeamUpdate",
  });
};

/**
 * Broadcasts a raid availability change event on the sector channel.
 * This notifies all users in the sector that raids have changed (e.g., new raid activated).
 * @param pusher - The Pusher client instance.
 * @param sector - The sector number where the raid availability changed.
 */
export const broadcastRaidAvailability = async (
  pusher: PusherClient,
  sector: number | null,
) => {
  if (sector === null) return;
  await pusher.trigger(sector.toString(), "raidAvailabilityChange", {
    type: "raidAvailabilityChange",
  });
};
