import { defaultLocale, resolveSupportedLocale } from '../locale-data/supported.js';
import { getDocumentLocaleSettings } from '../common.js';

const emojiDataTarget = [];

// block deletions and existing property redefinitions
export const emojiData = new Proxy(emojiDataTarget, {
	deleteProperty() { return false; },
	defineProperty() { return false; },
	get(obj, prop) {
		if (prop === 'setKeywords') {
			return setEmojiKeywords;
		}
		return obj[prop];
	}
});

const documentLocaleSettings = getDocumentLocaleSettings();

let currentLocale;
let keywordsSet = false;
let emojiDataPromise = Promise.resolve();

Object.defineProperty(emojiDataTarget, 'then', { value: (...args) => emojiDataPromise.then(...args) });
Object.defineProperty(emojiDataTarget, 'catch', { value: (...args) => emojiDataPromise.catch(...args) });
Object.defineProperty(emojiDataTarget, 'finally', { value: (...args) => emojiDataPromise.finally(...args) });

async function setEmojiData() {
	if (currentLocale === documentLocaleSettings.language) return;
	const resolvedLanguage = resolveSupportedLocale(documentLocaleSettings.language || documentLocaleSettings.fallbackLanguage || defaultLocale);
	const newData = (await import(`./names/locales/${resolvedLanguage}.js`)).default;

	emojiDataTarget.length = 0;
	Object.assign(emojiDataTarget, newData);
	if (keywordsSet) await setEmojiKeywords();

	currentLocale = documentLocaleSettings.language;
	document.dispatchEvent(new CustomEvent('document-emoji-data-change', { detail: { language: resolvedLanguage } }));
}

async function setEmojiKeywords() {
	const resolvedLanguage = resolveSupportedLocale(documentLocaleSettings.language || documentLocaleSettings.fallbackLanguage || defaultLocale);
	const newData = deepFreeze((await import(`./keywords/locales/${resolvedLanguage}.js`)).default);

	let count = 0;
	emojiDataTarget.forEach(group => group.subgroups.forEach(s => Object.keys(s.items).forEach(i => { s.items[i].keywords = newData[count]; count++; })));

	document.dispatchEvent(new CustomEvent('document-emoji-data-change', { detail: { language: resolvedLanguage } }));
	keywordsSet = true;
}

function updateEmojiData() {
	emojiDataPromise = setEmojiData();
	return emojiDataPromise;
}

export function registerEmojiDataListener() {
	documentLocaleSettings.addChangeListener(updateEmojiData);
}

function deepFreeze(obj) {
	for (const key of Reflect.ownKeys(obj)) {
		const value = obj[key];
		if ((value && typeof value === 'object') || (typeof value === 'function' && !value.prototype)) {
			deepFreeze(value);
		}
	}
	return Object.freeze(obj);
}

registerEmojiDataListener();
await updateEmojiData();
