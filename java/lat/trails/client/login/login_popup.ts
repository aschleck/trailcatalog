import { checkExists } from 'external/dev_april_corgi+/js/common/asserts';
import { Disposable } from 'external/dev_april_corgi+/js/common/disposable';
import { Future } from 'external/dev_april_corgi+/js/common/futures';
import { Timer } from 'external/dev_april_corgi+/js/common/timer';

import { GetCurrentUserResponse, GetCurrentUserResponseSchema } from 'trails_lat/proto/data_pb';

import { invalidateCurrentUser, requestData } from '../data/data';
import { readThrough } from '../data/offline_db';
import { PendingLogin } from './pending_login';
import { ProviderName } from './providers';

export const LOGIN_CHANNEL = 'login';
export const SIGNED_IN = 'signed-in';
export const ACKNOWLEDGED = 'acknowledged';

/** Runs a provider's login in a popup so the page underneath keeps its state. */
export class LoginPopup extends Disposable {

  private readonly channel: BroadcastChannel;
  private readonly login: PendingLogin<Window>;
  private readonly watcher: Timer;

  constructor(onLateLogin: (response: Promise<GetCurrentUserResponse>) => void) {
    super();
    this.login = new PendingLogin(onLateLogin);

    // The popup's callback page tells us it finished over this channel rather than through
    // window.opener, because OpenStreetMap sends Cross-Origin-Opener-Policy: same-origin and that
    // severs the popup from its opener.
    this.channel = new BroadcastChannel(LOGIN_CHANNEL);
    this.channel.onmessage = e => {
      if (e.data !== SIGNED_IN || this.login.getKey() === undefined) {
        return;
      }

      this.channel.postMessage(ACKNOWLEDGED);
      this.watcher.stop();
      this.login.signedIn(fetchCurrentUser());
    };
    this.registerDisposer(() => {
      this.channel.close();
    });

    // A severed popup reports closed while it is still open, so closed alone doesn't mean they gave
    // up. Coming back to this window does.
    this.watcher = new Timer(250 /* ms */, () => {
      if (!checkExists(this.login.getOpenKey()).closed || !document.hasFocus()) {
        return;
      }

      this.watcher.stop();
      this.login.abandon(fetchCurrentUser());
    });
    this.registerDisposable(this.watcher);
  }

  // Answers who is signed in once the popup finishes, which is nobody when they gave up. Callers
  // dedupe their own logins so that whatever they do after one runs once.
  open(provider: ProviderName): Promise<GetCurrentUserResponse> {
    const popup = window.open(`/login/${provider}`, 'login', 'height=700,popup,width=500');
    if (!popup) {
      return Promise.reject(new Error('Unable to open the login window'));
    }

    const opened = this.login.begin(popup);
    this.watcher.start();
    return opened;
  }
}

/** Fetches who is signed in, skipping the cached answer from before the login. */
export function fetchCurrentUser(): Promise<GetCurrentUserResponse> {
  invalidateCurrentUser();
  return readCurrentUser(requestData('lat.trails.DataService/GetCurrentUser', {}));
}

/**
 * Resolves with who the server says is signed in, or else, offline, with who it last said was.
 */
export function readCurrentUser(
    fetching: Future<GetCurrentUserResponse>): Promise<GetCurrentUserResponse> {
  return readThrough('self', GetCurrentUserResponseSchema, Promise.resolve(fetching));
}
