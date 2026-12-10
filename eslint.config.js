import { addExtensions, browserConfig, setDirectoryConfigs, testingConfig } from 'eslint-config-brightspace';

export default [
	...addExtensions(setDirectoryConfigs(
		browserConfig,
		{
			'test': testingConfig
		}
	), ['js']),
	{
		files: ['helpers/getLocalizeResources.js'],

		rules: {
			'no-console': 0,
		},
	},
	{
		files: ['lang/*.js', 'lib/locale-data/locales/*.js', 'lib/emoji-data/*/locales/*.js', 'build-locale-data/locale-data-overrides/**/*.js'],
		rules: {
			'@stylistic/quotes': 0
		}
	}
];
