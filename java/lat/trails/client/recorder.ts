import { checkExhaustive } from 'external/dev_april_corgi+/js/common/asserts';
import { Disposable } from 'external/dev_april_corgi+/js/common/disposable';
import {
  FIX_BYTES,
  NO_ELEVATION,
  RECORDER_DENIED,
  RECORDER_FIXES,
  RECORDER_FORGET,
  RECORDER_HELLO,
  RECORDER_SNAPSHOT,
  RECORDER_START,
  RECORDER_STOP,
} from 'java/lat/trails/wire/wire';

import { Bridge, getBridge, listenToBridge, postToBridge } from './host/app_host';
import { CollectionModel } from './model/collection_model';
import { EditableLine } from './model/features';
import { DEFAULT_COLLECTION_SCHEMA, titleField, withDefaults } from './model/schema';
import { CollectionSchema } from './workers/collection_schema';
import { haversineMeters } from './tools/measurements';

// About an hour and a half of fixes at FIX_INTERVAL_MS
const FIRST_CAPACITY = 1024;

interface Track {
  id: string;
  startedMillis: number;
  // The collection the track goes into, chosen when it started
  collectionId: string;
  fixes: TrackFixes;
}

// A track as the apps send it, with its fixes file base64 encoded, see TrackFixes#append
interface TrackMessage {
  id: string;
  startedMillis: number;
  collectionId: string;
  fixes: string;
}

type Message = {
  type: typeof RECORDER_SNAPSHOT;
  active?: TrackMessage;
  finished: TrackMessage[];
}|{
  type: typeof RECORDER_FIXES;
  // Base64 encoded like a track's
  fixes: string;
  // Where the first fix goes in the active track's fixes
  index: number;
}|{
  type: typeof RECORDER_DENIED;
};

export interface RecordingState {
  startedMillis: number;
  meters: number;
}

export interface RecorderListener {
  // A track started, or the page found one recording
  trackStarted(): void;
  // A finished track the page watched recording went into the open collection
  trackShown(line: EditableLine): void;
  // What getState or getShown return may differ
  changed(): void;
  locationDenied(): void;
}

/**
 * Talks to the app's recorder, RecordingService on Android and TrackRecorder on iOS, which records
 * while the page is closed, and hands each finished track to the outbox for the collection it
 * started in. The app holds a finished track until the outbox saves or discards it, so a track
 * the outbox loses is handed over again.
 */
export class Recorder extends Disposable {

  /** Returns undefined when the page is not in the app. */
  static connect(collection: CollectionModel, listener: RecorderListener): Recorder|undefined {
    const bridge = getBridge();
    return bridge ? new Recorder(bridge, collection, listener) : undefined;
  }

  private active: Track|undefined;
  // The finished tracks the app still holds, by id
  private readonly finished: Map<string, Track>;
  // The tracks we told the app to forget, which a snapshot it sent before hearing so still lists
  private readonly forgotten: Set<string>;
  // The track we last saw recording, which gets shown when it finishes
  private watchedTrackId: string|undefined;
  // The active track's line, stale once the track has more fixes than it was built from
  private line: {fixes: number; line: EditableLine}|undefined;

  private constructor(
      private readonly bridge: Bridge,
      private readonly collection: CollectionModel,
      private readonly listener: RecorderListener,
  ) {
    super();
    this.active = undefined;
    this.finished = new Map();
    this.forgotten = new Set();
    this.watchedTrackId = undefined;
    this.line = undefined;
    this.registerDisposer(listenToBridge<Message>(bridge, 'recorder', message => {
      this.handleMessage(message);
    }));
    this.registerDisposer(collection.outbox.listen({
      saved: (origin, keys) => {
        this.forgetTracks(origin, keys);
      },
      discarded: (origin, keys) => {
        this.forgetTracks(origin, keys);
      },
    }));
    // The app sends nothing while the page is hidden, so it needs a fresh snapshot once it shows.
    this.registerListener(document, 'visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        postToBridge(this.bridge, {type: RECORDER_HELLO});
      }
    });
    postToBridge(this.bridge, {type: RECORDER_HELLO});
  }

  /** Returns the track being recorded, or undefined when none is. */
  getState(): RecordingState|undefined {
    const active = this.active;
    return active && {startedMillis: active.startedMillis, meters: active.fixes.meters};
  }

  /** Returns the track being recorded, which the map draws. */
  getShown(): EditableLine|undefined {
    return this.active && this.getActiveLine(this.active);
  }

  /** Starts recording a track into the open collection, or else into a new one. */
  start(): void {
    postToBridge(
        this.bridge, {type: RECORDER_START, collectionId: this.collection.getWritableId()});
  }

  stop(): void {
    postToBridge(this.bridge, {type: RECORDER_STOP});
  }

  private handleMessage(message: Message): void {
    if (message.type === RECORDER_SNAPSHOT) {
      this.active = message.active && decodeTrack(message.active);
      this.finished.clear();
      for (const track of message.finished) {
        if (!this.forgotten.has(track.id)) {
          this.finished.set(track.id, decodeTrack(track));
        }
      }
      if (this.active && this.active.id !== this.watchedTrackId) {
        this.watchedTrackId = this.active.id;
        this.listener.trackStarted();
      }
      this.collection.outbox.whenLoaded(() => {
        this.handOver();
      });
      this.listener.changed();
    } else if (message.type === RECORDER_FIXES) {
      const active = this.active;
      if (!active) {
        return;
      }
      // The snapshot can already hold fixes that were written while it was read, but a gap means
      // we missed some.
      const known = active.fixes.length;
      if (message.index > known) {
        postToBridge(this.bridge, {type: RECORDER_HELLO});
        return;
      }
      active.fixes.append(decodeBase64(message.fixes), known - message.index);
      if (active.fixes.length > known) {
        this.listener.changed();
      }
    } else if (message.type === RECORDER_DENIED) {
      this.listener.locationDenied();
    } else {
      checkExhaustive(message);
    }
  }

  // The line takes the track's id, so a track the outbox already holds isn't written twice.
  //
  // A track whose save landed but whose FORGET never reached the app, because the page died in
  // between, goes over again and conflicts with itself. That window is a few milliseconds.
  private handOver(): void {
    const outbox = this.collection.outbox;
    for (const track of this.finished.values()) {
      if (outbox.hasPending(track.collectionId, track.id)) {
        continue;
      }
      // A line needs two points, which a track that never moved doesn't have.
      if (track.fixes.length < 2) {
        this.forget(track);
        continue;
      }

      // The track takes the defaults a feature made in the open collection would, so that it
      // keeps its look once it's saved. Another collection's schema isn't here to ask.
      const open = this.collection.isOpen(track.collectionId);
      const line = this.getTrackLine(track, open ? this.collection.store.schema() : undefined);
      this.collection.addSaved(track.collectionId, line);
      if (open && track.id === this.watchedTrackId) {
        this.listener.trackShown(line);
      }
    }
  }

  // Forgets the tracks behind writes the outbox saved or discarded.
  private forgetTracks(origin: string, keys: string[]): void {
    const outbox = this.collection.outbox;
    for (const key of keys) {
      const track = this.finished.get(key);
      if (track && outbox.getOrigin(track.collectionId) === origin) {
        this.forget(track);
      }
    }
  }

  private forget(track: Track): void {
    this.finished.delete(track.id);
    this.forgotten.add(track.id);
    postToBridge(this.bridge, {type: RECORDER_FORGET, id: track.id});
  }

  // Cached, so the arrays stay the same until the track grows and FeatureLayer and the profile
  // can skip their work
  private getActiveLine(track: Track): EditableLine {
    if (this.line?.line.id === track.id && this.line.fixes === track.fixes.length) {
      return this.line.line;
    }
    const line = this.getTrackLine(track, /* defaultsFrom= */ undefined);
    this.line = {fixes: track.fixes.length, line};
    return line;
  }

  private getTrackLine(track: Track, defaultsFrom: CollectionSchema|undefined): EditableLine {
    const schema = defaultsFrom ?? DEFAULT_COLLECTION_SCHEMA;
    const line: EditableLine = {
      kind: 'line',
      id: track.id,
      version: 0n,
      data: {},
      ...track.fixes.getGeometry(),
    };
    const field = titleField(schema, line);
    if (field !== undefined) {
      line.data[field] = getTrackName(track.startedMillis);
    }
    if (defaultsFrom) {
      line.data = withDefaults(defaultsFrom, line);
    }
    return line;
  }
}

/**
 * A track's fixes in the arrays its line takes. They grow by doubling, so that a fix every few
 * seconds doesn't copy the whole track, and a decoded track starts at its exact size, so that the
 * line placed in the store holds no spare room.
 */
class TrackFixes {

  length: number;
  meters: number;
  private latLngE7: Int32Array;
  // A fix without its own elevation takes one interpolated over time between the fixes around it,
  // or the nearest one's past either end of the track.
  private elevationCentimeters: Int32Array;
  private timeSeconds: BigInt64Array;
  // The last fix with its own elevation, or -1 when none has one
  private lastElevated: number;

  constructor(capacity: number) {
    this.length = 0;
    this.meters = 0;
    this.latLngE7 = new Int32Array(2 * capacity);
    this.elevationCentimeters = new Int32Array(capacity);
    this.timeSeconds = new BigInt64Array(capacity);
    this.lastElevated = -1;
  }

  static decode(base64: string): TrackFixes {
    const bytes = decodeBase64(base64);
    const fixes = new TrackFixes(Math.floor(bytes.length / FIX_BYTES));
    fixes.append(bytes, 0);
    return fixes;
  }

  // Elevations come from a geoid model the phone may not have, so a track can have none.
  getGeometry(): {
    latLngE7: Int32Array;
    elevationCentimeters: Int32Array|undefined;
    timeSeconds: BigInt64Array;
  } {
    return {
      latLngE7: this.latLngE7.subarray(0, 2 * this.length),
      elevationCentimeters:
          this.lastElevated < 0 ? undefined : this.elevationCentimeters.subarray(0, this.length),
      timeSeconds: this.timeSeconds.subarray(0, this.length),
    };
  }

  // Reads the fixes file that Recording.kt and Recording.swift write, see FIX_BYTES, skipping its
  // first skip fixes. A write cut short by the process dying leaves a partial record, which we
  // drop.
  append(bytes: Uint8Array, skip: number): void {
    const view = new DataView(bytes.buffer);
    const count = Math.floor(bytes.length / FIX_BYTES);
    if (count <= skip) {
      return;
    }

    this.reserve(this.length + count - skip);
    for (let offset = skip * FIX_BYTES; offset + FIX_BYTES <= bytes.length; offset += FIX_BYTES) {
      const elevation = view.getInt32(offset + 8);
      this.push(
          view.getInt32(offset),
          view.getInt32(offset + 4),
          elevation === NO_ELEVATION ? undefined : elevation,
          view.getBigInt64(offset + 12));
    }
  }

  private push(latE7: number, lngE7: number, elevation: number|undefined, time: bigint): void {
    const i = this.length;
    this.latLngE7[2 * i] = latE7;
    this.latLngE7[2 * i + 1] = lngE7;
    this.timeSeconds[i] = time;
    if (i > 0) {
      this.meters +=
          haversineMeters(
              this.latLngE7[2 * i - 2] / 1e7,
              this.latLngE7[2 * i - 1] / 1e7,
              latE7 / 1e7,
              lngE7 / 1e7);
    }

    const elevations = this.elevationCentimeters;
    const before = this.lastElevated;
    if (elevation === undefined) {
      elevations[i] = before < 0 ? 0 : elevations[before];
    } else if (before < 0) {
      elevations.fill(elevation, 0, i + 1);
      this.lastElevated = i;
    } else {
      elevations[i] = elevation;
      const startSeconds = Number(this.timeSeconds[before]);
      const span = Number(time) - startSeconds;
      for (let j = before + 1; j < i; ++j) {
        const fraction = span > 0 ? (Number(this.timeSeconds[j]) - startSeconds) / span : 0;
        elevations[j] =
            Math.round(elevations[before] + (elevation - elevations[before]) * fraction);
      }
      this.lastElevated = i;
    }
    this.length += 1;
  }

  private reserve(capacity: number): void {
    if (capacity <= this.timeSeconds.length) {
      return;
    }

    const grown = Math.max(capacity, 2 * this.timeSeconds.length, FIRST_CAPACITY);
    const latLngE7 = new Int32Array(2 * grown);
    latLngE7.set(this.latLngE7.subarray(0, 2 * this.length));
    this.latLngE7 = latLngE7;
    const elevationCentimeters = new Int32Array(grown);
    elevationCentimeters.set(this.elevationCentimeters.subarray(0, this.length));
    this.elevationCentimeters = elevationCentimeters;
    const timeSeconds = new BigInt64Array(grown);
    timeSeconds.set(this.timeSeconds.subarray(0, this.length));
    this.timeSeconds = timeSeconds;
  }
}

function decodeTrack(track: TrackMessage): Track {
  return {...track, fixes: TrackFixes.decode(track.fixes)};
}

function decodeBase64(base64: string): Uint8Array {
  return Uint8Array.from(atob(base64), c => c.charCodeAt(0));
}

function getTrackName(startedMillis: number): string {
  const started = new Date(startedMillis).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
  return `Track ${started}`;
}
