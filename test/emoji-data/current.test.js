import { emojiData, registerEmojiDataListener } from '../../lib/emoji-data/current.js';
import { expect, oneEvent } from '@open-wc/testing';
import { getDocumentLocaleSettings } from '../../lib/common.js';

const documentLocaleSettings = getDocumentLocaleSettings();

async function setLanguage(lang) {
	documentLocaleSettings.language = lang;
	await emojiData;
}

describe('current', () => {

	afterEach(async() => {
		documentLocaleSettings.reset();
		await emojiData;
		registerEmojiDataListener();
	});

	describe('emojiData', () => {

		it('should be populated with the document lang data on load', () => {
			expect(emojiData.length).to.be.above(0);
			expect(emojiData[0].subgroups[0].items['😀'].name).to.equal('grinning face');
		});

		it('should fall back to the default locale', async() => {
			documentLocaleSettings.language = 'fr';
			await emojiData;
			expect(emojiData[0].subgroups[0].items['😀'].name).to.equal('visage rieur');
			documentLocaleSettings.language = null;
			await emojiData;
			expect(Object.keys(emojiData).length).to.be.above(0);
			expect(emojiData[0].subgroups[0].items['😀'].name).to.equal('grinning face');
		});

		it('should load "en" when emoji data is not available', async() => {
			documentLocaleSettings.language = 'haw';
			await emojiData;
			expect(Object.keys(emojiData).length).to.be.above(0);
			expect(emojiData[0].subgroups[0].items['😀'].name).to.equal('grinning face');
		});

		it('should update its content, but keep the same object reference, when the language changes', async() => {
			const originalReference = emojiData;
			await setLanguage('fr');
			expect(emojiData).to.equal(originalReference);
			expect(emojiData[0].subgroups[0].items['😀'].name).to.equal('visage rieur');
		});

		it('should dispatch a "document-emoji-data-change" event when the language changes', async() => {
			const eventPromise = oneEvent(document, 'document-emoji-data-change');
			documentLocaleSettings.language = 'fr-ca';
			const event = await eventPromise;
			expect(event.detail.language).to.equal('fr-CA');
			expect(emojiData[0].subgroups[0].items['😀'].name).to.equal('visage avec large sourire');
		});

		it('should be await-able, and resolve once its content reflects the newly-set language', async() => {
			documentLocaleSettings.language = 'fr';
			expect(emojiData[0].subgroups[0].items['😀'].name).to.equal('grinning face');
			await emojiData;
			expect(emojiData[0].subgroups[0].items['😀'].name).to.equal('visage rieur');
		});

		['fr', 'FR '].forEach(l => {
			it(`should not trigger a new emoji data update if the language does not actually change, "${l}"`, async() => {
				await setLanguage('fr');

				let eventCount = 0;
				const listener = () => eventCount++;
				document.addEventListener('document-emoji-data-change', listener);

				documentLocaleSettings.language = l;
				await emojiData;

				document.removeEventListener('document-emoji-data-change', listener);
				expect(eventCount).to.equal(0);
				expect(emojiData[0].subgroups[0].items['😀'].name).to.equal('visage rieur');
			});
		});

		it('should be safe to await even when no locale change is, or ever was, pending', async() => {
			await emojiData;
			await emojiData;
		});

		it('should not expose "then"/"catch"/"finally" as enumerable locale data', () => {
			expect(Object.keys(emojiData)).to.not.include.members(['then', 'catch', 'finally']);
			expect(typeof emojiData.then).to.equal('function');
			expect(typeof emojiData.catch).to.equal('function');
			expect(typeof emojiData.finally).to.equal('function');
		});

		it('should not contain keywords by default', async() => {
			await emojiData;
			expect(emojiData[0].subgroups[0].items['😀'].keywords).to.be.undefined;
		});

		describe('setKeywords', () => {

			it('should add correct keywords to each emoji item', async() => {
				await emojiData;
				await emojiData.setKeywords();
				expect(emojiData[0].subgroups[0].items['😀'].keywords).to.deep.equal(['cheerful', 'cheery', 'face', 'grin', 'grinning', 'happy', 'laugh', 'nice', 'smile', 'smiling', 'teeth']);
				expect(emojiData[7].subgroups[13].items['🪛'].keywords).to.deep.equal(['flathead', 'handy', 'screw', 'screwdriver', 'tool']);
			});

			it('should be called automatically if the document languages changes and keywords are already set', async() => {
				await emojiData;
				await emojiData.setKeywords();

				await setLanguage('fr');
				await emojiData;
				expect(emojiData[0].subgroups[0].items['😀'].keywords).to.deep.equal(['content', 'dents', 'émoticône', 'grand sourire', 'heureux', 'joyeux', 'rire', 'sourire', 'super', 'visage', 'visage rieur', 'visage très souriant']);
			});

		});

	});

});
