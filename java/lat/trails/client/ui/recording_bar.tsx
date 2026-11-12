import { Timer } from 'external/dev_april_corgi+/js/common/timer';
import * as corgi from 'external/dev_april_corgi+/js/corgi';
import { Controller, Response } from 'external/dev_april_corgi+/js/corgi/controller';
import { EmptyDeps } from 'external/dev_april_corgi+/js/corgi/deps';

import { formatDistance } from '../tools/measurements';
import { Icon } from './material_icons';

export function RecordingBar({meters, startedMillis}: {meters: number; startedMillis: number}) {
  return <>
    <div className="
        bg-surface-container-high
        flex
        gap-3
        h-12
        ios:backdrop-blur-xl
        ios:bg-white/85!
        items-center
        max-w-full
        pl-4
        pr-1.5
        rounded-full
        select-none
        shadow-md
        text-on-surface
        text-sm
    ">
      <div className="animate-pulse bg-recording rounded-full shrink-0 size-3" />
      <Elapsed startedMillis={startedMillis} />
      <span className="tabular-nums text-on-surface-variant">
        {formatDistance(meters)}
      </span>
      <BarButton label="Stop" onClick="stopRecordingClicked">
        <Icon className="size-5" name="stop" />
      </BarButton>
    </div>
  </>;
}

// Ticks by itself so that the clock moving doesn't render the rest of the page.
function Elapsed(
    {startedMillis}: {startedMillis: number},
    state: ElapsedState|undefined,
    updateState: (newState: ElapsedState) => void) {
  const now = state?.nowMillis ?? Date.now();
  return <>
    <span
        js={corgi.bind({
          controller: ElapsedController,
          args: {},
          // Controllers start on their first event, and the ticker needs this one to start at all
          events: {render: 'wakeup'},
          state: [state ?? {nowMillis: now}, updateState],
        })}
        className="font-medium tabular-nums"
    >
      {formatElapsed(now - startedMillis)}
    </span>
  </>;
}

interface ElapsedState {
  nowMillis: number;
}

class ElapsedController extends Controller<{}, EmptyDeps, HTMLElement, ElapsedState> {

  constructor(response: Response<ElapsedController>) {
    super(response);
    const ticker = new Timer(1000, () => {
      this.updateState({nowMillis: Date.now()});
    });
    this.registerDisposable(ticker);
    ticker.start();
  }
}

function BarButton({children, label, onClick}: {
  children?: corgi.VElementOrPrimitive;
  label: string;
  onClick: string;
}) {
  return <>
    <button
        className="
            bg-secondary-container
            flex
            font-medium
            gap-1
            h-9
            items-center
            px-4
            rounded-full
            shrink-0
            text-on-secondary-container
            whitespace-nowrap
        "
        unboundEvents={{click: onClick}}
    >
      {children ?? ''}
      {label}
    </button>
  </>;
}

function formatElapsed(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(seconds / 3600);
  const m = Math.floor(seconds / 60) % 60;
  const s = seconds % 60;
  const mm = String(m).padStart(2, '0');
  const ss = String(s).padStart(2, '0');
  return h > 0 ? `${h}:${mm}:${ss}` : `${m}:${ss}`;
}
