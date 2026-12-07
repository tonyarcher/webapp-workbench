// Web Push helpers (F3): VAPID key decoding and unsupported-environment guards.
import { hasWebPushSubscription, urlBase64ToUint8Array } from '../../src/services/alerts/web-push';
import { assert } from '../smoke-assert';

assert(urlBase64ToUint8Array('').length === 0, 'empty VAPID key decodes empty');
assert(Array.from(urlBase64ToUint8Array('QQ')).join(',') === '65', 'unpadded base64url decodes');
assert(Array.from(urlBase64ToUint8Array('-_8')).join(',') === '251,255', 'url-safe alphabet decodes');
assert((await hasWebPushSubscription()) === false, 'no PushManager means not subscribed');
