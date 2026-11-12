import * as corgi from 'external/dev_april_corgi+/js/corgi';
import { VElementOrPrimitive } from 'external/dev_april_corgi+/js/corgi';
import { ACTION } from 'external/dev_april_corgi+/js/emu/events';

import { DangerButton, SecondaryButton } from 'js/pika/buttons';
import { DIALOG, DialogHeader } from 'js/pika/dialog';

export function ImportFailedDialog({files}: {files: string[]}) {
  return <>
    <Shell title="Import failed">
      <ul className="list-disc list-inside mt-2">
        {files.map(file => <li>{file}</li>)}
      </ul>
      <p className="mt-2">
        Only the following file types are supported: images, GPX, and GeoJSON
      </p>
    </Shell>
  </>;
}

/** Resolves when somebody presses the danger button labeled action. */
export function ConfirmDialog({action, cancel, message, title}: {
  action: string;
  cancel?: string;
  message: string;
  title: string;
}) {
  return <>
    <div className={`${DIALOG} max-w-prose`}>
      <div className="font-bold">{title}</div>
      <p>{message}</p>
      <div className="flex gap-2 justify-end mt-1">
        <SecondaryButton unboundEvents={{corgi: [[ACTION, 'outsideClose']]}}>
          {cancel ?? 'Cancel'}
        </SecondaryButton>
        <DangerButton unboundEvents={{corgi: [[ACTION, 'close']]}}>{action}</DangerButton>
      </div>
    </div>
  </>;
}

export function DeleteAccountFailedDialog({}: {}) {
  return <>
    <Shell title="Deleting your account failed">
      <p>
        Your account was not deleted. Try again, or email april@trails.lat.
      </p>
    </Shell>
  </>;
}

// ACTION reaches DialogController#close because the button is unbound, so the dialog does not need
// a controller of its own to dismiss.
function Shell({children, title}: {
  children?: VElementOrPrimitive|VElementOrPrimitive[];
  title: string;
}) {
  return <>
    <div className={`${DIALOG} max-w-prose`}>
      <DialogHeader title={title} />
      <div>
        {children ?? []}
      </div>
    </div>
  </>;
}
