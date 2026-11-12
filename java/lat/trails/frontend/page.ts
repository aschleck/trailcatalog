export interface WebPageOptions {
  app: false;
  canonicalUrl: string|undefined;
  content: string;
  debug: boolean;
  description: string;
  // Escaped for a <script> rather than for HTML
  escapedData: string;
  indexable: boolean;
  staticPrefix: string;
  title: string;
}

// The page the Android and iOS apps bundle beside the flat contents of /static
interface AppPageOptions {
  app: true;
}

/** Renders the page the server sends for every route, or the one the apps bundle. */
export function renderPage(options: WebPageOptions|AppPageOptions): string {
  const web = options.app ? undefined : options;
  const staticPrefix = web?.staticPrefix ?? '/static';
  // viewport-fit=cover is for iOS. Android's WebView reports no safe area because MainActivity
  // consumes the insets, and PageStyle sets --inset-* instead.
  const viewportFit = web ? '' : ', viewport-fit=cover';
  const head = web ? `
    <meta name="description" content="${web.description}">
    ${web.canonicalUrl === undefined ? '' : `<link rel="canonical" href="${web.canonicalUrl}">`}
    ${web.indexable ? '' : '<meta name="robots" content="noindex">'}
    <link rel="icon" href="/static/favicon.webp" type="image/webp" />` : '';
  const data = web ? `
    <script>
      ${web.debug ? 'window._DEBUG=true;' : ''}
      window.INITIAL_DATA=${web.escapedData};
    </script>` : '';
  const analytics = web ? `
    <script
        async
        data-goatcounter="https://trails-lat.goatcounter.com/count"
        src="//gc.zgo.at/count.js"></script>` : '';
  return `
<!DOCTYPE html>
<html dir="ltr" lang="en" class="h-full" translate="no">
  <head>
    <meta charset="utf-8"/>
    <title>${web?.title ?? 'trails.lat'}</title>${head}
    <meta
        name="viewport"
        content="height=device-height, initial-scale=1, maximum-scale=1, minimum-scale=1${viewportFit}, width=device-width" />
    <link rel="stylesheet" type="text/css" href="${staticPrefix}/client.css" />
  </head>
  <body class="h-full">
    <div id="root" class="h-full">${web?.content ?? ''}</div>${data}
    <script type="module" src="${staticPrefix}/client.js"></script>${analytics}
  </body>
</html>
`;
}
