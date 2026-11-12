import { LatLngZoom } from 'js/map/common/types';

import { isInApp } from './host/app_host';

// The apps open on the bare root, which goes back to the collection and camera they last showed,
// or shows the camera until a fix comes in. Only the apps save these, so the website never finds
// one.
const CAMERA_KEY = 'last_camera';
const COLLECTION_KEY = 'last_collection';

// Read once, or else every save would hand the map a new camera on the next render
let loaded = false;
let last: LatLngZoom|undefined;

/** Returns where the map was when the page last closed. */
export function getLastCamera(): LatLngZoom|undefined {
  if (!loaded && typeof localStorage !== 'undefined') {
    const saved = localStorage.getItem(CAMERA_KEY);
    last = saved ? JSON.parse(saved) as LatLngZoom : undefined;
    loaded = true;
  }
  return last;
}

export function saveLastCamera(camera: LatLngZoom): void {
  if (!isInApp()) {
    return;
  }
  localStorage.setItem(CAMERA_KEY, JSON.stringify(camera));
}

export function saveLastCollection(id: string|undefined): void {
  if (!isInApp()) {
    return;
  } else if (id === undefined) {
    localStorage.removeItem(COLLECTION_KEY);
  } else {
    localStorage.setItem(COLLECTION_KEY, id);
  }
}

/** Rewrites the bare root to the last open collection, before anything routes on the URL. */
export function restoreLastCollection(): void {
  const id = localStorage.getItem(COLLECTION_KEY);
  if (!id || window.location.pathname !== '/' || window.location.search) {
    return;
  }

  const url = new URL(`/collection/${id}`, window.location.href);
  const camera = getLastCamera();
  if (camera) {
    // The collection would otherwise open on its bound.
    setCameraParams(url, camera);
  }
  window.history.replaceState(null, '', url);
}

/** Writes the camera into the query that overview_element reads it back from. */
export function setCameraParams(url: URL, camera: LatLngZoom): void {
  url.searchParams.set('lat', camera.lat.toFixed(7));
  url.searchParams.set('lng', camera.lng.toFixed(7));
  url.searchParams.set('zoom', camera.zoom.toFixed(3));
}
