import { checkExhaustive, checkExists } from 'external/dev_april_corgi+/js/common/asserts';
import * as corgi from 'external/dev_april_corgi+/js/corgi';
import { proxyFetches } from 'js/map/common/fetch_proxy';

import { getBridge } from './host/app_host';
import { InviteElement } from './invite_element';
import { restoreLastCollection } from './last_view';
import { detectPlatform, setHydrating } from './layout';
import { NotFoundElement } from './not_found_element';
import { RouteController, State } from './route_controller';
import { OverviewElement } from './overview_element';

import './app.css';

// TODO: assert little endian

export function App(props: {}, state: State|undefined, updateState: (newState: State) => void) {
  if (!state) {
    state = RouteController.getInitialState();
  }

  let route;
  if (!state.active) {
    route = <NotFoundElement />;
  } else if (state.active.kind === 'collection') {
    route = <OverviewElement collection={state.active.id} parameters={state.parameters} />;
  } else if (state.active.kind === 'invite') {
    route = <InviteElement acceptToken={state.parameters['accept']} code={state.active.code} />;
  } else if (state.active.kind === 'overview') {
    route = <OverviewElement collection={undefined} parameters={state.parameters} />;
  } else {
    checkExhaustive(state.active);
  }

  return <>
    <div
        js={corgi.bind({
          controller: RouteController,
          events: {
            render: 'wakeup',
          },
          state: [state, updateState],
        })}
        className="h-full"
    >
      {route}
    </div>
  </>;
}

if (process.env.CORGI_FOR_BROWSER) {
  detectPlatform();
  const proxyPrefix = getBridge()?.proxyPrefix;
  if (proxyPrefix) {
    proxyFetches(proxyPrefix);
  }
  restoreLastCollection();
  const root = checkExists(document.getElementById('root'));
  if (root.hasChildNodes()) {
    setHydrating(true);
    corgi.hydrateElement(root, <App />);
    setHydrating(false);
  } else {
    corgi.appendElement(root, <App />);
  }
}
