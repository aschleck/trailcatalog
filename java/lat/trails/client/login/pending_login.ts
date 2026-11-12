import { checkState } from 'external/dev_april_corgi+/js/common/asserts';

import { GetCurrentUserResponse } from 'trails_lat/proto/data_pb';

/**
 * Tracks the open provider login, and the last one we gave up on, by a key the transport picks. A
 * login we gave up on can still finish, and that sign in goes to onLateLogin.
 */
export class PendingLogin<K> {

  private open: {
    key: K;
    resolve: (response: PromiseLike<GetCurrentUserResponse>) => void;
  }|undefined;
  private abandoned: K|undefined;

  constructor(private readonly onLateLogin: (response: Promise<GetCurrentUserResponse>) => void) {
    this.open = undefined;
    this.abandoned = undefined;
  }

  /** Opens a login, which settles with whoever is signed in once it finishes or we give up. */
  begin(key: K): Promise<GetCurrentUserResponse> {
    checkState(!this.open, 'A login is already open');
    this.abandoned = undefined;
    return new Promise(resolve => {
      this.open = {key, resolve};
    });
  }

  getOpenKey(): K|undefined {
    return this.open?.key;
  }

  /** Returns the open login's key, or else the key of the login we last gave up on. */
  getKey(): K|undefined {
    return this.open?.key ?? this.abandoned;
  }

  /** Settles the open login with response, keeping its key in case it finishes later. */
  abandon(response: Promise<GetCurrentUserResponse>): void {
    const open = this.open;
    if (!open) {
      return;
    }
    this.open = undefined;
    this.abandoned = open.key;
    open.resolve(response);
  }

  /** Settles the open login with response, or else hands it to onLateLogin. */
  signedIn(response: Promise<GetCurrentUserResponse>): void {
    const open = this.open;
    this.open = undefined;
    this.abandoned = undefined;
    if (open) {
      open.resolve(response);
    } else {
      this.onLateLogin(response);
    }
  }
}
