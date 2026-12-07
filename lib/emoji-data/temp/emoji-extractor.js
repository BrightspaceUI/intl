import { readFileSync, writeFileSync } from 'fs';
import { fileURLToPath } from 'url';
import path from 'path';

/*
node lib/emoji-data/temp/emoji-extractor.js

• Zero Width Joiner (ZWJ) (U+200D): Links multiple emojis into a single combined glyph (such as family groups, professions, or complex actions).
• Variation Selector-16 (VS16) (U+FE0F): Forces a character to render as a colorful emoji rather than plain text.

# subgroup: skin-tone
1F3FB                                                  ; component           # 🏻 E1.0 light skin tone
1F3FC                                                  ; component           # 🏼 E1.0 medium-light skin tone
1F3FD                                                  ; component           # 🏽 E1.0 medium skin tone
1F3FE                                                  ; component           # 🏾 E1.0 medium-dark skin tone
1F3FF                                                  ; component           # 🏿 E1.0 dark skin tone

# subgroup: hair-style
1F9B0                                                  ; component           # 🦰 E11.0 red hair
1F9B1                                                  ; component           # 🦱 E11.0 curly hair
1F9B3                                                  ; component           # 🦳 E11.0 white hair
1F9B2                                                  ; component           # 🦲 E11.0 bald
*/

const directory = path.dirname(fileURLToPath(import.meta.url));
//const dataDirectory = path.join(directory, '../components/character/data');
const dataDirectory = directory;
const lines = readFileSync(path.join(dataDirectory, 'emoji-test.txt'), 'utf8').split(/\r?\n/);
const emojis = {};
const bases = {};
const variants = [];
const skinTones = new Set(['1F3FB', '1F3FC', '1F3FD', '1F3FE', '1F3FF']);
const hairStyles = new Set(['1F9B0', '1F9B1', '1F9B2', '1F9B3']);
const emojisToExclude = [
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
];
let group;

for (const line of lines) {
	if (line.startsWith('# group: ')) {
		group = line.slice('# group: '.length);
		continue;
	}

	const match = line.match(/^([0-9A-F]+(?: [0-9A-F]+)*)\s*;\s*fully-qualified\s*#\s+\S+\s+E\d+\.\d+\s+(.+)$/);
	if (!match) continue;

	const codePoints = match[1].split(' ');
	if (emojisToExclude.includes(match[1])) continue;
	const skinTone = codePoints.some(codePoint => skinTones.has(codePoint));
	const hairStyle = codePoints.some(codePoint => hairStyles.has(codePoint));
	const normalized = codePoints.filter((codePoint, index) =>
		codePoint !== 'FE0F' && !skinTones.has(codePoint) && !hairStyles.has(codePoint)
		&& !(codePoint === '200D' && hairStyles.has(codePoints[index + 1]))
	).join(' ');
	if (skinTone || hairStyle) {
		variants.push({ group, normalized, desc: match[2], skinTone, hairStyle });
		continue;
	}

	if (!emojis[group]) emojis[group] = {};
	if (!bases[group]) bases[group] = new Map();
	const emoji = { desc: match[2], skinTone: 0, hairStyle: 0 };
	emojis[group][String.fromCodePoint(...codePoints.map(codePoint => parseInt(codePoint, 16)))] = emoji;
	bases[group].set(normalized, emoji);
}

for (const variant of variants) {
	const [name, modifiers] = variant.desc.split(': ');
	const remainingModifiers = (modifiers || '').split(', ').filter(modifier =>
		!/^(?:light|medium-light|medium|medium-dark|dark) skin tone$/.test(modifier)
		&& !(variant.hairStyle && /^(?:red hair|curly hair|white hair|bald)$/.test(modifier))
	);
	const baseName = remainingModifiers.length ? `${name}: ${remainingModifiers.join(', ')}` : name;
	const groupEmojis = Object.values(emojis[variant.group]);
	const base = bases[variant.group].get(variant.normalized)
		|| groupEmojis.find(emoji => emoji.desc === baseName)
		|| groupEmojis.find(emoji => emoji.desc === name);
	if (!base) continue;
	if (variant.skinTone) base.skinTone = 1;
	if (variant.hairStyle) base.hairStyle = 1;
}

const quote = value => `'${JSON.stringify(value).slice(1, -1).replace(/\\"/g, '"').replace(/'/g, "\\'")}'`;
const groupNames = {
	'Activities': 'activities',
	'Animals & Nature': 'animalsAndNature',
	'Flags': 'flags',
	'Food & Drink': 'foodAndDrink',
	'Objects': 'objects',
	'People & Body': 'peopleAndBody',
	'Travel & Places': 'travelAndPlaces',
	'Smileys & Emotion': 'smileysAndEmotion',
	'Symbols': 'symbols'
};
const entries = Object.entries(emojis).map(([groupName, groupEmojis]) => {
	// including desc
	const groupEntries = Object.entries(groupEmojis).map(([emoji, { desc, skinTone, hairStyle }]) =>
		`\t\t${quote(emoji)}: { desc: ${quote(desc)}${skinTone ? ', skinTone: 1' : ''}${hairStyle ? ', hairStyle: 1' : ''} }`
	).join(',\n');

	// not including desc
	//const groupEntries = Object.entries(groupEmojis).map(([emoji, { skinTone, hairStyle }]) =>
	//	`\t\t${quote(emoji)}: {${skinTone ? ' skinTone: 1' : ''}${skinTone && hairStyle ? ',' : ''}${hairStyle ? ' hairStyle: 1' : ''} }`
	//).join(',\n');
	return `\t${quote(groupNames[groupName])}: {\n${groupEntries}\n\t}`;
}).join(',\n');

//writeFileSync(path.join(directory, '../components/emoji/emojis.js'), `// auto-generated\nexport const emojis = {\n${entries}\n};\n`);
writeFileSync(path.join(directory, 'emojis.js'), `// auto-generated\nexport const emojis = {\n${entries}\n};\n`);

