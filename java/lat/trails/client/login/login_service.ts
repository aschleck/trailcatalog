import { checkExists } from 'external/dev_april_corgi+/js/common/asserts';
import { Future, resolvedFuture } from 'external/dev_april_corgi+/js/common/futures';
import { Service, ServiceResponse } from 'external/dev_april_corgi+/js/corgi/service';
import { DialogService } from 'external/dev_april_corgi+/js/emu/dialog';
import { GetCurrentUserResponse } from 'trails_lat/proto/data_pb';

import { requestData } from '../data/data';
import { forgetReads } from '../data/offline_db';
import { isInApp } from '../host/app_host';
import { AppLogin } from './app_login';
import { LoginDialog, LoginReason } from './login_dialog';
import { LoginPopup } from './login_popup';
import { getConfiguredProviders } from './providers';

type Deps = typeof LoginService.deps;

/** Clears the login cookie and reloads the map. */
export function logOut(): void {
  // The iOS app proxies /logout and follows its redirect itself, so navigating there would show
  // the server's page in place of the bundled one.
  fetch('/logout', {redirect: 'manual'}).then(forgetReads).then(() => {
    window.location.href = '/';
  }, e => {
    console.error(e);
  });
}

type SignedInListener = (response: GetCurrentUserResponse) => void;

/** Thrown when somebody closes the login dialog or the popup without logging in. */
export class LoginDeclinedError extends Error {

  constructor() {
    super('Nobody signed in');
  }
}

/**
 * Signs the user in through a popup, or the app's login browser, and tells listeners whenever
 * somebody signs in.
 */
export class LoginService extends Service<Deps> {

  static deps() {
    return {
      services: {
        dialog: DialogService,
      },
    };
  }

  private readonly dialog: DialogService;
  private readonly listeners: Set<SignedInListener>;
  // Kept here because the request cache holds 10 entries and other reads evict it, which would make
  // every requireLogin wait on the network before showing the dialog.
  private current: Future<GetCurrentUserResponse>|undefined;
  // Settles once the dialog and popup close and the user is fetched, so concurrent callers share it
  private login: Promise<void>|undefined;
  private readonly providerLogin: AppLogin|LoginPopup;

  constructor(response: ServiceResponse<Deps>) {
    super(response);
    this.dialog = response.deps.services.dialog;
    this.listeners = new Set();
    this.current = undefined;
    this.login = undefined;
    const onLateLogin = (response: Promise<GetCurrentUserResponse>) => {
      response.then(r => {
        this.signedIn(r);
      }, e => {
        console.error(e);
      });
    };
    this.providerLogin = AppLogin.connect(onLateLogin) ?? new LoginPopup(onLateLogin);
    this.registerDisposable(this.providerLogin);
  }

  /** Calls listener after every sign in until the returned function is called. */
  listen(listener: SignedInListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  self(): Future<GetCurrentUserResponse> {
    if (!this.current) {
      const fetching: Future<GetCurrentUserResponse> =
          requestData('lat.trails.DataService/GetCurrentUser', {});
      this.current = fetching;
      // A failed fetch is asked again next time, or else every later requireLogin rejects.
      fetching.catch(() => {
        if (this.current === fetching) {
          this.current = undefined;
        }
      });
    }
    return this.current;
  }

  /** Fetches the user again on the next call to self, after the server refused the login cookie. */
  forgetUser(): void {
    this.current = undefined;
  }

  /** Resolves once somebody is signed in, and rejects with LoginDeclinedError if they won't. */
  requireLogin(reason?: LoginReason): Promise<void> {
    // Somebody already signed in whose GetCurrentUser has not landed yet gets the dialog if we go
    // by finished, so wait the fetch out instead.
    return Promise.resolve(this.self()).then(response => {
      if (response.user) {
        return;
      }

      // Callers wait on this, so it has to settle even when the user fetch fails, or else the
      // write queue behind it never runs again.
      this.login ??= this.ask(reason).finally(() => {
        this.login = undefined;
      });
      return this.login;
    });
  }

  /**
   * Resolves once somebody is signed in, like requireLogin, except that the website leaves for the
   * full-page login, which comes back to the path getReturnPath answers. The apps log in over the
   * page instead, because Google refuses to log in inside a WebView.
   */
  requireLoginOrLeave(getReturnPath: () => string): Promise<void> {
    if (isInApp()) {
      return this.requireLogin();
    }

    return Promise.resolve(this.self()).then(response => {
      if (response.user) {
        return;
      }

      // /login is served outside of the client, so this leaves the page and never settles.
      window.location.assign(`/login?return=${encodeURIComponent(getReturnPath())}`);
      return new Promise<void>(() => {});
    });
  }

  private ask(reason: LoginReason|undefined): Promise<void> {
    let opened: Promise<GetCurrentUserResponse>|undefined;
    return getConfiguredProviders()
        .then(providers =>
            this.dialog
                .display(
                    LoginDialog({
                      onLogin: provider => {
                        opened = this.providerLogin.open(provider);
                      },
                      providers,
                      reason,
                    }))
                .then(
                    () => checkExists(opened),
                    () => {
                      throw new LoginDeclinedError();
                    }))
        .then(response => {
          this.signedIn(response);
          if (!response.user) {
            throw new LoginDeclinedError();
          }
        });
  }

  private signedIn(response: GetCurrentUserResponse): void {
    this.current = resolvedFuture(response);
    for (const listener of this.listeners) {
      listener(response);
    }
  }
}
