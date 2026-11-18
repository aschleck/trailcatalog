import { getNameLanguages } from './languages';

test('falls back from a script to its language', () => {
  expect(getNameLanguages('zh-TW')).toEqual(['zh-Hant', 'zh']);
  expect(getNameLanguages('zh-CN')).toEqual(['zh-Hans', 'zh']);
  expect(getNameLanguages('sr-Latn-RS')).toEqual(['sr-Latn', 'sr']);
});

test('falls back from Bokmål and Nynorsk to Norwegian', () => {
  expect(getNameLanguages('nb-NO')).toEqual(['nb-Latn', 'nb', 'no']);
  expect(getNameLanguages('nn')).toEqual(['nn-Latn', 'nn', 'no']);
});

test('ignores the region', () => {
  expect(getNameLanguages('en-US')).toEqual(['en-Latn', 'en']);
});
