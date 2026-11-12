import { Message } from '@bufbuild/protobuf';

import { Future, resolvedFuture } from 'external/dev_april_corgi+/js/common/futures';
import { invalidateCache } from 'external/dev_april_corgi+/js/data/caching';
import {
  CachingMiddleware,
  Middleware,
  Response,
} from 'external/dev_april_corgi+/js/data/middleware';
import {
  DataRequestError,
  DataRequestor,
  FqMethods,
} from 'external/dev_april_corgi+/js/data/requestor';

import { WRITE_METHODS } from 'java/lat/trails/wire/wire';

import { BACKENDS } from './backends';

const WRITES: readonly string[] =
    WRITE_METHODS satisfies ReadonlyArray<keyof FqMethods<typeof BACKENDS>>;

// Read RPCs that are invalidated when a write comes through or somebody signs in
const USER_DEPENDENT_READS: string[] = [
  'lat.trails.DataService/GetAccount',
  'lat.trails.DataService/GetCollection',
  'lat.trails.DataService/GetInvite',
  'lat.trails.DataService/GetSharing',
  'lat.trails.DataService/ListCollections',
] satisfies Array<keyof FqMethods<typeof BACKENDS>>;

class Invalidator implements Middleware {
  onResponse(method: string, request: Message, response: Response<Message>):
      Future<Response<Message>> {
    if (WRITES.indexOf(method) < 0) {
      return resolvedFuture(response);
    }

    // The write drops its own entries too, or else CachingMiddleware, which runs first and caches
    // whatever it sees, answers an identical retry without the server ever hearing about it.
    invalidateCache(m => m === method || USER_DEPENDENT_READS.indexOf(m) >= 0);
    return resolvedFuture(response);
  }
}

const requestor = new DataRequestor(BACKENDS);
requestor.addMiddleware(new CachingMiddleware());
requestor.addMiddleware(new Invalidator());

/** Thrown when the device is offline, or something between it and the server failed. */
export class UnansweredError extends Error {
  constructor(cause: unknown) {
    super(`The server did not answer: ${cause}`);
  }
}

/** Returns whether the server never answered or failed on its end, so asking again may work. */
export function isUnanswered(error: unknown): boolean {
  return error instanceof UnansweredError || (error instanceof DataRequestError && error.code >= 500);
}

// A rejection other than DataRequestError means fetch failed or the response wasn't the server's,
// such as a proxy's error page.
//
// The cast is because TypeScript can't tie the inner call's response type to the caller's.
export const requestData: typeof requestor.requestData = (method, request) =>
    requestor.requestData(method, request).catch(e => {
      throw e instanceof DataRequestError ? e : new UnansweredError(e);
    }) as Future<never>;

/** Drops everything cached for the previous user so the next reads ask the server again. */
export function invalidateCurrentUser(): void {
  invalidateCache(
      method =>
          method === 'lat.trails.DataService/GetCurrentUser'
              || USER_DEPENDENT_READS.indexOf(method) >= 0);
}
