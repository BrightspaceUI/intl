import { dirname, posix } from 'node:path';
import { readFile, writeFile } from 'node:fs/promises';
import { supportedCharactersMap } from '../lib/locale-data/supported.js';
import { stderr } from 'node:process';

const PATH_CLDR_LANG = posix.join(dirname(import.meta.url), '../lang/cldr/{locale}.js').replace(/file:(\/c:)?/i, '');
const TERM_PREFIX = 'intl-common:characters';

async function readExistingTerms(path) {
	let contents;
	try {
		contents = await readFile(path, 'utf-8');
	} catch {
		return {};
	}
	return Object.fromEntries([...contents.matchAll(/^\s*("[^"]+"):\s*("(?:[^"\\]|\\.)*")/gm)]
		.map(([, key, value]) => [JSON.parse(key), JSON.parse(value)]));
}

/**
 * Writes `lang/cldr/{locale}.js` for each locale in `data`, with the CLDR description of each
 * character in `supportedCharactersMap` (see `characterDescriptions` in generate-locale-data.js).
 *
 * If CLDR has no description for a character in a locale, the existing term in the file is kept.
 */
export async function buildCldrLangFiles(data) {
	await Promise.all(Object.values(data).map(async({ localeCode, characterDescriptions }) => {
		const path = PATH_CLDR_LANG.replace('{locale}', localeCode);
		const existing = await readExistingTerms(path);

		const lines = [...supportedCharactersMap].sort(([, a], [, b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([char, key]) => {
			const term = `${TERM_PREFIX}:${key}`;
			let value = characterDescriptions[key];
			if (!value) {
				value = existing[term];
				stderr.write(`Warning: No CLDR description of "${char}" for "${localeCode}"${value ? ', keeping the existing term' : ''}.\n`);
			}
			const quote = char === '"' ? '\'' : '"';
			return `\t${JSON.stringify(term)}: ${JSON.stringify(value ?? '')}, // short name or description of the ${quote}${char}${quote} character\n`;
		});

		await writeFile(path, `export default {\n${lines.join('')}};\n`);
	}));
}
