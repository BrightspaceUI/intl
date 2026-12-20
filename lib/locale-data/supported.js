export const defaultLocale = 'en';
export const supportedBaseLocales = ['ar', 'ca', 'cy', 'da', 'de', 'en', 'es', 'fil', 'fr', 'ga', 'haw', 'hi', 'ja', 'ko', 'mi', 'nl', 'pl', 'pt', 'ru', 'sv', 'th', 'tr', 'ur', 'vi', 'zh'];
export const supportedLangpacks = ['ar', 'ca', 'cy', 'da', 'de', 'en', 'en-gb', 'es', 'es-es', 'fil', 'fr', 'fr-fr', 'fr-on', 'ga', 'haw', 'hi', 'ja', 'ko', 'mi', 'nl', 'pl', 'pt', 'ru', 'sv', 'th', 'tr', 'ur', 'vi', 'zh-cn', 'zh-tw'];
export const supportedLocalesDetails = [
	{ id: 16, code: 'ar-sa', source: 'ar', pack: 'ar', dir: 'rtl', name: 'العربية' },
	{ id: 38, code: 'ca-es', source: 'ca', pack: 'ca', dir: 'ltr', name: 'Català (Espanya)' },
	{ id: 31, code: 'cy-gb', source: 'cy', pack: 'cy', dir: 'ltr', name: 'Cymraeg (Y Deyrnas Unedig)' },
	{ id: 28, code: 'da-dk', source: 'da', pack: 'da', dir: 'ltr', name: 'Dansk (danmark)' },
	{ id: 26, code: 'de-de', source: 'de', pack: 'de', dir: 'ltr', name: 'Deutsch (Deutschland)' },
	{ id: 13, code: 'en-ca', source: 'en-CA', dir: 'ltr', name: 'English (Canada)' },
	{ id: 11, code: 'en-gb', source: 'en-GB', pack: 'en-gb', dir: 'ltr', name: 'English (United Kingdom)' },
	{ id: 1, code: 'en-us', source: 'en', pack: 'en', dir: 'ltr', name: 'English (United States)' },
	{ id: 30, code: 'es-es', source: 'es', pack: 'es-es', dir: 'ltr', name: 'Español (España)' },
	{ id: 18, code: 'es-mx', source: 'es-419', pack: 'es', overrideCode: 'es-419', dir: 'ltr', name: 'Español (Latinoamérica)' },
	{ id: 2, code: 'fr-ca', source: 'fr-CA', pack: 'fr', dir: 'ltr', name: 'Français (Canada)' },
	{ id: 29, code: 'fr-fr', source: 'fr', pack: 'fr-fr', dir: 'ltr', name: 'Français (France)' },
	{ id: 32, code: 'fr-on', source: 'fr-CA', pack: 'fr-on', overrideCode: 'fr-CA-u-sd-caon', dir: 'ltr', name: 'Français (Ontario)' },
	{ id: 35, code: 'haw-us', source: 'haw', pack: 'haw', dir: 'ltr', name: 'ʻŌlelo Hawaiʻi (ʻAmelika Hui Pū ʻIa)' },
	{ id: 33, code: 'hi-in', source: 'hi', pack: 'hi', dir: 'ltr', name: 'हिंदी (भारत)' },
	{ id: 21, code: 'ja-jp', source: 'ja', pack: 'ja', dir: 'ltr', name: '日本語 (日本)' },
	{ id: 22, code: 'ko-kr', source: 'ko', pack: 'ko', dir: 'ltr', name: '한국어 (대한민국)' },
	{ id: 34, code: 'mi-nz', source: 'mi', pack: 'mi', dir: 'ltr', name: 'Māori (Aotearoa)' },
	{ id: 25, code: 'nl-nl', source: 'nl', pack: 'nl', dir: 'ltr', name: 'Nederlands (Nederland)' },
	{ id: 19, code: 'pt-br', source: 'pt', pack: 'pt', dir: 'ltr', name: 'Português (Brasil)' },
	{ id: 24, code: 'sv-se', source: 'sv', pack: 'sv', dir: 'ltr', name: 'Svenska (Sverige)' },
	{ id: 37, code: 'th-th', source: 'th', pack: 'th', dir: 'ltr', name: 'ไทย (ไทย)' },
	{ id: 23, code: 'tr-tr', source: 'tr', pack: 'tr', dir: 'ltr', name: 'Türkçe (Türkiye)' },
	{ id: 36, code: 'vi-vn', source: 'vi', pack: 'vi', dir: 'ltr', name: 'Tiếng Việt (Việt Nam)' },
	{ id: 17, code: 'zh-cn', source: 'zh', pack: 'zh-cn', overrideCode: 'zh', dir: 'ltr', name: '中文(简体)' },
	{ id: 20, code: 'zh-tw', source: 'zh-Hant', pack: 'zh-tw', overrideCode: 'zh-Hant', dir: 'ltr', name: '中文(繁体)' },
	{ id: 39, code: 'ru', source: 'ru', pack: 'ru', dir: 'ltr', name: 'Русский' },
	{ id: 40, code: 'pl', source: 'pl', pack: 'pl', dir: 'ltr', name: 'polski' },
	{ id: 41, code: 'ur', source: 'ur', pack: 'ur', dir: 'rtl', name: 'اردو' },
	{ id: 42, code: 'ga', source: 'ga', pack: 'ga', dir: 'ltr', name: 'Gaeilge' },
	{ id: 43, code: 'fil', source: 'fil', pack: 'fil', dir: 'ltr', name: 'Tagalog' },
];
// end generated locale data

export const supportedLocales = supportedLocalesDetails.map(l => l.code);

export function resolveSupportedLocale(localeTags) {
	localeTags = [].concat(localeTags);

	if (localeTags.length) {
		for (const localeTag of localeTags) {
			const localeTagLower = localeTag.toLowerCase();
			const locale = supportedLocalesDetails.find(l => [l.overrideCode, l.code].includes(localeTagLower));
			if (locale) {
				return locale.overrideCode || locale.source;
			}
		}

		for (const localeTag of localeTags) {
			const lang = localeTag.split('-')[0];
			const locale = supportedLocalesDetails.find(l => l.source === lang);
			if (locale) {
				return locale.overrideCode || locale.source;
			}
		}
	}
	return defaultLocale;
}

// Characters supported by localizeCharacter() in lib/localize.js, and the key used for each one.
export const supportedCharactersMap = new Map([
	['\'', 'apostrophe'],
	['&', 'ampersand'],
	['*', 'asterisk'],
	['\\', 'backslash'],
	[':', 'colon'],
	[',', 'comma'],
	['>', 'greaterThan'],
	['<', 'lessThan'],
	['#', 'numberSign'],
	['%', 'percentSign'],
	['|', 'pipe'],
	['?', 'questionMark'],
	['"', 'quotationMark']
]);
