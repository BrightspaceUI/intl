import { dirname, posix } from 'node:path';
import { getEmojiAnnotations, getEmojiGroups } from './utils.js';
import { mkdir, writeFile } from 'node:fs/promises';
import { stderr, stdout } from 'node:process';

const PATH_EMOJI_NAMES = posix.join(dirname(import.meta.url), '../lib/emoji-data/names/locales/{locale}.js').replace(/file:(\/c:)?/i, '');
const PATH_EMOJI_KEYWORDS = posix.join(dirname(import.meta.url), '../lib/emoji-data/keywords/locales/{locale}.js').replace(/file:(\/c:)?/i, '');
const DEFAULT_LOCALE = 'en';

const LIGHT_SKIN_TONE = '1F3FB';
const MEDIUM_LIGHT_SKIN_TONE = '1F3FC';
const MEDIUM_SKIN_TONE = '1F3FD';
const MEDIUM_DARK_SKIN_TONE = '1F3FE';
const DARK_SKIN_TONE = '1F3FF';

const RED_HAIR = '1F9B0';
const CURLY_HAIR = '1F9B1';
const BALD = '1F9B2';
const WHITE_HAIR = '1F9B3';

const SKIN_TONES = new Set([LIGHT_SKIN_TONE, MEDIUM_LIGHT_SKIN_TONE, MEDIUM_SKIN_TONE, MEDIUM_DARK_SKIN_TONE, DARK_SKIN_TONE]);
const HAIR_STYLES = new Set([RED_HAIR, CURLY_HAIR, BALD, WHITE_HAIR]);
const MODIFIERS = new Set([...SKIN_TONES, ...HAIR_STYLES]);

// Code point sequences (as in emoji-test.txt) of emoji that aren't supported yet
const EXCLUDED_EMOJI = new Set([
	'1FAEB', // 🫫 E18.0 cracking face
	'1FAEA', // 🫪 E17.0 distorted face
	'1FAEF', // 🫯 E17.0 fight cloud
	'1FAF9', // 🫹 E18.0 leftwards thumb sign
	'1FAFA', // 🫺 E18.0 rightwards thumb sign
	'1FAC8', // 🫈 E17.0 hairy creature
	'1FACD', // 🫍 E17.0 orca
	'1FACC', // 🫌 E18.0 monarch butterfly
	'1FADD', // 🫝 E18.0 pickle
	'1F6D8', // 🛘 E17.0 landslide
	'1F6D9', // 🛙 E18.0 lighthouse
	'1FA8B', // 🪋 E18.0 meteor
	'1FA8A', // 🪊 E17.0 trombone
	'1FA8E', // E17.0 treasure chest
	'1FA8D', // 🪍 E18.0 net with handle
	'1F9D1 200D 1FA70' // 🧑‍🩰 E17.0 ballet dancer
]);

function toCodePoints(emoji) {
	return [...emoji].map(char => char.codePointAt(0).toString(16).toUpperCase());
}

// Includes variants of an excluded emoji (e.g. 🫹🏻)
function isExcluded(emoji) {
	return EXCLUDED_EMOJI.has(getBaseKey(emoji));
}

function isVariant(emoji) {
	return toCodePoints(emoji).some(codePoint => MODIFIERS.has(codePoint));
}

// A skin tone or hair style on its own (🏻, 🦰), as opposed to a variant of another emoji
function isComponent(emoji) {
	const codePoints = toCodePoints(emoji);
	return codePoints.length === 1 && MODIFIERS.has(codePoints[0]);
}

// Variants are left out (their base emoji is flagged instead), but the components are kept
function shouldIncludeEmoji(emoji) {
	return !isExcluded(emoji) && (isComponent(emoji) || !isVariant(emoji));
}

// The base emoji that a variant is a variant of: the same code points without U+FE0F, skin tones and
// hair styles (and the ZWJ that precedes a hair style, e.g. 👩‍🦰 -> 👩)
function getBaseKey(emoji) {
	const codePoints = toCodePoints(emoji);
	return codePoints.filter((codePoint, i) =>
		codePoint !== 'FE0F'
		&& !MODIFIERS.has(codePoint)
		&& !(codePoint === '200D' && HAIR_STYLES.has(codePoints[i + 1]))
	).join(' ');
}

/**
 * Finds the base emoji that have skin tone and/or hair style variants, e.g. 👍 (skinTone) and
 * 👩 (skinTone and hairStyle). Variants are matched to their base within the same Unicode group.
 *
 * Most variants have the same code points as their base once the modifiers are removed. The ones
 * with a different tone for each person (e.g. 🫱🏻‍🫲🏼, 👩🏻‍🤝‍👨🏼, 🧑🏻‍❤️‍💋‍🧑🏼) often don't: their base
 * (🤝, 👫, 💏) has unrelated code points. Unicode relates those only by name, so they're matched on
 * the English emoji-test.txt description minus its modifiers ('handshake: light skin tone, ...' ->
 * 'handshake'). Those bases also get a `multiSkinTone` template (see getSkinToneTemplate).
 *
 * @param {{ subgroups: { emoji: string[] }[] }[]} emojiGroups
 * @param {Map<string, string>} descriptions - Emoji -> English emoji-test.txt description
 * @returns {Map<string, { skinTone?: 1, multiSkinTone?: string, hairStyle?: 1 }>} Base emoji -> flags
 */
function getVariantFlags(emojiGroups, descriptions) {
	const flags = new Map();
	const unmatched = [];

	for (const { subgroups } of emojiGroups) {
		const emoji = subgroups.flatMap(subgroup => subgroup.emoji);
		const baseEmoji = emoji.filter(e => shouldIncludeEmoji(e) && !isVariant(e));
		const basesByKey = new Map(baseEmoji.map(e => [getBaseKey(e), e]));
		const basesByDescription = new Map();
		for (const e of baseEmoji) {
			if (!basesByDescription.has(descriptions.get(e))) basesByDescription.set(descriptions.get(e), e);
		}

		for (const variant of emoji.filter(e => isVariant(e) && !isComponent(e) && !isExcluded(e))) {
			const key = getBaseKey(variant);

			const base = basesByKey.get(key) ?? findBaseByDescription(descriptions.get(variant), basesByDescription);
			if (!base) {
				unmatched.push(`${variant} ${descriptions.get(variant)}`);
				continue;
			}

			const codePoints = toCodePoints(variant);
			const skinTones = new Set(codePoints.filter(codePoint => SKIN_TONES.has(codePoint)));
			const entry = flags.get(base) ?? {};
			if (skinTones.size) entry.skinTone = 1;
			if (skinTones.size > 1) entry.multiSkinTone ??= getSkinToneTemplate(variant);
			if (codePoints.some(codePoint => HAIR_STYLES.has(codePoint))) entry.hairStyle = 1;
			flags.set(base, entry);
		}
	}

	if (unmatched.length) {
		stderr.write(`\nWarning: ${unmatched.length} skin tone/hair style emoji have no base emoji, so their base isn't flagged:\n${unmatched.join('\n')}\n`);
	}

	return flags;
}

// e.g. 🫱🏻‍🫲🏼 (1FAF1 1F3FB 200D 1FAF2 1F3FC) -> '🫱{0}‍🫲{1}' (1FAF1 {0} 200D 1FAF2 {1}): each skin tone becomes its
// position in the sequence
function getSkinToneTemplate(emoji) {
	let index = 0;
	return [...emoji].map(char => (SKIN_TONES.has(char.codePointAt(0).toString(16).toUpperCase()) ? `{${index++}}` : char)).join('');
}

// e.g. 'kiss: person, person, light skin tone, medium-light skin tone' -> 'kiss: person, person', then 'kiss'
function findBaseByDescription(description, basesByDescription) {
	if (!description) return undefined;
	const [name, modifiers] = description.split(': ');
	const remaining = (modifiers ?? '').split(', ').filter(modifier =>
		!/^(?:light|medium-light|medium|medium-dark|dark) skin tone$/.test(modifier)
		&& !/^(?:red hair|curly hair|white hair|bald)$/.test(modifier)
	);
	return (remaining.length && basesByDescription.get(`${name}: ${remaining.join(', ')}`)) || basesByDescription.get(name);
}

// One emoji per line to keep these large files compact
function stringifyNames(groups) {
	if (!groups.length) return '[]';

	const lines = ['['];
	groups.forEach((group, g) => {
		lines.push('\t{', `\t\tid: '${group.id}',`, '\t\tsubgroups: [');
		group.subgroups.forEach((subgroup, s) => {
			lines.push('\t\t\t{', `\t\t\t\tid: '${subgroup.id}',`, '\t\t\t\titems: {');
			subgroup.items.forEach(({ emoji, name, skinTone, multiSkinTone, hairStyle }, i) => {
				const flags = `${skinTone ? ', skinTone: 1' : ''}${multiSkinTone ? `, multiSkinTone: ${JSON.stringify(multiSkinTone)}` : ''}${hairStyle ? ', hairStyle: 1' : ''}`;
				const item = `${JSON.stringify(emoji)}: { name: ${JSON.stringify(name)}${flags} }`;
				lines.push(`\t\t\t\t\t${item}${i < subgroup.items.length - 1 ? ',' : ''}`);
			});
			lines.push('\t\t\t\t}', `\t\t\t}${s < group.subgroups.length - 1 ? ',' : ''}`);
		});
		lines.push('\t\t]', `\t}${g < groups.length - 1 ? ',' : ''}`);
	});
	lines.push(']');
	return lines.join('\n');
}

// The keywords of every emoji in the names file, in the same order as the emoji in it
function stringifyKeywords(groups) {
	const keywords = groups.flatMap(group => group.subgroups.flatMap(subgroup => subgroup.items.map(item => item.keywords)));
	if (!keywords.length) return '[]';

	return `[\n${keywords.map(list => `\t[${list.map(keyword => JSON.stringify(keyword)).join(', ')}]`).join(',\n')}\n]`;
}

/**
 * Arranges a locale's CLDR emoji annotations by Unicode group and subgroup, in CLDR order.
 * Emoji that aren't RGI emoji in emoji-test.txt (e.g. punctuation and currency symbols, which
 * CLDR also annotates) are left out, as are emoji with no name in this locale and the emoji in
 * EXCLUDED_EMOJI (and their variants). Skin tone and hair style variants are left out too, but the
 * skin tone and hair style components themselves (🏻, 🦰) are included, as the `component`
 * group. Empty subgroups and groups are dropped.
 *
 * Base emoji that have skin tone and/or hair style variants are flagged `skinTone: 1` and/or
 * `hairStyle: 1`.
 */
function buildEmojiData(locale, emojiGroups, variantFlags) {
	const annotations = getEmojiAnnotations(locale);

	return emojiGroups
		.map(({ id, subgroups }) => ({
			id,
			subgroups: subgroups
				.map(subgroup => ({
					id: subgroup.id,
					items: subgroup.emoji
						.filter(shouldIncludeEmoji)
						// CLDR annotation keys have U+FE0F removed
						.map(emoji => ({ emoji, ...annotations[emoji.replaceAll('\uFE0F', '')], ...variantFlags.get(emoji) }))
						.filter(item => item.name)
				}))
				.filter(subgroup => subgroup.items.length)
		}))
		.filter(group => group.subgroups.length);
}

/**
 * Writes the emoji names and keywords for each locale in `data`, to
 * `lib/emoji-data/names/locales/{locale}.js` and `lib/emoji-data/keywords/locales/{locale}.js`.
 * Files are named by the canonical locale tag (e.g. 'en-CA', 'es-419', 'fr-CA-u-sd-caon'), which is
 * what `overrideCode || source` resolves to for each supported locale.
 *
 * A names file exports the emoji arranged by group and subgroup, in CLDR order:
 * `[{ id, subgroups: [{ id, items: { [emoji]: { name, skinTone?, multiSkinTone?, hairStyle? } } }] }]`
 * `skinTone`: has skin tone variants. `multiSkinTone`: also has variants with a different tone for each
 * person (e.g. 🤝, 👫, 💏), as the emoji sequence with each skin tone replaced by its position,
 * e.g. '🫱{0}‍🫲{1}' for 🤝. `hairStyle`: has hair style variants (e.g. 👩).
 * Group and subgroup ids are the same in every locale. They have no display text: translate them
 * by id.
 *
 * A keywords file of the same locale exports a flat array with the keywords of each emoji, in the
 * order the emoji appear in the names file (groups, then subgroups, then items):
 * `[['grin', 'smile'], ['drink', 'glass', 'milk'], ...]`
 * The two files only line up with each other: which emoji a locale has depends on its CLDR data.
 *
 * A locale with no CLDR emoji data (e.g. 'haw') re-exports the default locale's files ('en.js').
 */
export async function buildEmojiDataFiles(data) {
	const { version, groups, descriptions } = await getEmojiGroups();
	stdout.write(`\nEmoji groups: Unicode emoji-test.txt ${version}\n`);
	const variantFlags = getVariantFlags(groups, descriptions);
	const files = [
		{ path: PATH_EMOJI_NAMES, stringify: stringifyNames },
		{ path: PATH_EMOJI_KEYWORDS, stringify: stringifyKeywords }
	];

	await Promise.all(files.map(({ path }) => mkdir(dirname(path), { recursive: true })));

	const fileLocales = Object.keys(data).map(locale => Intl.getCanonicalLocales([locale])[0]);

	await Promise.all(fileLocales.map(async locale => {
		// e.g. 'fr-CA-u-sd-caon' has the same emoji as 'fr-CA', so re-export instead of duplicating
		const coreLocale = locale.split('-u-')[0];
		let reexportedLocale, emojiData;
		if (coreLocale !== locale && fileLocales.includes(coreLocale)) {
			reexportedLocale = coreLocale;
		} else {
			emojiData = buildEmojiData(coreLocale, groups, variantFlags);
			// CLDR has no emoji data for some locales (e.g. 'haw'), so use the default locale's
			if (!emojiData.length && coreLocale !== DEFAULT_LOCALE) reexportedLocale = DEFAULT_LOCALE;
		}

		await Promise.all(files.map(({ path, stringify }) => writeFile(
			path.replace('{locale}', locale),
			reexportedLocale
				? `export { default } from './${reexportedLocale}.js';\n`
				: `export default ${stringify(emojiData)};\n`
		)));
	}));
}
