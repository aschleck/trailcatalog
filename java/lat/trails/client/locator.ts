import { checkExhaustive } from 'external/dev_april_corgi+/js/common/asserts';
import { Disposable } from 'external/dev_april_corgi+/js/common/disposable';
import {
  LOCATION_DENIED,
  LOCATION_HEADING,
  LOCATION_POSITION,
  LOCATION_WATCH,
} from 'java/lat/trails/wire/wire';

import { readPreferences, updatePreferences } from 'js/cookies/cookies';

import { Bridge, getBridge, listenToBridge, postToBridge } from './host/app_host';

export interface Position {
  latDegrees: number;
  lngDegrees: number;
  // The radius we're probably within
  accuracyMeters: number;
}

export interface LocatorListener {
  // Undefined when we stop watching, because the last fix goes stale
  positionChanged(position: Position|undefined): void;
  // Clockwise from north in radians, or undefined when the device can't tell
  headingChanged(heading: number|undefined): void;
  locationDenied(): void;
}

// iOS only, where DeviceOrientationEvent also needs permission
interface IosOrientationEvent extends DeviceOrientationEvent {
  webkitCompassHeading?: number;
}

interface IosDeviceOrientationEvent {
  requestPermission?: () => Promise<'granted'|'denied'>;
}

type AppMessage = {
  type: typeof LOCATION_POSITION;
  latDegrees: number;
  lngDegrees: number;
  accuracyMeters: number;
}|{
  type: typeof LOCATION_HEADING;
  // Clockwise from true north, or from magnetic north before the app knows where it is
  degrees: number;
}|{
  type: typeof LOCATION_DENIED;
};

/**
 * Watches where the device is and which way it's pointing, while we follow it or show it and the
 * page is showing.
 */
export class Locator extends Disposable {

  private following: boolean;
  // Whether the View menu shows where we are while we aren't following it
  private showLocation: boolean;
  // Whether we may watch the position without a click. A desktop page waits for one, or else every
  // visitor would get a permission prompt, while phones expect to be asked. A refusal takes it
  // away until the next click.
  private allowed: boolean;
  private position: Position|undefined;
  // Each set while its watch runs, and disposed to stop it
  private positionWatch: Disposable|undefined;
  private headingWatch: Disposable|undefined;
  // Undefined until iOS answers, and true wherever nothing asks
  private headingAllowed: boolean|undefined;
  private readonly source: AppLocation|BrowserLocation;

  constructor(private readonly listener: LocatorListener, allowedWithoutClick: boolean) {
    super();
    this.following = false;
    this.showLocation = readPreferences().showLocation !== false;
    this.allowed = allowedWithoutClick;
    this.position = undefined;
    this.positionWatch = undefined;
    this.headingWatch = undefined;
    const bridge = getBridge();
    if (bridge) {
      this.source = new AppLocation(bridge);
      this.headingAllowed = true;
    } else {
      this.source = new BrowserLocation();
      this.headingAllowed = getIosOrientation().requestPermission ? undefined : true;
      navigator.permissions?.query({name: 'geolocation'}).then(status => {
        if (status.state === 'granted') {
          this.allowed = true;
          this.applyWatches();
        }
      });
    }
    this.registerDisposable(this.source);
    this.registerListener(document, 'visibilitychange', () => {
      this.applyWatches();
    });
    this.registerDisposer(() => {
      this.positionWatch?.dispose();
      this.headingWatch?.dispose();
    });
    this.startOrStop();
  }

  getPosition(): Position|undefined {
    return this.position;
  }

  isShowingLocation(): boolean {
    return this.showLocation;
  }

  /**
   * Starts or stops following. Starting has to come from a click, because iOS only asks for the
   * compass from one.
   */
  setFollowing(following: boolean): void {
    this.following = following;
    if (following) {
      this.allowed = true;
    }
    this.startOrStop();
  }

  // Turning it on is a click, so it may ask for permission.
  setShowLocation(show: boolean): void {
    this.showLocation = show;
    updatePreferences({showLocation: show});
    if (show) {
      this.allowed = true;
    }
    this.startOrStop();
  }

  private isWanted(): boolean {
    return this.following || (this.showLocation && this.allowed);
  }

  private startOrStop(): void {
    if (this.isWanted() && this.headingAllowed === undefined) {
      // Held false while iOS asks, so that another call doesn't ask again
      this.headingAllowed = false;
      getIosOrientation().requestPermission?.().then(answer => {
        this.headingAllowed = answer === 'granted';
        this.applyWatches();
      }, () => {
        // Safari refuses to ask outside of a click, so the next call from one asks again.
        this.headingAllowed = undefined;
      });
    }
    this.applyWatches();
  }

  private applyWatches(): void {
    const visible = document.visibilityState === 'visible';

    const position = visible && this.isWanted();
    if (position && !this.positionWatch) {
      this.positionWatch = this.watchPosition();
    } else if (!position && this.positionWatch) {
      this.positionWatch.dispose();
      this.positionWatch = undefined;
      this.position = undefined;
      this.listener.positionChanged(undefined);
    }

    const heading = position && this.headingAllowed === true;
    if (heading && !this.headingWatch) {
      this.headingWatch = this.watchHeading();
    } else if (!heading && this.headingWatch) {
      this.headingWatch.dispose();
      this.headingWatch = undefined;
      this.listener.headingChanged(undefined);
    }
  }

  private watchPosition(): Disposable {
    return this.source.watchPosition(position => {
      this.position = position;
      this.listener.positionChanged(position);
    }, () => {
      this.following = false;
      this.allowed = false;
      this.applyWatches();
      this.listener.locationDenied();
    });
  }

  private watchHeading(): Disposable {
    return this.source.watchHeading(heading => {
      this.listener.headingChanged(heading);
    });
  }
}

/** Watches through the browser's geolocation and orientation events. */
class BrowserLocation extends Disposable {

  watchPosition(onPosition: (position: Position) => void, onDenied: () => void): Disposable {
    const watch = new Disposable();
    const id = navigator.geolocation.watchPosition(
        position => {
          onPosition({
            latDegrees: position.coords.latitude,
            lngDegrees: position.coords.longitude,
            accuracyMeters: position.coords.accuracy,
          });
        },
        error => {
          if (error.code === error.PERMISSION_DENIED) {
            onDenied();
          }
        },
        {enableHighAccuracy: true});
    watch.registerDisposer(() => {
      navigator.geolocation.clearWatch(id);
    });
    return watch;
  }

  // Chrome reports the absolute heading in its own event and Safari in the usual one.
  watchHeading(onHeading: (heading: number|undefined) => void): Disposable {
    const watch = new Disposable();
    const changed = (e: IosOrientationEvent) => {
      onHeading(getHeading(e));
    };
    if ('ondeviceorientationabsolute' in window) {
      watch.registerListener(window, 'deviceorientationabsolute', changed);
    } else {
      watch.registerListener(window, 'deviceorientation', changed);
    }
    return watch;
  }
}

function getHeading(e: IosOrientationEvent): number|undefined {
  if (e.webkitCompassHeading !== undefined) {
    return e.webkitCompassHeading * Math.PI / 180;
  }
  if (!e.absolute || e.alpha === null) {
    return undefined;
  }
  // alpha turns counterclockwise and is relative to the device's natural orientation, so a
  // screen rotated clockwise by angle points angle further around.
  const degrees = 360 - e.alpha + (screen.orientation?.angle ?? 0);
  return (degrees % 360) * Math.PI / 180;
}

function getIosOrientation(): IosDeviceOrientationEvent {
  return DeviceOrientationEvent as unknown as IosDeviceOrientationEvent;
}

/**
 * Watches through the app, which reads CoreLocation on iOS and LocationManager and the rotation
 * vector sensor on Android. WebKit's geolocation would prompt a second time after the app's own
 * prompt, naming the page's origin, and the apps filter the heading before it crosses the bridge.
 */
class AppLocation extends Disposable {

  private onPosition: ((position: Position) => void)|undefined;
  private onDenied: (() => void)|undefined;
  // Clockwise from north in radians
  private onHeading: ((heading: number) => void)|undefined;

  constructor(private readonly bridge: Bridge) {
    super();
    this.onPosition = undefined;
    this.onDenied = undefined;
    this.onHeading = undefined;
    this.registerDisposer(listenToBridge<AppMessage>(bridge, 'location', message => {
      if (message.type === LOCATION_POSITION) {
        this.onPosition?.({
          latDegrees: message.latDegrees,
          lngDegrees: message.lngDegrees,
          accuracyMeters: message.accuracyMeters,
        });
      } else if (message.type === LOCATION_HEADING) {
        this.onHeading?.(message.degrees * Math.PI / 180);
      } else if (message.type === LOCATION_DENIED) {
        this.onDenied?.();
      } else {
        checkExhaustive(message);
      }
    }));
  }

  watchPosition(onPosition: (position: Position) => void, onDenied: () => void): Disposable {
    this.onPosition = onPosition;
    this.onDenied = onDenied;
    this.post();
    const watch = new Disposable();
    watch.registerDisposer(() => {
      this.onPosition = undefined;
      this.onDenied = undefined;
      this.post();
    });
    return watch;
  }

  watchHeading(onHeading: (heading: number) => void): Disposable {
    this.onHeading = onHeading;
    this.post();
    const watch = new Disposable();
    watch.registerDisposer(() => {
      this.onHeading = undefined;
      this.post();
    });
    return watch;
  }

  private post(): void {
    postToBridge(this.bridge, {
      type: LOCATION_WATCH,
      position: this.onPosition !== undefined,
      heading: this.onHeading !== undefined,
    });
  }
}
