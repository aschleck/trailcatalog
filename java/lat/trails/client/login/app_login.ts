import { Disposable } from 'external/dev_april_corgi+/js/common/disposable';
import {
  APP_LOGIN_CALLBACK,
  LOGIN_CANCELLED,
  LOGIN_OPEN,
  LOGIN_SIGNED_IN,
} from 'java/lat/trails/wire/wire';
import { calculatePKCECodeChallenge, randomPKCECodeVerifier } from 'openid-client';

import { GetCurrentUserResponse } from 'trails_lat/proto/data_pb';

import { Bridge, getBridge, listenToBridge, postToBridge } from '../host/app_host';
import { fetchCurrentUser } from './login_popup';
import { PendingLogin } from './pending_login';
import { ProviderName } from './providers';

type Message = {
  type: typeof LOGIN_SIGNED_IN;
  // APP_LOGIN_CALLBACK with the server's code
  url: string;
}|{
  type: typeof LOGIN_CANCELLED;
};

/**
 * Runs a provider's login in the app's login browser, an Auth Tab on Android and an
 * ASWebAuthenticationSession on iOS, because Google refuses to log in inside a WebView. See
 * oidc.ts#addAppExchange for the exchange.
 */
export class AppLogin extends Disposable {

  /** Returns undefined when the page is not in the app. */
  static connect(onLateLogin: (response: Promise<GetCurrentUserResponse>) => void):
      AppLogin|undefined {
    const bridge = getBridge();
    return bridge ? new AppLogin(bridge, onLateLogin) : undefined;
  }

  // Keyed by verifier. When Chrome can't show an Auth Tab it falls back to a Custom Tab, which
  // reports cancelled when it closes even if the callback is on its way, so a cancelled login's
  // verifier stays to redeem it.
  private readonly login: PendingLogin<string>;

  private constructor(
      private readonly bridge: Bridge,
      onLateLogin: (response: Promise<GetCurrentUserResponse>) => void,
  ) {
    super();
    this.login = new PendingLogin(onLateLogin);
    this.registerDisposer(listenToBridge<Message>(bridge, 'login', message => {
      this.handleMessage(message);
    }));
  }

  // Answers who is signed in once the login browser closes, which is nobody when they gave up.
  open(provider: ProviderName): Promise<GetCurrentUserResponse> {
    const verifier = randomPKCECodeVerifier();
    const opened = this.login.begin(verifier);
    calculatePKCECodeChallenge(verifier).then(challenge => {
      postToBridge(this.bridge, {type: LOGIN_OPEN, path: `/login/${provider}?app=${challenge}`});
    }, e => {
      console.error(e);
      this.login.abandon(fetchCurrentUser());
    });
    return opened;
  }

  private handleMessage(message: Message): void {
    if (message.type === LOGIN_CANCELLED) {
      this.login.abandon(fetchCurrentUser());
      return;
    }

    const verifier = this.login.getKey();
    if (verifier === undefined) {
      return;
    }
    const code =
        message.url.startsWith(`${APP_LOGIN_CALLBACK}?`)
            ? new URL(message.url).searchParams.get('code')
            : null;
    if (!code) {
      this.login.abandon(fetchCurrentUser());
      return;
    }

    this.login.signedIn(redeemCode(code, verifier).then(fetchCurrentUser));
  }
}

// The exchange sets the login cookie on its response, which puts it in the WebView.
function redeemCode(code: string, verifier: string): Promise<void> {
  return fetch('/login/app', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({code, verifier}),
  }).then(response => {
    if (!response.ok) {
      console.error(`Unable to redeem the login code: ${response.status}`);
    }
  });
}
