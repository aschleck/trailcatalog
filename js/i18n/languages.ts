/**
 * Returns the OSM name:* suffixes to label with for a BCP 47 locale, best first, so that zh-TW
 * reads name:zh-Hant before name:zh.
 */
export function getNameLanguages(locale: string): string[] {
  const {language, script} = new Intl.Locale(locale).maximize();
  return [
    ...(script ? [`${language}-${script}`] : []),
    language,
    // OSM tags Norwegian as no for both Bokmål and Nynorsk.
    ...(language === 'nb' || language === 'nn' ? ['no'] : []),
  ];
}
