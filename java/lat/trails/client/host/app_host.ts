import { APP_BRIDGE } from 'java/lat/trails/wire/wire';

/**
 * What the apps put on window at APP_BRIDGE, shaped like what Android's
 * WebViewCompat.addWebMessageListener puts there, which copies the DOM's method names without
 * being an EventTarget. Its events are plain objects. Keep in sync with ios/PageBridge.swift.
 */
export interface Bridge {
  // Fetches of https://<host>/<path> go to <proxyPrefix><host>/<path> instead, for an app that
  // makes them itself. Only iOS sets it, see js/map/common/fetch_proxy.ts.
  proxyPrefix?: string;
  postMessage(message: string): void;
  addEventListener(type: 'message', listener: (e: {data: string}) => void): void;
  removeEventListener(type: 'message', listener: (e: {data: string}) => void): void;
}

/** Returns undefined when the page is not in one of the apps. */
export function getBridge(): Bridge|undefined {
  if (typeof window === 'undefined') {
    return undefined;
  }
  return (window as unknown as Record<string, Bridge|undefined>)[APP_BRIDGE];
}

export function isInApp(): boolean {
  return getBridge() !== undefined;
}

/**
 * Calls onMessage with each message whose type starts with `${feature}.` until the returned
 * function is called.
 */
export function listenToBridge<M extends {type: string}>(
    bridge: Bridge, feature: string, onMessage: (message: M) => void): () => void {
  const prefix = `${feature}.`;
  const listener = (e: {data: string}) => {
    const message = JSON.parse(e.data) as M;
    if (message.type.startsWith(prefix)) {
      onMessage(message);
    }
  };
  bridge.addEventListener('message', listener);
  return () => {
    bridge.removeEventListener('message', listener);
  };
}

export function postToBridge(
    bridge: Bridge, message: {type: string; [key: string]: unknown}): void {
  bridge.postMessage(JSON.stringify(message));
}
