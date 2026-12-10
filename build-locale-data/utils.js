import { readdirSync, readFileSync } from 'fs';
import { createRequire } from 'module';
import { resolve } from 'path';

const _require = createRequire(import.meta.url);
const cldrMainPath = resolve(_require.resolve('cldr'), '../../3rdparty/cldr/common/main');
const cldrSupplementalPath = resolve(_require.resolve('cldr'), '../../3rdparty/cldr/common/supplemental');

/** @type {string[] | null} */
let _availableLocales = null;

/**
 * Returns the list of available CLDR locales, derived from the filenames in
 * the cldr/common/main directory, normalised to BCP 47 (hyphens, no .xml).
 * Sorted shortest-first so bare language tags (e.g. 'fr') are matched before
 * regional variants (e.g. 'fr-CA') during the available-locale scan.
 *
 * @returns {string[]}
 */
function getAvailableLocales() {
	if (_availableLocales) return _availableLocales;
	_availableLocales = readdirSync(cldrMainPath)
		.filter(f => f.endsWith('.xml'))
		.map(f => f.slice(0, -4).replaceAll('_', '-'))
		.sort((a, b) => a.length - b.length);
	return _availableLocales;
}

/** @type {{ fromTo: Map<string, string>, toFrom: Map<string, string> } | null} */
let _likelySubtags = null;

/**
 * Lazily loads and parses the CLDR likelySubtags XML, building:
 *   - fromTo: shorter tag → fully-expanded tag (e.g. 'fr' → 'fr-Latn-FR')
 *   - toFrom: fully-expanded tag → shorter tag (e.g. 'fr-Latn-FR' → 'fr')
 *   - expand: maximises any tag, synthesising missing subtags from the
 *             language's base expansion when the tag isn't in fromTo directly
 *
 * For toFrom, first-entry wins: CLDR lists more-specific "from" tags before
 * catch-all entries like "und", so the first mapping for a given "to" is best.
 *
 * @returns {{ fromTo: Map<string, string>, toFrom: Map<string, string>, expand: (tag: string) => string | null }}
 */
export function getLikelySubtagsMaps() {
	if (_likelySubtags) return _likelySubtags;

	const xml = readFileSync(resolve(cldrSupplementalPath, 'likelySubtags.xml'), 'utf-8');

	const fromTo = new Map();
	const toFrom = new Map();
	for (const match of xml.matchAll(/<likelySubtag\s+from="([^"]+)"\s+to="([^"]+)"/g)) {
		const from = match[1].replaceAll('_', '-');
		const to = match[2].replaceAll('_', '-');
		fromTo.set(from, to);
		if (!toFrom.has(to)) toFrom.set(to, from);
	}

	/**
	 * Maximises a locale tag. If it's directly in fromTo, returns that.
	 * Otherwise synthesises the maximised form by taking the language's base
	 * expansion and substituting in the tag's own script/region subtags.
	 * Returns null if the language has no known expansion.
	 *
	 * Script substitution is safe: the only available locales (main/ files) not
	 * in fromTo and without an explicit script are lang-region tags like 'fr-CA'.
	 * While CLDR does have alternate-script entries for some of those regions
	 * (e.g. 'en-Shaw-GB'), those entries always carry an explicit script subtag
	 * in their key, so they are never synthesised — they hit the direct
	 * fromTo.has() branch instead.
	 *
	 * @param {string} tag - A BCP 47 locale tag, already hyphen-normalised.
	 * @returns {string | null}
	 */
	const expand = (tag) => {
		if (fromTo.has(tag)) return fromTo.get(tag);
		const parts = tag.split('-');
		const lang = parts[0];
		const hasScript = parts[1]?.length === 4;
		const script = hasScript ? parts[1] : undefined;
		const region = hasScript ? parts[2] : parts[1];
		const base = fromTo.get(lang);
		if (!base) return null;
		const [baseLang, baseScript, baseRegion] = base.split('-');
		return [baseLang, script ?? baseScript, region ?? baseRegion].filter(Boolean).join('-');
	};

	_likelySubtags = { fromTo, toFrom, expand };
	return _likelySubtags;
}

/**
 * Given a locale tag, returns the shortest known CLDR available locale tag
 * that maximises to the same fully-expanded form, or `null` if none is found.
 *
 * For example:
 *   getLikelySubtagSource('fr-Latn-CA') // → 'fr-CA'
 *   getLikelySubtagSource('zh-CN')      // → 'zh'
 *   getLikelySubtagSource('en-Latn-US') // → 'en'
 *
 * @param {string} locale - A BCP 47 locale tag.
 * @returns {string | null} The shortest matching available locale, or `null`.
 */
export function getLikelySubtagSource(locale) {
	const { toFrom, expand } = getLikelySubtagsMaps();
	const expanded = expand(locale.replaceAll('_', '-'));
	if (!expanded) return null;

	// Walk available locales shortest-first; the first one whose maximised form
	// matches is the shortest available tag for this maximised form.
	for (const available of getAvailableLocales()) {
		if (expand(available) === expanded) return available;
	}

	// Safety net: fall back to the direct CLDR reverse map.
	return toFrom.get(expanded) ?? null;
}

/**
 * @param {string} newLocale - The locale as given on the command line.
 * @returns {string}
 */
export function resolveNewLocale(newLocale) {
	return getLikelySubtagSource(Intl.getCanonicalLocales([newLocale])[0]) ?? newLocale;
}

/**
 * Returns the CLDR files to consult for a locale, most to least specific, ending with `root`
 * (e.g. zh-Hant-TW -> zh_Hant_TW, zh_Hant, zh, root).
 *
 * @param {string} locale - BCP 47 locale tag
 * @returns {string[]}
 */
function getCldrLocaleChain(locale) {
	const subtags = locale.split('-');
	const chain = subtags.map((_, i) => subtags.slice(0, subtags.length - i).join('_'));
	chain.push('root');
	return chain;
}

/**
 * Resolves the CLDR context transform (e.g. 'titlecase-firstword', 'no-change') of a
 * `<contextTransformUsage>` type for each display context:
 *   - standAlone: plain text isolation
 *   - uiListOrMenu: items in a list or menu (e.g. a <select>)
 *
 * Each context inherits independently, as in CLDR: files are checked from most to least specific
 * and the first one that sets a context wins. A regional file that sets only one context (or has
 * no `<contextTransforms>` at all) inherits the rest from its parents. A context that no file
 * sets is `undefined`.
 *
 * @param {string} locale - BCP 47 locale tag
 * @param {string} usageType - e.g. 'languages', 'month-format-except-narrow'
 * @returns {{ standAlone: string | undefined, uiListOrMenu: string | undefined }}
 */
function resolveContextTransforms(locale, usageType) {
	const contexts = { standAlone: 'stand-alone', uiListOrMenu: 'uiListOrMenu' };
	const usageRegex = new RegExp(`<contextTransformUsage\\s+type="${usageType}">([\\s\\S]*?)</contextTransformUsage>`);
	const result = { standAlone: undefined, uiListOrMenu: undefined };

	for (const candidate of getCldrLocaleChain(locale)) {
		let xml;
		try {
			xml = readFileSync(resolve(cldrMainPath, `${candidate}.xml`), 'utf-8');
		} catch {
			continue;
		}

		const block = xml.match(usageRegex);
		if (!block) continue;

		for (const [key, type] of Object.entries(contexts)) {
			if (result[key] !== undefined) continue;
			result[key] = block[1].match(
				new RegExp(`<contextTransform\\s+type="${type}"[^>]*>([^<]*)</contextTransform>`)
			)?.[1].trim();
		}

		if (result.standAlone !== undefined && result.uiListOrMenu !== undefined) break;
	}

	return result;
}

/**
 * @param {string} locale - BCP 47 locale tag (e.g. 'es', 'cs', 'fr-CA')
 * @returns {{ formatStandAlone: boolean, formatUiListOrMenu: boolean, standaloneStandAlone: boolean, standaloneUiListOrMenu: boolean }}
 */
export async function shouldTitleCaseMonths(locale) {
	const format = resolveContextTransforms(locale, 'month-format-except-narrow');
	const standalone = resolveContextTransforms(locale, 'month-standalone-except-narrow');
	const isTitleCase = transform => transform === 'titlecase-firstword';

	return {
		formatStandAlone: isTitleCase(format.standAlone),
		formatUiListOrMenu: isTitleCase(format.uiListOrMenu),
		standaloneStandAlone: isTitleCase(standalone.standAlone),
		standaloneUiListOrMenu: isTitleCase(standalone.uiListOrMenu),
	};
}

/**
 * @param {string} locale - BCP 47 locale tag (e.g. 'es', 'pt-PT')
 * @returns {{ standAlone: 'titlecase-firstword' | 'no-change', uiListOrMenu: 'titlecase-firstword' | 'no-change' }}
 */
export function getLanguageNameTransforms(locale) {
	const { standAlone, uiListOrMenu } = resolveContextTransforms(locale, 'languages');
	return {
		standAlone: standAlone ?? 'no-change',
		uiListOrMenu: uiListOrMenu ?? 'no-change'
	};
}

/**
 * Applies a CLDR context transform (see getLanguageNameTransforms) to a display name.
 * 'titlecase-firstword' upper-cases the first letter and leaves the rest unchanged.
 *
 * @param {string} name
 * @param {string} transform
 * @param {string} locale - BCP 47 locale tag, used for locale-sensitive casing (e.g. 'tr', 'az')
 * @returns {string}
 */
export function applyNameTransform(name, transform, locale) {
	if (transform !== 'titlecase-firstword' || typeof name !== 'string' || name === '') return name;
	const [first] = name;
	return first.toLocaleUpperCase(locale) + name.slice(first.length);
}

/**
 * Returns the CLDR `durationUnit` pattern (e.g. "h:mm:ss") for the given type.
 *
 * The `cldr` package has no extractor for this, so it is read directly from the CLDR XML.
 * Files are checked from most to least specific (e.g. zh_Hant_TW -> zh_Hant -> zh) and finally
 * `root`, which defines the default. Entries marked `alt="variant"` are non-default alternatives
 * and are skipped, as CLDR does when resolving the default value.
 *
 * @param {string} locale - BCP 47 locale tag (e.g. 'sv', 'fr-CA')
 * @param {'hms' | 'hm' | 'ms'} [type]
 * @returns {string}
 */
export function getDurationUnitPattern(locale, type = 'hms') {
	const candidates = getCldrLocaleChain(locale);

	const blockRegex = new RegExp(`<durationUnit\\s+type="${type}">([\\s\\S]*?)</durationUnit>`);
	const patternRegex = /<durationUnitPattern(?![^>]*\balt=)[^>]*>([^<]*)<\/durationUnitPattern>/;

	for (const candidate of candidates) {
		let xml;
		try {
			xml = readFileSync(resolve(cldrMainPath, `${candidate}.xml`), 'utf-8');
		} catch {
			continue;
		}

		const block = xml.match(blockRegex);
		const pattern = block?.[1].match(patternRegex);
		if (pattern) {
			return unescapeXml(pattern[1]);
		}
	}

	throw new Error(`No CLDR durationUnit "${type}" pattern found for "${locale}"`);
}

/**
 * Decodes the predefined XML entities used in CLDR text content and attribute values.
 *
 * @param {string} text
 * @returns {string}
 */
function unescapeXml(text) {
	return text
		.replaceAll('&apos;', "'")
		.replaceAll('&quot;', '"')
		.replaceAll('&lt;', '<')
		.replaceAll('&gt;', '>')
		.replaceAll('&amp;', '&');
}

/** @type {Map<string, string> | null} */
let _parentLocales = null;

/**
 * Lazily loads CLDR's explicit parent locale overrides (supplementalData `<parentLocales>`),
 * e.g. en_GB -> en_001, es_MX -> es_419, pt_AO -> pt_PT. Keys and values use underscores.
 * Locales not listed inherit from their tag with the last subtag removed.
 *
 * Only the general block is read; blocks with a `component` attribute (collations, plurals, etc.)
 * apply to other data types.
 *
 * @returns {Map<string, string>}
 */
function getParentLocalesMap() {
	if (_parentLocales) return _parentLocales;

	const xml = readFileSync(resolve(cldrSupplementalPath, 'supplementalData.xml'), 'utf-8');
	const block = xml.match(/<parentLocales>([\s\S]*?)<\/parentLocales>/)?.[1] ?? '';

	_parentLocales = new Map();
	for (const [, attributes] of block.matchAll(/<parentLocale\s+([^>]*?)\/?>/g)) {
		const parent = attributes.match(/\bparent="([^"]+)"/)?.[1];
		const locales = attributes.match(/\blocales="([^"]+)"/)?.[1].split(/\s+/) ?? [];
		if (!parent) continue;
		for (const child of locales) _parentLocales.set(child, parent);
	}
	return _parentLocales;
}

/**
 * Returns the CLDR files to consult for a locale, most to least specific, ending with `root`,
 * following CLDR parent locale overrides (unlike getCldrLocaleChain, which only truncates tags).
 * (e.g. en-GB -> en_GB, en_001, en, root; zh-Hant-TW -> zh_Hant_TW, zh_Hant, zh, root).
 *
 * @param {string} locale - BCP 47 locale tag
 * @returns {string[]}
 */
function getCldrParentChain(locale) {
	const parents = getParentLocalesMap();
	const chain = [];
	let current = locale.replaceAll('-', '_');
	while (current && current !== 'root' && !chain.includes(current)) {
		chain.push(current);
		const truncated = current.includes('_') ? current.slice(0, current.lastIndexOf('_')) : 'root';
		current = parents.get(current) ?? truncated;
	}
	chain.push('root');
	return chain;
}

/** @type {Promise<{ version: string, groups: { id: string, subgroups: { id: string, emoji: string[] }[] }[] }> | null} */
let _emojiGroups = null;
const EMOJI_TEST_URL = 'https://unicode.org/Public/emoji/latest/emoji-test.txt';

/** @type {Map<string, Map<string, { name?: string, keywords?: string[] }>>} */
const _annotationFiles = new Map();

/**
 * Parses one CLDR annotations file, e.g. `annotations/fr_CA.xml` or `annotationsDerived/fr.xml`.
 * Returns an empty map if the file doesn't exist.
 *
 * @param {'annotations' | 'annotationsDerived'} dir
 * @param {string} candidate - CLDR file name without extension (e.g. 'fr_CA')
 * @returns {Map<string, { name?: string, keywords?: string[] }>}
 */
function readAnnotationsFile(dir, candidate) {
	const key = `${dir}/${candidate}`;
	if (_annotationFiles.has(key)) return _annotationFiles.get(key);

	const entries = new Map();
	_annotationFiles.set(key, entries);

	let xml;
	try {
		xml = readFileSync(resolve(cldrMainPath, '..', dir, `${candidate}.xml`), 'utf-8');
	} catch {
		return entries;
	}

	for (const [, attributes, text] of xml.matchAll(/<annotation\s+([^>]*)>([^<]*)<\/annotation>/g)) {
		const cp = attributes.match(/\bcp="([^"]*)"/)?.[1];
		if (!cp) continue;
		const emoji = unescapeXml(cp);
		const entry = entries.get(emoji) ?? {};
		const value = unescapeXml(text).trim();
		if (/\btype="tts"/.test(attributes)) {
			entry.name = value;
		} else {
			entry.keywords = value.split('|').map(k => k.trim()).filter(Boolean);
		}
		entries.set(emoji, entry);
	}
	return entries;
}

/**
 * Resolves the CLDR emoji annotations (name and keywords) for a locale.
 *
 * Name (`type="tts"`) and keywords inherit independently, as in CLDR: for each emoji the most
 * specific file in the parent chain that defines the field wins (e.g. en_GB may define only a
 * different name and inherit keywords from en_001/en). Both `annotations` and `annotationsDerived`
 * (skin tones, flags, keycaps, etc.) are included. The `draft` status is ignored.
 *
 * Keys are emoji sequences as written in CLDR, which has the U+FE0F variation selector removed.
 * Strip U+FE0F from an emoji before looking it up. Locales with no CLDR emoji data (e.g. haw)
 * return an empty object.
 *
 * @param {string} locale - BCP 47 locale tag (e.g. 'fr-CA', 'en-GB')
 * @returns {Record<string, { name: string | undefined, keywords: string[] }>}
 */
export function getEmojiAnnotations(locale) {
	const result = {};

	for (const candidate of getCldrParentChain(locale)) {
		for (const dir of ['annotations', 'annotationsDerived']) {
			for (const [emoji, { name, keywords }] of readAnnotationsFile(dir, candidate)) {
				const entry = result[emoji] ??= { name: undefined, keywords: undefined };
				entry.name ??= name;
				entry.keywords ??= keywords;
			}
		}
	}

	for (const entry of Object.values(result)) entry.keywords ??= [];
	return result;
}

/**
 * @param {string} locale - BCP 47 locale tag (e.g. 'fr-CA')
 * @returns {Record<string, string>} Emoji -> short name (CLDR text-to-speech label), e.g. '👍' -> 'thumbs up'
 */
export function getEmojiNames(locale) {
	const names = {};
	for (const [emoji, { name }] of Object.entries(getEmojiAnnotations(locale))) {
		if (name !== undefined) names[emoji] = name;
	}
	return names;
}

/**
 * @param {string} locale - BCP 47 locale tag (e.g. 'fr-CA')
 * @returns {Record<string, string[]>} Emoji -> search keywords, e.g. '👍' -> ['+1', 'good', 'hand', ...]
 */
export function getEmojiKeywords(locale) {
	const keywords = {};
	for (const [emoji, { keywords: list }] of Object.entries(getEmojiAnnotations(locale))) {
		if (list.length) keywords[emoji] = list;
	}
	return keywords;
}

/**
 * Fetches Unicode's latest `emoji-test.txt` (https://unicode.org/Public/emoji/latest/emoji-test.txt)
 * and returns its emoji groups, subgroups and emoji, in CLDR order. CLDR's own data has the order
 * (the `emoji` collation) but not the groups, and emoji-test.txt lists emoji in that same order.
 * The request is made once per run.
 *
 * `latest` can be ahead of the emoji version in the installed `cldr` package, in which case it
 * includes emoji that have no CLDR annotations. Those are left out of the built files.
 *
 * Only RGI emoji are included (`fully-qualified` and `component` lines), as fully-qualified
 * sequences (with U+FE0F, so they render as emoji). Annotation keys from CLDR have U+FE0F removed,
 * so strip it to look an emoji up in getEmojiAnnotations.
 *
 * Group ids are slugs of the Unicode group names ('Smileys & Emotion' -> 'smileys-emotion').
 * Subgroup ids are the Unicode subgroup names as-is (e.g. 'face-smiling').
 *
 * `descriptions` has the English description of each emoji from emoji-test.txt (e.g. 'thumbs up',
 * 'handshake: light skin tone, medium-light skin tone'). They are for relating emoji to each other
 * at build time (see build-emoji-data-files.js), not for display: use the CLDR annotations for that.
 *
 * @returns {Promise<{ version: string, groups: { id: string, subgroups: { id: string, emoji: string[] }[] }[], descriptions: Map<string, string> }>}
 */
export function getEmojiGroups() {
	_emojiGroups ??= fetchEmojiGroups().catch(e => {
		_emojiGroups = null;
		throw e;
	});
	return _emojiGroups;
}

async function fetchEmojiGroups() {
	let response;
	try {
		response = await fetch(EMOJI_TEST_URL, { signal: AbortSignal.timeout(60_000) });
	} catch (e) {
		throw new Error(`Failed to fetch ${EMOJI_TEST_URL}: ${e.cause?.message ?? e.message}`);
	}
	if (!response.ok) throw new Error(`Failed to fetch ${EMOJI_TEST_URL}: ${response.status} ${response.statusText}`);

	const text = await response.text();
	const version = text.match(/^# Version: (.+)$/m)?.[1];
	const groups = [];
	const descriptions = new Map();
	let group, subgroup;

	for (const line of text.split(/\r?\n/)) {
		const groupName = line.match(/^# group: (.+)$/)?.[1];
		if (groupName) {
			group = { id: groupName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''), subgroups: [] };
			groups.push(group);
			continue;
		}

		const subgroupName = line.match(/^# subgroup: (.+)$/)?.[1];
		if (subgroupName) {
			subgroup = { id: subgroupName, emoji: [] };
			group.subgroups.push(subgroup);
			continue;
		}

		const match = line.match(/^([0-9A-F]+(?: [0-9A-F]+)*)\s*;\s*(?:fully-qualified|component)\s*#\s+\S+\s+E\d+\.\d+\s+(.+)$/);
		if (match) {
			const emoji = String.fromCodePoint(...match[1].split(' ').map(hex => parseInt(hex, 16)));
			subgroup.emoji.push(emoji);
			descriptions.set(emoji, match[2].trim());
		}
	}

	if (!version || !groups.length) throw new Error(`Unexpected format of ${EMOJI_TEST_URL}`);
	return { version, groups, descriptions };
}

export function parseLocaleTag(tag) {
	const canonicalTag = Intl.getCanonicalLocales([tag])[0];
	let gc, languageTag, territoryTag, scriptTag;
	try {
		({ language: languageTag, region: territoryTag, script: scriptTag } = new Intl.Locale(canonicalTag));
	} catch {
		[gc, languageTag, scriptTag, territoryTag] =
			//                    [ language ]    [    script   ]      [territory]
			canonicalTag.match(/^([a-z]{2,3})(?:-([A-Z][a-z]{3}))?(?:-([A-Z]{2}))?/);
	}
	return { languageTag, territoryTag, scriptTag };
}
