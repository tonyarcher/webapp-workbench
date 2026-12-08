// C7 smoke: Latin-script language detection by stopwords. Non-Latin script
// bucketing stays as-is; English must win on English text (no false badges).
import { assert } from '../smoke-assert';
import { detectLanguage, LANGUAGE_NAMES } from '../../src/services/discover/language';

assert(
    detectLanguage(
        'El gobierno de España anunció que la economía crecerá este año con el apoyo del banco central y los mercados.',
    ) === 'es',
    'spanish text detects as es',
);
assert(
    detectLanguage(
        'Die Bundesregierung hat angekündigt, dass die Wirtschaft in diesem Jahr mit Unterstützung wachsen wird.',
    ) === 'de',
    'german text detects as de',
);
assert(
    detectLanguage(
        "Le gouvernement français a annoncé que l'économie va croître cette année avec le soutien de la banque centrale.",
    ) === 'fr',
    'french text detects as fr',
);
assert(
    detectLanguage(
        'O governo anunciou que a economia vai crescer este ano com o apoio do banco central e dos mercados.',
    ) === 'pt',
    'portuguese text detects as pt',
);
assert(
    detectLanguage(
        "Il governo ha annunciato che l'economia crescerà quest'anno con il sostegno della banca centrale e dei mercati.",
    ) === 'it',
    'italian text detects as it',
);
assert(
    detectLanguage(
        'De regering heeft aangekondigd dat de economie dit jaar zal groeien met steun van de centrale bank.',
    ) === 'nl',
    'dutch text detects as nl',
);
assert(
    detectLanguage(
        'The government announced that the economy will grow this year with support from the central bank and markets.',
    ) === 'en',
    'english text stays en',
);
assert(
    detectLanguage(
        'Правительство объявило, что экономика будет расти в этом году при поддержке центрального банка.',
    ) === 'ru',
    'cyrillic text still buckets as ru',
);
assert(detectLanguage('El banco') === 'en', 'a short ambiguous sample stays en');
assert(
    detectLanguage('A look at a new API for a camera app on a phone. A demo and a guide.') === 'en',
    'english text with repeated a stays en',
);
assert(
    detectLanguage('I saw a new camera app and I took a photo for a guide to the show.') === 'en',
    'english text with I and a stays en',
);
assert(
    detectLanguage('A economia do país vai crescer com o apoio') === 'pt',
    'a short portuguese headline still detects as pt',
);
assert(
    detectLanguage('I prezzi e le tasse per il mercato sono alti') === 'it',
    'a short italian headline still detects as it',
);
assert(detectLanguage('Grab a coffee and do as you like') === 'en', 'english do/as text stays en');
assert(detectLanguage('I want to do it') === 'en', 'english i/to/do text stays en');
assert(
    detectLanguage(
        '<img src="https://npr.brightspotcdn.com/dims4/default/ea46ea8/2147483647/strip/false/crop/2048x1507+0+0/resize/718x528!/quality/90/?url=https%3A%2F%2Fnpr-production-npr.s3.us-east-1.amazonaws.com%2Fbrightspot%2F4c%2F63%2Fdbb0f4c94e678f6967f87fb6cdc1%2Fimg-24.jpg" alt="">Wave of disenrollment follows new GOP-enacted rules — even as food banks report record demand.',
    ) === 'en',
    'markup and url tokens do not flip english to pt',
);
assert(
    detectLanguage(
        '<img src="https://cdn.example.com/a.jpg" alt="">El gobierno de España anunció que la economía crecerá este año con el apoyo del banco central y los mercados.',
    ) === 'es',
    'spanish visible text after markup still detects as es',
);
assert(detectLanguage('<img src="https://cdn.example.com/a.jpg" alt="">') === 'en', 'image-only html stays en');
assert(detectLanguage('<p> </p>') === 'en', 'whitespace-only html stays en');
assert(detectLanguage('') === 'en', 'empty text stays en');
assert(
    LANGUAGE_NAMES['es'] === 'Spanish' && LANGUAGE_NAMES['de'] === 'German',
    'display names exist for latin languages',
);

console.log('ok: article language detection');
