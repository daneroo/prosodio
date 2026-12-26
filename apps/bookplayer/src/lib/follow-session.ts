/**
 * Follow session: the one audiobookshelf connection behind follow mode.
 * A module-level store read through useSyncExternalStore, so it survives
 * client-side navigation (the entry route now; book switches later). Views
 * hold it while mounted; the socket closes a few seconds after the last one
 * unmounts, so a navigation between follow views keeps the connection.
 *
 * The API key is per device (localStorage), read only after mount so server
 * rendering and hydration agree.
 *
 * Each newly reported item is resolved to a library book by the server's
 * identity map; `followed` is the last tick of an item that resolved to a
 * book. Every tick also feeds the remote clock, which the follow player
 * reads several times a second, plus this device's offset.
 *
 * The API key and the offset are per device (localStorage); the offset and
 * the clock's rate survive book switches.
 */
import { useEffect, useSyncExternalStore } from "react";
import { io } from "socket.io-client";

import { connect } from "#/lib/audiobookshelf-socket";
import {
  DEFAULT_OFFSET_SEC,
  applyOffset,
  nudgeOffset,
  parseStoredOffset,
} from "#/lib/follow-offset";
import { START_RATE, nextListeningRate } from "#/lib/listening-rate";
import { START, applyTick, readClock } from "#/lib/remote-clock";
import { resolveFollowBook } from "#/server/follow";
import type { FollowResolution } from "#/lib/identity-map";
import type { ListeningRate } from "#/lib/listening-rate";
import type { ClockReading, RemoteClock } from "#/lib/remote-clock";
import type {
  AudiobookshelfSocket,
  SocketEvent,
  SocketStatus,
  Tick,
} from "#/lib/audiobookshelf-socket";

/** "idle": not started yet (server render, first client render) or closed. */
export type FollowStatus = "idle" | "no-key" | SocketStatus;

export interface FollowState {
  status: FollowStatus;
  hasKey: boolean;
  lastTick: Tick | null;
  /** The identity map's answer for `lastTick`'s item; null while pending. */
  resolution: { itemId: string; result: FollowResolution } | null;
  /** The last tick whose item resolved to a library book. */
  followed: { bookId: string; tick: Tick } | null;
  clock: RemoteClock;
  /** For showing and for listening times only; the clock keeps its own. */
  listeningRate: ListeningRate;
  /** Real seconds of lead; see follow-offset. */
  offsetSec: number;
}

/** Holds the session while mounted; `url` is the configured audiobookshelf URL. */
export function useFollowSession(url: string): FollowState {
  const snapshot = useSyncExternalStore(subscribe, getState, getServerState);
  useEffect(() => acquire(url), [url]);
  return snapshot;
}

/** The displayed audio position for `bookId` (remote clock plus offset):
 *  null unless the clock runs on the item that resolved to that book. */
export function readFollowedPosition(
  session: FollowState,
  bookId: string,
  nowMs: number,
): ClockReading | null {
  const followed = session.followed;
  if (followed?.bookId !== bookId) return null;
  if (session.clock.last?.itemId !== followed.tick.itemId) return null;
  const reading = readClock(session.clock, nowMs);
  return reading && applyOffset(reading, session.offsetSec, session.clock.rate);
}

export function nudgeFollowOffset(direction: 1 | -1): void {
  const offsetSec = nudgeOffset(state.offsetSec, direction);
  try {
    localStorage.setItem(OFFSET_STORAGE_KEY, String(offsetSec));
  } catch {
    /* persistence is best-effort */
  }
  set({ offsetSec });
}

/** Whether this device has a key stored, on any page. Only follow views hold
 *  the session, so without one the key is looked up here. */
export function useHasApiKey(): boolean {
  const { hasKey } = useSyncExternalStore(subscribe, getState, getServerState);
  useEffect(() => {
    if (!socket) set({ hasKey: readApiKey() !== null });
  }, []);
  return hasKey;
}

export function saveApiKey(key: string): void {
  const apiKey = key.trim();
  if (!apiKey) return;
  try {
    localStorage.setItem(API_KEY_STORAGE_KEY, apiKey);
  } catch {
    /* persistence is best-effort; the session still connects below */
  }
  closeSocket();
  set(NO_TICKS);
  ensureConnected(apiKey);
}

export function forgetApiKey(): void {
  try {
    localStorage.removeItem(API_KEY_STORAGE_KEY);
  } catch {
    /* persistence is best-effort */
  }
  closeSocket();
  set({ status: "no-key", hasKey: false, ...NO_TICKS });
}

const API_KEY_STORAGE_KEY = "bookplayer:follow-api-key";
const OFFSET_STORAGE_KEY = "bookplayer:follow-offset";
const CLOSE_DELAY_MS = 5000;

const NO_TICKS = {
  lastTick: null,
  resolution: null,
  followed: null,
  clock: START,
  listeningRate: START_RATE,
};
const INITIAL: FollowState = {
  status: "idle",
  hasKey: false,
  ...NO_TICKS,
  offsetSec: DEFAULT_OFFSET_SEC,
};

let state = INITIAL;
const listeners = new Set<() => void>();
let url: string | null = null;
let socket: AudiobookshelfSocket | null = null;
let holders = 0;
let closeTimer: ReturnType<typeof setTimeout> | null = null;
/** The item a resolveFollowBook call is in flight for. */
let resolvingItemId: string | null = null;

function acquire(nextUrl: string): () => void {
  holders += 1;
  if (closeTimer) {
    clearTimeout(closeTimer);
    closeTimer = null;
  }
  if (url !== nextUrl) {
    url = nextUrl;
    closeSocket();
  }
  if (!socket) {
    set({ offsetSec: readOffset() });
    ensureConnected(readApiKey());
  }
  return release;
}

function release(): void {
  holders -= 1;
  if (holders > 0) return;
  closeTimer = setTimeout(() => {
    closeTimer = null;
    closeSocket();
    set({ status: "idle", ...NO_TICKS });
  }, CLOSE_DELAY_MS);
}

function ensureConnected(apiKey: string | null): void {
  if (!url) return;
  if (!apiKey) {
    set({ status: "no-key", hasKey: false });
    return;
  }
  set({ hasKey: true });
  socket = connect({ url, apiKey, io });
  socket.subscribe(onSocketEvent);
}

function onSocketEvent(event: SocketEvent): void {
  if (event.type === "status") set({ status: event.status });
  else onTick(event.tick);
}

function onTick(tick: Tick): void {
  const applied = applyTick(state.clock, tick);
  const read = {
    lastTick: tick,
    clock: applied.clock,
    listeningRate: nextListeningRate(state.listeningRate, applied),
  };
  const known = state.resolution;
  if (known?.itemId === tick.itemId && !("unknown" in known.result)) {
    set({ ...read, ...followedPatch(known.result, tick) });
    return;
  }
  // A new item, or one the server didn't know yet (its map rebuilds on a
  // miss, at most once a minute): ask again.
  set({
    ...read,
    resolution: known?.itemId === tick.itemId ? known : null,
  });
  if (resolvingItemId === tick.itemId) return;
  resolvingItemId = tick.itemId;
  resolveFollowBook({ data: tick.itemId })
    .then((result) => {
      if (resolvingItemId !== tick.itemId) return;
      resolvingItemId = null;
      const latest = state.lastTick;
      if (latest?.itemId !== tick.itemId) return;
      set({
        resolution: { itemId: tick.itemId, result },
        ...followedPatch(result, latest),
      });
    })
    .catch((error: unknown) => {
      // Asked again on the next tick.
      if (resolvingItemId === tick.itemId) resolvingItemId = null;
      console.warn("[follow] resolve failed", error);
    });
}

function followedPatch(
  result: FollowResolution,
  tick: Tick,
): Partial<FollowState> {
  return "bookId" in result
    ? { followed: { bookId: result.bookId, tick } }
    : {};
}

function closeSocket(): void {
  socket?.close();
  socket = null;
  resolvingItemId = null;
}

function readApiKey(): string | null {
  try {
    return localStorage.getItem(API_KEY_STORAGE_KEY);
  } catch {
    return null;
  }
}

function readOffset(): number {
  try {
    return parseStoredOffset(localStorage.getItem(OFFSET_STORAGE_KEY));
  } catch {
    return DEFAULT_OFFSET_SEC;
  }
}

function set(patch: Partial<FollowState>): void {
  state = { ...state, ...patch };
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function getState(): FollowState {
  return state;
}

function getServerState(): FollowState {
  return INITIAL;
}
