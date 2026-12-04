import { argv, exit, stderr, stdout } from 'node:process';
import { dirname, posix } from 'node:path';
import {
	supportedBaseLocales as existingBaseLocales,
	supportedLangpacks as existingLangpacks,
	supportedLocalesDetails as existingLocalesDetails
} from '../lib/locale-data/supported.js';
import { getEmojiAnnotations, getEmojiGroups, resolveNewLocale } from './utils.js';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import config from '../mfv.config.json' with { type: 'json' };

const NEW_LOCALE = argv[argv.findIndex(a => a === '--new-locale') + 1 || -1]?.trim();
const PATH_LOCALE_DATA = posix.join(dirname(import.meta.url), '../lib/locale-data/locales/{locale}.js').replace(/file:(\/c:)?/i, '');
const PATH_SUPPORTED = posix.join(dirname(import.meta.url), '../lib/locale-data/supported.js').replace(/file:(\/c:)?/i, '');
const PATH_EMOJI_DATA = posix.join(dirname(import.meta.url), '../lib/emoji-data/locales/{locale}.js').replace(/file:(\/c:)?/i, '');
const COMMENT_DELIMITER = '// end generated locale data';

const originalLocales = Object.fromEntries(Object.entries(config.localesMap).map(([original, mapped]) => [mapped, original]));

// One emoji per line (rather than JSON.stringify's one keyword per line) to keep these large files compact
function stringifyEmojiData(groups) {
	if (!groups.length) return '[]';

	const lines = ['['];
	groups.forEach((group, g) => {
		lines.push('\t{', `\t\tid: '${group.id}',`, '\t\tsubgroups: [');
		group.subgroups.forEach((subgroup, s) => {
			lines.push('\t\t\t{', `\t\t\t\tid: '${subgroup.id}',`, '\t\t\t\titems: [');
			subgroup.items.forEach(({ emoji, name, keywords }, i) => {
				const item = `{ emoji: ${JSON.stringify(emoji)}, name: ${JSON.stringify(name)}, keywords: [${keywords.map(k => JSON.stringify(k)).join(', ')}] }`;
				lines.push(`\t\t\t\t\t${item}${i < subgroup.items.length - 1 ? ',' : ''}`);
			});
			lines.push('\t\t\t\t]', `\t\t\t}${s < group.subgroups.length - 1 ? ',' : ''}`);
		});
		lines.push('\t\t]', `\t}${g < groups.length - 1 ? ',' : ''}`);
	});
	lines.push(']');
	return lines.join('\n');
}

/**
 * Arranges a locale's CLDR emoji annotations by Unicode group and subgroup, in CLDR order.
 * Emoji that aren't RGI emoji in emoji-test.txt (e.g. punctuation and currency symbols, which
 * CLDR also annotates) are left out, as are emoji with no name in this locale. Empty subgroups and
 * groups are dropped.
 */
function buildEmojiData(locale, emojiGroups) {
	const annotations = getEmojiAnnotations(locale);

	return emojiGroups
		.map(({ id, subgroups }) => ({
			id,
			subgroups: subgroups
				.map(subgroup => ({
					id: subgroup.id,
					items: subgroup.emoji
						// CLDR annotation keys have U+FE0F removed
						.map(emoji => ({ emoji, ...annotations[emoji.replaceAll('\uFE0F', '')] }))
						.filter(item => item.name)
				}))
				.filter(subgroup => subgroup.items.length)
		}))
		.filter(group => group.subgroups.length);
}

/**
 * Writes `lib/emoji-data/locales/{locale}.js` for each locale in `data`. Files are named by the
 * canonical locale tag (e.g. 'en-CA', 'es-419', 'fr-CA-u-sd-caon'), which is what
 * `overrideCode || source` resolves to for each supported locale.
 *
 * Each file exports the emoji arranged by group and subgroup, in CLDR order:
 * `[{ id, subgroups: [{ id, items: [{ emoji, name, keywords }] }] }]`
 * Group and subgroup ids are the same in every locale.
 */
export async function buildEmojiFiles(data) {
	const { version, groups } = await getEmojiGroups();
	stdout.write(`\nEmoji groups: Unicode emoji-test.txt ${version}\n`);

	await mkdir(dirname(PATH_EMOJI_DATA), { recursive: true });

	const fileLocales = Object.keys(data).map(locale => Intl.getCanonicalLocales([locale])[0]);

	await Promise.all(fileLocales.map(async locale => {
		// e.g. 'fr-CA-u-sd-caon' has the same emoji as 'fr-CA', so re-export instead of duplicating
		const coreLocale = locale.split('-u-')[0];
		const contents = coreLocale !== locale && fileLocales.includes(coreLocale)
			? `export { default } from './${coreLocale}.js';\n`
			: `export default ${stringifyEmojiData(buildEmojiData(coreLocale, groups))};\n`;

		await writeFile(PATH_EMOJI_DATA.replace('{locale}', locale), contents);
	}));
}

export async function buildIntlFiles(data) {
	let supportedContents = await readFile(PATH_SUPPORTED, 'utf-8');
	const supportedBaseLocales = new Set(existingBaseLocales);
	const supportedLangpacks = new Set(existingLangpacks);
	const supportedLocaleDetails = [];

	if (NEW_LOCALE) {
		// The data is generated for the resolved locale (e.g. 'tl' -> 'fil'), see generate-locale-data.js
		const resolvedLocale = resolveNewLocale(NEW_LOCALE);
		const isNewLocale = value => [NEW_LOCALE, resolvedLocale].some(n => n.toLowerCase() === value?.toLowerCase());
		const existingLocale = existingLocalesDetails.find(l =>
			isNewLocale(l.code)
			|| isNewLocale(l.source)
			&& l.overrideCode !== NEW_LOCALE);
		if (existingLocale) {
			stderr.write(`\nError: Locale "${NEW_LOCALE}" already exists${existingLocale.pack && existingLocale.pack !== NEW_LOCALE ? ` as "${existingLocale.pack}"` : ''}. Choose a different locale code.`);
			exit(1);
		}

		if (!data[resolvedLocale]) {
			stderr.write(`\nError: Locale data for "${NEW_LOCALE}" not found. Choose a different locale code.`);
			exit(1);
		}
	}

	const newId = existingLocalesDetails.reduce((max, l) => Math.max(max, l.id), 0) + 1;

	Object.keys(data).forEach(async locale => {
		// `locale` is the (possibly mapped) data key, used for the locale file name.
		// `localeCode` is the original pack/code from supported.js
		const localeCode = originalLocales[locale] ?? locale;
		const {
			id = newId,
			code = locale,
			overrideCode,
			name,
			pack
		} = existingLocalesDetails.find(l => (l.pack || l.code) === localeCode) || {};
		const dir = data[locale]?.layout.orientation.characterOrder === 'right-to-left' ? 'rtl' : 'ltr';
		const packStr = (name && pack) || (code === data[locale]?.sourceLocale) ? `pack: '${localeCode}', ` : '';
		const overrideCodeStr = overrideCode ? `overrideCode: '${overrideCode}', ` : '';
		const localeDisplayName = NEW_LOCALE ? name || data[locale]?.localeDisplayName : data[locale]?.localeDisplayName;
		supportedLocaleDetails.push(`\n\t{ id: ${id}, code: '${code}', source: '${data[locale].sourceLocale}', ${packStr}${overrideCodeStr}dir: '${dir}', name: '${localeDisplayName}' },`);
		if (!localeCode.includes('-')) {
			supportedBaseLocales.add(localeCode);
		}
		if (packStr) supportedLangpacks.add(localeCode);

		const contents = `export default ${JSON.stringify(data[locale], null, '\t')};\n`;

		await writeFile(
			PATH_LOCALE_DATA.replace('{locale}', locale),
			// unquote keys, leaving octals and other invalid identifiers alone
			contents.replace(new RegExp('"([\\p{L}[\\p{Nd}--[0]]_][\\p{L}\\p{Nd}_]+?|[\\p{L}\\p{Nd}_])":', 'giv'), '$1:')
		);
	});

	// With a new locale, `data` only has that locale, so keep the existing entries exactly as they are
	const existingDetails = NEW_LOCALE ? supportedContents.match(/export const supportedLocalesDetails = \[([\s\S]*?)\n\];/)[1] : '';
	const supportedBaseLocalesString = `export const supportedBaseLocales = ['${[...supportedBaseLocales].sort().join("', '")}'];`;
	const supportedLangpacksString = `export const supportedLangpacks = ['${[...supportedLangpacks].sort().join("', '")}'];`;
	const supportedLocaleDetailsString = `export const supportedLocalesDetails = [${existingDetails}${supportedLocaleDetails.join('')}\n];`;

	supportedContents = `export const defaultLocale = 'en';
${supportedBaseLocalesString}
${supportedLangpacksString}
${supportedLocaleDetailsString}
${COMMENT_DELIMITER}${supportedContents.split(COMMENT_DELIMITER)[1]}`;

	await writeFile(PATH_SUPPORTED, supportedContents);

	await buildEmojiFiles(data);
};
