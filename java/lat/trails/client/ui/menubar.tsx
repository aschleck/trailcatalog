import * as corgi from 'external/dev_april_corgi+/js/corgi';
import { VElementOrPrimitive } from 'external/dev_april_corgi+/js/corgi';
import { MenuClassNames } from 'external/dev_april_corgi+/js/emu/menu/menu_element';

import { User } from 'trails_lat/proto/data_pb';

import { SaveFailure } from '../model/outbox';

// MenuElement ships unstyled, so every menu the bar opens has to bring the bar's own colors.
export const MENU_CLASSES: MenuClassNames = {
  popup: 'bg-gray-900 p-1 rounded shadow-lg text-white',
  item: `
      cursor-pointer
      data-[active]:bg-gray-800
      data-[disabled]:cursor-default
      data-[disabled]:opacity-50
      px-2
      py-1
      rounded
      select-none
  `,
  divider: '-mx-1 my-1 h-px bg-white opacity-25',
};

export function getUnsavedLabel(unsaved: SaveFailure): string {
  return unsaved === 'retrying' ? 'Waiting to save' : 'Not saved';
}

// Menus are opened by whatever controller wraps the bar, because that is what owns the state they
// show. Clicks reach it through unboundEvents, so the bar itself binds no controller.
//
// The sides grow equally from zero so center sits in the middle of the bar, not in the middle of
// whatever the menus leave over.
export function Menubar({center, children, unsaved, user}: {
  center?: VElementOrPrimitive;
  children?: VElementOrPrimitive|VElementOrPrimitive[];
  unsaved: SaveFailure|undefined;
  user: User|undefined;
}) {
  return <>
    <div
        className="bg-gray-900 flex gap-1 items-center px-2 py-1 relative text-white z-20"
    >
      <div className="flex flex-1 gap-1 items-center">
        <a className="hidden no-underline px-2 py-1 shrink-0 sm:block" href="/">
          <img alt="trails.lat" className="h-8" src="/static/cat_moon.webp" />
        </a>
        {children ?? []}
      </div>
      {center
          ? <div className="flex flex-1 justify-center min-w-0 px-1 sm:px-2">{center}</div>
          : ''
      }
      <div className="flex flex-1 gap-1 items-center justify-end">
        {unsaved
            ? <div className="flex gap-1.5 items-center px-2 py-1 shrink-0 text-amber-300">
              <svg
                  className="h-3 stroke-current w-3"
                  fill="none"
                  viewBox="0 0 12 12"
              >
                <circle cx="6" cy="6" r="4.5" strokeWidth="1.5" />
                <path d="M6 3.5 V6.5 M6 8.25 V8.5" strokeWidth="1.5" />
              </svg>
              {getUnsavedLabel(unsaved)}
            </div>
            : ''
        }
        {user
            ? <div
                  className="
                      cursor-pointer
                      hover:bg-gray-800
                      max-w-64
                      px-2
                      py-1
                      rounded
                      select-none
                      shrink-0
                      truncate
                  "
                  data={{menu: 'user'}}
                  unboundEvents={{click: 'menubarMenuClicked', pointerenter: 'menubarMenuEntered'}}
              >
                {user.pictureUrl
                    ? <img
                          alt={user.displayName}
                          className="h-6 rounded-full w-6"
                          src={user.pictureUrl}
                      />
                    : user.displayName
                }
              </div>
            : <MenubarItem label="Log in" onClick="loginClicked" />
        }
      </div>
    </div>
  </>;
}

// Hovering an item with a menu while another menu is open switches to it, so the controller's
// menubarMenuEntered has to know which menu the item opens.
export function MenubarItem({label, menu, onClick}: {
  label: string;
  menu?: string;
  onClick: string;
}) {
  return <>
    <div
        className="cursor-pointer hover:bg-gray-800 px-2 py-1 rounded select-none shrink-0"
        data={menu ? {menu} : {}}
        unboundEvents={
          menu ? {click: onClick, pointerenter: 'menubarMenuEntered'} : {click: onClick}
        }
    >
      {label}
    </div>
  </>;
}
