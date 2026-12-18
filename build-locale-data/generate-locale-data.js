import * as utils from './utils.js';
import { argv, exit, stderr, stdout } from 'node:process';
import cldr from 'cldr';
import config from '../mfv.config.json' with { type: 'json' };
import { supportedLocalesDetails } from '../lib/locale-data/supported.js';

const overridesPath = new URL('./locale-data-overrides', import.meta.url).pathname;

const daysOfWeek = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

// Characters supported by localizeCharacter() in lib/localize.js, and the key used for each one.
// Keep in sync with characterMap in lib/localize.js.
const characterKeys = new Map([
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

const NEW_LOCALE = argv[argv.findIndex(a => a === '--new-locale') + 1 || -1]?.trim();

function merge(obj1, obj2, keepOriginal = false) {
	if (obj2 === undefined || obj2 === null || typeof(obj2) !== 'object') {
		return;
	}
	for (const i in obj2) {
		// eslint-disable-next-line no-prototype-builtins
		if (obj1.hasOwnProperty(i)) {
			if (typeof(obj2[i]) === 'object' && typeof(obj1[i]) === 'object') {
				merge(obj1[i], obj2[i]);
			} else {
				if (keepOriginal) obj1[`_original_${i}`] = obj1[i];
				obj1[i] = obj2[i];
			}
		}
	}
	return obj1;
}

// Loads the first override file found for the given locale names (in priority order)
async function importOverride(dir, localeNames) {
	for (const name of new Set(localeNames)) {
		try {
			return (await import(`${dir}/${name}.js`)).default;
		} catch { /* no override file for this name */ }
	}
}

// CLDR text-to-speech names for the characters in characterKeys. A character with no CLDR
// annotation for the locale (e.g. U+0022, which CLDR does not annotate) is an empty string.
function getCharacterDescriptions(locale) {
	const names = utils.getEmojiNames(locale);
	return Object.fromEntries([...characterKeys].map(([char, key]) => [key, names[char] ?? '']));
}

function getDelimiters(locale) {
	let delimiters;
	const lang = locale.split('-')[0];
	try {
		delimiters = cldr.extractDelimiters(locale);
	} catch {
		delimiters = cldr.extractDelimiters(lang);
	}

	switch (lang) {
		case 'haw':
			delimiters.apostrophe = "'";
			break;
		default:
			delimiters.apostrophe = '’';
			break;
	}

	return delimiters;
}

export async function generateLocaleData() {

	const data = {};
	const weekData = cldr.extractWeekData();
	const locales = NEW_LOCALE ? [] : supportedLocalesDetails.map(l => l.pack || l.code);
	const padMappedLength = Math.max(...Object.values(config.localesMap).map(l => l.length)) + 1;

	if (NEW_LOCALE) {
		const sourceLocale = utils.resolveNewLocale(NEW_LOCALE);
		if (sourceLocale !== NEW_LOCALE) {
			const { pack, code } = supportedLocalesDetails.find(l => l.source === sourceLocale) || {};
			if (pack || code) {
				stdout.write(`Error: Locale "${NEW_LOCALE}" is the likely subtag of "${sourceLocale}" but "${sourceLocale}" is already the source for "${pack || code}".\n\n`);
				exit(1);
			} else {
				stdout.write(`Warning: Locale "${NEW_LOCALE}" is the likely subtag of "${sourceLocale}". Using "${sourceLocale}" instead.\n\n`);
			}
		}
		// Only the new locale is generated so that existing locale data is never touched
		locales.push(sourceLocale);
	}

	const padOriginalLength = Math.max(...locales.map(l => l.length)) + 1;

	await Promise.all(locales.map(async locale => {
		const originalLocale = locale;
		let mappedLocale;
		try {
			mappedLocale = config.localesMap[originalLocale] || originalLocale;
			locale = Intl.getCanonicalLocales([mappedLocale])[0];
		} catch (e) {
			stderr.write(e.message);
			exit(1);
		}

		const [coreLocaleTag, unicodeExtensions] = locale.split('-u-');
		const {
			//ca: calendar,
			//co: collation,
			//hc: hourCycle,
			nu: numberingSystemId,
			sd: subdivision
		} = Object.fromEntries(
			unicodeExtensions?.match(/(?:[a-z]{2}-([a-z0-9]+))/g)
				.map(e => e.split('-')) || []
		);

		let gc, languageTag, territoryTag, scriptTag;
		try {
			({ language: languageTag, region: territoryTag, script: scriptTag } = new Intl.Locale(coreLocaleTag));
		} catch {
			[gc, languageTag, scriptTag, territoryTag] =
				//                    [ language ]    [    script   ]      [territory]
				coreLocaleTag.match(/^([a-z]{2,3})(?:-([A-Z][a-z]{3}))?(?:-([A-Z]{2}))?/);
		}

		stdout.write(`${originalLocale.padEnd(padOriginalLength)}${mappedLocale !== originalLocale ? ` ->  ${mappedLocale.padEnd(padMappedLength)}` : ''}${coreLocaleTag !== mappedLocale ? ` ->  ${coreLocaleTag}` : ''}\n`);

		const languageDisplayName = cldr.extractLanguageDisplayNames(coreLocaleTag)[languageTag];
		const territoryDisplayName = cldr.extractTerritoryDisplayNames(coreLocaleTag)[territoryTag];
		const subdivisionDisplayName = subdivision && cldr.extractSubdivisionDisplayNames(coreLocaleTag)[subdivision];
		const scriptDisplayName = cldr.extractScriptDisplayNames(coreLocaleTag)[scriptTag];

		const localeQualifiers = [territoryDisplayName, subdivisionDisplayName, scriptDisplayName].reduce((acc, q) => {
			return acc
				? (q ? cldr.extractLocaleDisplayPattern(coreLocaleTag).localeSeparator
					.replace('{0}', acc)
					.replace('{1}', q) : acc)
				: q;
		}, '');

		const sourceLocale = utils.getLikelySubtagSource(coreLocaleTag);
		const likelySubtag = utils.getLikelySubtagsMaps().expand(coreLocaleTag);

		const languageNameTransforms = utils.getLanguageNameTransforms(coreLocaleTag);
		const localeDisplayName = localeQualifiers ? cldr.extractLocaleDisplayPattern(coreLocaleTag).localePattern
			.replace('{0}', languageDisplayName)
			.replace('{1}', localeQualifiers)
			: languageDisplayName;

		const firstDay = (() => {
			const { territoryTag } = utils.parseLocaleTag(likelySubtag);
			for (const tag of [territoryTag, '001']) {
				for (const { territories, day } of weekData.firstDay) {
					if (territories.includes(tag)) {
						return daysOfWeek.indexOf(day);
					}
				}
			}
			return 1; // default to Monday
		})();

		const weekendStart = (() => {
			const { territoryTag } = utils.parseLocaleTag(likelySubtag);
			for (const tag of [territoryTag, '001']) {
				for (const { territories, day } of weekData.weekendStart) {
					if (territories.includes(tag)) {
						return daysOfWeek.indexOf(day);
					}
				}
			}
			return 6; // default to Saturday
		})();

		const weekendEnd = (() => {
			const { territoryTag } = utils.parseLocaleTag(likelySubtag);
			for (const tag of [territoryTag, '001']) {
				for (const { territories, day } of weekData.weekendEnd) {
					if (territories.includes(tag)) {
						return daysOfWeek.indexOf(day);
					}
				}
			}
			return 0; // default to Sunday
		})();

		data[mappedLocale] = {
			languageDisplayNames: {
				standAlone: utils.applyNameTransform(languageDisplayName, languageNameTransforms.standAlone, coreLocaleTag),
				uiListOrMenu: utils.applyNameTransform(languageDisplayName, languageNameTransforms.uiListOrMenu, coreLocaleTag)
			},
			territoryDisplayName: territoryDisplayName ?? '',
			scriptDisplayName: scriptDisplayName ?? '',
			localeDisplayName: utils.applyNameTransform(localeDisplayName, languageNameTransforms.uiListOrMenu, coreLocaleTag),
			sourceLocale,
			localeCode: originalLocale,
			likelySubtag,
			layout: cldr.extractLayout(coreLocaleTag),
			pluralClass: {
				cardinal: cldr.extractPluralClasses(coreLocaleTag, 'cardinal'),
				ordinal: cldr.extractPluralClasses(coreLocaleTag, 'ordinal')
			},
			localeDisplayPattern: cldr.extractLocaleDisplayPattern(coreLocaleTag),
			dateFormats: cldr.extractDateFormats(coreLocaleTag, 'gregorian'),
			dateFormatItems: cldr.extractDateFormatItems(coreLocaleTag, 'gregorian'),
			timeFormats: cldr.extractTimeFormats(coreLocaleTag, 'gregorian'),
			dayPeriods: cldr.extractDayPeriods(coreLocaleTag, 'gregorian'),
			dayNames: cldr.extractDayNames(coreLocaleTag, 'gregorian'),
			weekData: {
				firstDay,
				weekendStart,
				weekendEnd
			},
			months: {
				...cldr.extractMonthNames(coreLocaleTag, 'gregorian'),
				transforms: {
					titleCase: await utils.shouldTitleCaseMonths(coreLocaleTag)
				}
			},
			numberingSystemId: numberingSystemId || cldr.extractDefaultNumberSystemId(coreLocaleTag),
			numberingSystem: cldr.extractNumberingSystem(cldr.extractDefaultNumberSystemId(coreLocaleTag)),
			numberSymbols: {
				latn: cldr.extractNumberSymbols(coreLocaleTag, 'latn'),
				default: cldr.extractNumberSymbols(coreLocaleTag, cldr.extractDefaultNumberSystemId(coreLocaleTag))
			},
			percentFormat: {
				latn: cldr.extractNumberFormats(coreLocaleTag, 'latn').percent.default,
				default: cldr.extractNumberFormats(coreLocaleTag, cldr.extractDefaultNumberSystemId(coreLocaleTag)).percent.default
			},
			duration: {
				hms: utils.getDurationUnitPattern(coreLocaleTag)
			},
			delimiters: getDelimiters(coreLocaleTag),
			characterDescriptions: getCharacterDescriptions(coreLocaleTag),
			listPatterns: cldr.extractListPatterns(coreLocaleTag)
		};

		// Temporary overrides. Remove when D2L data is fully in sync with CLDR data
		merge(data[mappedLocale], await importOverride(`${overridesPath}/temp`, [locale, sourceLocale]));
		// Permanent overrives
		merge(data[mappedLocale], await importOverride(overridesPath, [locale, sourceLocale]), true);
	}));

	return data;
}
