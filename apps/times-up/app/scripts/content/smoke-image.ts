// Image helper smoke: fallback detection for card covers.
import { isFallbackImageUrl } from '../../src/services/content/image';
import { assert } from '../smoke-assert';

assert(isFallbackImageUrl(undefined) === true, 'missing image is a fallback');
assert(isFallbackImageUrl('https://example.com/favicon.ico') === true, 'favicon.ico is a fallback');
assert(
    isFallbackImageUrl(
        'https://i0.wp.com/cordcuttersnews.com/wp-content/uploads/2020/06/favicon.png?fit=32%2C32&quality=80&ssl=1',
    ) === true,
    'cordcuttersnews favicon.png?fit=32,32 is a fallback',
);
assert(isFallbackImageUrl('https://example.com/site-icon-32x32.png') === true, 'site icon is a fallback');
assert(isFallbackImageUrl('https://example.com/hero.jpg') === false, 'a real image is not a fallback');
assert(isFallbackImageUrl('https://example.com/hero.jpg?q=32') === false, 'JPEG quality is not an image size');

console.log('ok: image fallback detection');
