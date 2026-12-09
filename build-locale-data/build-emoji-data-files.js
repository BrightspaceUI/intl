import { dirname, posix } from 'node:path';
import { getEmojiAnnotations, getEmojiGroups } from './utils.js';
import { mkdir, writeFile } from 'node:fs/promises';
import { stdout } from 'node:process';

const PATH_EMOJI_DATA = posix.join(dirname(import.meta.url), '../lib/emoji-data/locales/{locale}.js').replace(/file:(\/c:)?/i, '');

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
export async function buildEmojiDataFiles(data) {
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
