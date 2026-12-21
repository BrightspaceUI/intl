import { characterTermPrefix, commonResourcesImportCount, commonTermPrefix, commonTerms, getLocalizeClass, Localize, localizeMarkup } from '../lib/localize.js';
import { expect, fixture } from '@open-wc/testing';
import enTranslatedTerms from '../lang/translated/en.js';
import enCLDRTerms from '../lang/cldr/en.js';
import staticTerms from '../lang/static.js';
import { getDocumentLocaleSettings } from '../lib/common.js';
import { spy } from 'sinon';

const englishTerms = { ...enCLDRTerms, ...enTranslatedTerms, ...staticTerms };

const documentLocaleSettings = getDocumentLocaleSettings();

const pseudoLocalizationOn = () => {
	let resolve;
	const dlsChange = new Promise(r => resolve = r);
	documentLocaleSettings.addChangeListener(resolve);
	document.documentElement.dataset.pseudoLocalization = JSON.stringify({
		textFormat: '{0} | {1}'
	});
	return dlsChange;
};

const resources = {
	en: {
		basic: '{employerName} is my employer',
		many: 'This {type} has {count} arguments',
		html: '<paragraph>Wrapped in tags</paragraph>'
	},
	'en-gb': {
		basic: '{employerName} is my employer, but British!'
	},
	mi: {
		plural: '{a, plural, one {one} other {other}}',
		ordinal: '{a, selectordinal, one {one} other {other}}'
	}
};

describe('Localize', () => {

	let config, localizer, runCount, updatePromise;
	beforeEach(async() => {
		await fixture('<div></div>');
		runCount = 0;

		let resolve;
		updatePromise = new Promise(r => resolve = r);

		config = {
			importFunc: async lang => await new Promise(r => setTimeout(() => r(resources[lang]), 1)),
			onResourcesChange: () => {
				if (runCount) resolve();
				runCount++;
			}
		};
		localizer = new Localize(config);
		expect(runCount).to.equal(0);
	});

	afterEach(() => {
		localizer.disconnect();
		documentLocaleSettings.reset();
	});

	it('should not be set up before ready', async() => {
		expect(runCount).to.equal(0);
		expect(localizer.localize.resources).to.be.undefined;
		expect(localizer.localize.resolvedLocale).to.be.undefined;
		expect(localizer.pristine).to.be.true;
	});

	it('should have been set up when ready', async() => {
		await localizer.ready;
		expect(runCount).to.equal(1);
		expect(localizer.localize.resources).to.be.an('object');
		expect(localizer.localize.resolvedLocale).to.equal('en');
		expect(localizer.pristine).to.be.false;
	});

	it('should have its own localize method', async() => {
		await localizer.ready;
		expect(Object.hasOwn(localizer, 'localize')).to.be.true;
	});

	[true, false].forEach(pseudoLocalization => {
		it(`should not share resources between instances, pseudoLocalization ${pseudoLocalization ? 'on' : 'off'}`, async() => {
			pseudoLocalization && await pseudoLocalizationOn();
			await localizer.ready;
			const localizer2 = new Localize({ importFunc: config.importFunc });
			expect(localizer2.localize.resources).to.be.undefined;
			await localizer2.ready;
			expect(localizer2.localize.resources).to.be.an('object');
			expect(localizer.localize.resources).to.not.equal(localizer2.localize.resources);
			expect(localizer.localize.resources).to.deep.equal(localizer2.localize.resources);
		});
	});

	it('should handle static resources with no importFunc', async() => {
		class StaticLocalizer extends Localize {
			static async getLocalizeResources(langs) {
				for (let i = 0; i < langs.length; i++) {
					if (resources[langs[i]]) {
						return {
							language: langs[i],
							resources: resources[langs[i]]
						};
					}
				}
			}
			constructor() {
				super({});
			}
		}
		const staticLocalizer = new StaticLocalizer();
		await staticLocalizer.ready;
		const localized = staticLocalizer.localize('basic', { employerName: 'D2L' });
		expect(localized).to.equal('D2L is my employer');
	});

	describe('onResourcesChange', () => {

		it('runs when the document locale changes', async() => {
			await localizer.ready;
			expect(localizer.localize.resolvedLocale).to.equal('en');
			document.documentElement.lang = 'en-gb';
			await updatePromise;
			expect(runCount).to.equal(2);
			expect(localizer.localize.resolvedLocale).to.equal('en-gb');
		});

	});

	describe('localize()', () => {

		it('should localize text', async() => {
			await localizer.ready;
			const localized = localizer.localize('basic', { employerName: 'D2L' });
			expect(localized).to.equal('D2L is my employer');
		});

		it('should accept expanded/spread params', async() => {
			await localizer.ready;
			const localized = localizer.localize('many', 'type', 'message', 'count', 2);
			expect(localized).to.equal('This message has 2 arguments');
		});

		[
			{ name: 'empty', value: '' },
			{ name: 'undefined', value: undefined },
			{ name: 'non-string', value: {} }
		].forEach(({ name, value }) => {
			it(`should return empty string for name: "${name}"`, async() => {
				await localizer.ready;
				const localized = localizer.localize(value);
				expect(localized).to.equal('');
			});
		});

		it('should select the correct category for shimmed locales', async() => {
			await localizer.ready;
			document.documentElement.lang = 'mi';
			await updatePromise;

			const pluralOne = localizer.localize('plural', { a: 1 });
			expect(pluralOne).to.equal('one');

			const pluralTwo = localizer.localize('plural', { a: 2 });
			expect(pluralTwo).to.equal('other');

			const ordinalOne = localizer.localize('ordinal', { a: 1 });
			expect(ordinalOne).to.equal('other');

			const ordinalTwo = localizer.localize('ordinal', { a: 2 });
			expect(ordinalTwo).to.equal('other');
		});

	});

	describe('pseudoLocalize', () => {

		let pseudoLocalizeSpy;
		beforeEach(() => {
			pseudoLocalizeSpy = spy(Object.getPrototypeOf(Localize), 'pseudoLocalize');
		});

		afterEach(() => {
			pseudoLocalizeSpy.restore();
		});

		it('should not run by default', async() => {
			localizer = new Localize({ importFunc: lang => resources[lang] });
			await localizer.ready;
			localizer.localize('basic', { employerName: 'D2L' });
			expect(pseudoLocalizeSpy).to.not.have.been.called;
		});

		it('should localize text with pseudoLocalization', async() => {
			await pseudoLocalizationOn();
			localizer = new Localize({ importFunc: lang => resources[lang] });
			await localizer.ready;
			const localized = localizer.localize('basic', { employerName: 'D2L' });
			expect(pseudoLocalizeSpy).to.have.been.calledOnce;
			expect(localized).to.equal('D2L is my employer | basic');
		});
	});

	describe('common', () => {

		let localizerCommon;
		beforeEach(async() => {
			localizerCommon = new Localize({
				loadCommon: true
			});
			await localizerCommon.ready;
		});

		afterEach(() => localizerCommon.disconnect());

		it('should only load common resources once', async() => {
			const localizer1 = new Localize({ loadCommon: true });
			const localizer2 = new Localize({ loadCommon: true });
			await Promise.all([localizer1.ready, localizer2.ready]);
			expect(commonResourcesImportCount).to.equal(1);
			localizer1.disconnect();
			localizer2.disconnect();
		});

		describe('localizeCharacter', () => {

			it('should localize "&"', async() => {
				const localized = localizerCommon.localizeCharacter('&');
				expect(localized).to.equal('ampersand');
			});

			it(`should localize '"'`, async () => {
				const localized = localizerCommon.localizeCharacter('"');
				expect(enCLDRTerms['intl-common:characters:quotationMark']).to.be.undefined;
				expect(enTranslatedTerms['intl-common:characters:quotationMark']).to.equal('quotation mark');
				expect(localized).to.equal('quotation mark');
			});

			it('should throw an error for unknown characters', async() => {
				expect(() => localizerCommon.localizeCharacter('$'))
					.to.throw('localizeCharacter() does not support character: "$"');
			});

			it('should throw an error if common resources are not loaded', async() => {
				await localizer.ready;
				expect(() => localizer.localizeCharacter(':'))
					.to.throw('localizeCharacter() cannot be used unless loadCommon in localizeConfig is enabled');
			});

			it('should throw an error if localize() is used for character', async() => {
				expect(() => localizer.localize(`${characterTermPrefix}:ampersand`))
					.to.throw('localize() cannot be used for characters, use localizeCharacter(\'&\') instead');
			});

			it('should throw an error if localize() is used for unknown character', async() => {
				expect(() => localizer.localize(`${characterTermPrefix}:dollarSign`))
					.to.throw('localizeCharacter() does not support character: "dollarSign"');
			});

		});

		describe('localizeCommon', () => {

			it('should localize "Back"', async() => {
				const localized = localizerCommon.localizeCommon('navigation:back:title');
				expect(localized).to.equal('Back');
			});

			it('should throw an error for unknown terms', async() => {
				expect(() => localizerCommon.localizeCommon('unknown'))
					.to.throw('localizeCommon() term not found: "unknown"');
			});

			it('should throw an error if common resources are not loaded', async() => {
				await localizer.ready;
				expect(() => localizer.localizeCommon('navigation:back:title'))
					.to.throw('localizeCommon() cannot be used unless loadCommon in localizeConfig is enabled');
			});

			it('should ensure commonTerms contains all English keys', () => {
				const englishKeys = Object.keys(englishTerms)
					.filter(key => !key.startsWith(characterTermPrefix))
					.map(key => key.slice(commonTermPrefix.length + 1));
				expect(commonTerms).to.have.members(englishKeys);
			});

			it('should throw an error if localize() is used for common term', async() => {
				expect(() => localizerCommon.localize(`${commonTermPrefix}:navigation:back:title`))
					.to.throw('localize() cannot be used for common terms, use localizeCommon(\'navigation:back:title\') instead');
			});

		});

	});

	describe('localizeHTML()', () => {

		it('should localize, replacing tags with HTML', async() => {
			await localizer.ready;
			const localized = localizer.localizeHTML('html', { paragraph: chunks => localizeMarkup`<p id="my-paragraph">${chunks}</p>` });
			expect(localized).to.equal('<p id="my-paragraph">Wrapped in tags</p>');
		});

	});

});

describe('getLocalizeClass', () => {

	const LocalizeClass = getLocalizeClass();

	describe('_getLocalizeResources', () => {

		const config = {
			importFunc: () => ({}),
			osloCollection: 'abc\\def'
		};

		beforeEach(() => {
			documentLocaleSettings.oslo.batch = '/batch/url';
			documentLocaleSettings.oslo.collection = '/collection/url';
			document.documentElement.dataset.customLang = '';
		});

		afterEach(() => {
			documentLocaleSettings.oslo.batch = null;
			documentLocaleSettings.oslo.collection = null;
			delete document.documentElement.dataset.languageId;
		});

		it('should update OSLO batch URL to match the resolved language', async() => {
			await LocalizeClass._getLocalizeResources(['fr-be', 'fr', 'en'], config);
			expect(documentLocaleSettings.oslo.batch).to.equal(`${document.location.origin}/batch/url?languageId=2`);
		});

		it('should update OSLO collection URL to match the resolved language', async() => {
			await LocalizeClass._getLocalizeResources(['fr-be', 'fr', 'en'], config);
			expect(documentLocaleSettings.oslo.collection).to.equal(`${document.location.origin}/collection/url?languageId=2`);
		});

		it('should update OSLO batch URL to use en-US given no langs', async() => {
			await LocalizeClass._getLocalizeResources([], config);
			expect(documentLocaleSettings.oslo.batch).to.equal(`${document.location.origin}/batch/url?languageId=1`);
		});

		it('should update OSLO batch URL to use `data-language-id` if present', async() => {
			document.documentElement.dataset.languageId = '1009';
			await LocalizeClass._getLocalizeResources(['en-US'], config);
			expect(documentLocaleSettings.oslo.batch).to.equal(`${document.location.origin}/batch/url?languageId=1009`);
		});

		it('should not update OSLO URLs if document flag is not present', async() => {
			delete document.documentElement.dataset.customLang;
			await LocalizeClass._getLocalizeResources(['fr-be'], config);
			expect(documentLocaleSettings.oslo.batch).to.equal('/batch/url');
			expect(documentLocaleSettings.oslo.collection).to.equal('/collection/url');
		});

		it('should not update OSLO URLs if collection is null', async() => {
			documentLocaleSettings.oslo.collection = null;
			await LocalizeClass._getLocalizeResources(['fr-be'], config);
			expect(documentLocaleSettings.oslo.batch).to.equal('/batch/url');
			expect(documentLocaleSettings.oslo.collection).to.be.null;
		});

		[
			[['en-us', 'en-ca'], 1],
			[['en-ca', 'en-us'], 13],
			[['en-ca'], 13]
		].forEach(([langs, expected]) => {
			it(`should resolve ${langs} to languageId ${expected} for overrides`, async() => {
				const resources = await LocalizeClass._getLocalizeResources(langs, config);
				expect(documentLocaleSettings.oslo.batch).to.equal(`${document.location.origin}/batch/url?languageId=${expected}`);
				expect(resources.language).to.equal('en'); // always en-US langpack
			});
		});

		it('should generate valid OSLO absolute URLs inside of a srcdoc', async() => {
			const iframe = document.createElement('iframe');
			const p = new Promise(r => {
				iframe.onload = async() => {
					const iframeLocalizeClass = iframe.contentWindow.getLocalizeClass();
					await iframeLocalizeClass._getLocalizeResources(['en'], config);
					expect(iframe.contentWindow.self.origin).to.equal(document.location.origin);
					expect(iframe.contentWindow.documentLocaleSettings.oslo.batch).to.equal(`${document.location.origin}/batch/url?languageId=1`);
					r();
				};
			});
			iframe.srcdoc = `
				<html data-custom-lang>
				<head>
					<script type="module">
						import { getDocumentLocaleSettings } from '../lib/common.js';
						import { getLocalizeClass } from '../lib/localize.js';
						window.getLocalizeClass = getLocalizeClass;

						window.documentLocaleSettings = getDocumentLocaleSettings();
						window.documentLocaleSettings.oslo.batch = '/batch/url';
						window.documentLocaleSettings.oslo.collection = '/collection/url';
					</script>
				</head>
				<body></body>
				</html>`;
			document.body.appendChild(iframe);
			await p;
		});

	});
});
