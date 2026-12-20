import { buildCldrLangFiles } from './build-cldr-lang-files.js';
import { buildEmojiDataFiles } from './build-emoji-data-files.js';
import { buildLocaleDataFiles } from './build-locale-data-files.js';
import { generateLocaleData } from './generate-locale-data.js';

const localeData = await generateLocaleData();

await Promise.all([
	buildLocaleDataFiles(localeData),
	buildEmojiDataFiles(localeData),
	buildCldrLangFiles(localeData)
]);
