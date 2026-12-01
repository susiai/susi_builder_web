import { readFile, writeFile } from 'node:fs/promises';
import '../docs/templates/catalog.js';

const { designs, purposes, layouts, libraries, blocks, chatSupportLibraries, chatCoreAssets, chatModelAssets } = globalThis.templateCatalog;
const page = new URL('../docs/template.html', import.meta.url);
const original = await readFile(page, 'utf8');
const license = await readFile(new URL('../LICENSE', import.meta.url), 'utf8');
const publishedLicense = new URL('../docs/templates/susi-MIT.txt', import.meta.url);
const currentLicense = await readFile(publishedLicense, 'utf8').catch(error => {
	if (error.code !== 'ENOENT') throw error;
});

function escapeHTML(value) {
	return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}

function replaceBlock(html, label, lines) {
	const marker = `<!-- Generated template ${label} -->`;
	const parts = html.split(marker);
	if (parts.length !== 3) throw new Error(`Expected two markers for generated template ${label}.`);
	const [before, , after] = parts;
	const indent = before.slice(before.lastIndexOf('\n') + 1);
	return before + marker + '\n' + lines.map(line => indent + line).join('\n') + '\n' + indent + marker + after;
}

const designChoices = designs.flatMap(({ id, name, summary }) => [
	`<label class="template-design" data-design="${escapeHTML(id)}">`,
	`\t<input type="radio" name="design" value="${escapeHTML(id)}"${id === 'webstation' ? ' checked' : ''} />`,
	`\t<strong>${escapeHTML(name)}</strong>`,
	`\t<small>${escapeHTML(summary)}</small>`,
	'</label>'
]);
const purposeChoices = purposes.map(({ id, name }) =>
	`<option value="${escapeHTML(id)}"${id === 'chat' ? ' selected' : ''}>${escapeHTML(name)}</option>`);
const layoutChoices = layouts.flatMap(({ id, name, summary }) => [
	'<label class="template-layout-option">',
	`\t<input type="radio" name="layout" value="${escapeHTML(id)}" aria-labelledby="template-layout-${escapeHTML(id)}-name" aria-describedby="template-layout-${escapeHTML(id)}-help"${id === 'flow' ? ' checked' : ''} />`,
	`\t<span id="template-layout-${escapeHTML(id)}-name">${escapeHTML(name)}</span>`,
	`\t<small id="template-layout-${escapeHTML(id)}-help">${escapeHTML(summary)}</small>`,
	'</label>'
]);
const chatRuntime = [
	['Transformers.js', chatModelAssets, /\/transformers-([\d.]+)\.browser\.js$/],
	['markdown-it', chatCoreAssets, /\/markdown-it-([\d.]+)\.min\.js$/],
	['Highlight.js', chatCoreAssets, /\/highlight-([\d.]+)\.min\.js$/],
	['Mermaid', chatCoreAssets, /\/mermaid-([\d.]+)\.min\.js$/]
].map(([name, asset, versionPattern]) => {
	const version = asset.files.map(({ path }) => versionPattern.exec(path)).find(Boolean)?.[1];
	if (!version) throw new Error(`Missing template runtime version for ${name}.`);
	return `${name} ${version}`;
});

function starterStack(purpose) {
	const ids = new Set([...purpose.libraries, purpose.chart]);
	const chat = ids.has('chat') || ids.has('chat-workbench');
	if (chat) for (const id of chatSupportLibraries) ids.add(id);
	const stack = libraries.filter(({ id }) => ids.has(id)).map(({ name, version }) => `${name} ${version}`);
	if (chat) stack.push(...chatRuntime);
	if (!stack.length) stack.push('HTML, CSS & vanilla JS');
	stack.push(...blocks.filter(({ id }) => purpose.blocks.includes(id)).map(({ name }) => name));
	return stack.join(' · ');
}

const pickerEntries = purposes.flatMap(purpose => [
	'<li>',
	`\t<button type="button" class="template-starter-option" data-starter="${escapeHTML(purpose.id)}" aria-labelledby="starter-name-${escapeHTML(purpose.id)}"`,
	`\t\taria-describedby="starter-example-${escapeHTML(purpose.id)} starter-stack-${escapeHTML(purpose.id)}">`,
	`\t\t<strong id="starter-name-${escapeHTML(purpose.id)}">${escapeHTML(purpose.name)}</strong>`,
	`\t\t<span id="starter-example-${escapeHTML(purpose.id)}">${escapeHTML(purpose.example)}</span>`,
	`\t\t<small id="starter-stack-${escapeHTML(purpose.id)}">${escapeHTML(starterStack(purpose))}</small>`,
	'\t</button>',
	'</li>'
]);
let updated = replaceBlock(original, 'designs', designChoices);
updated = replaceBlock(updated, 'purposes', purposeChoices);
updated = replaceBlock(updated, 'layouts', layoutChoices);
updated = replaceBlock(updated, 'picker', pickerEntries);

if (process.argv.includes('--check')) {
	if (updated !== original || license !== currentLicense) {
		console.error('Run node tools/sync-template-catalog.mjs to refresh the template catalog and published license.');
		process.exitCode = 1;
	}
} else {
	if (updated !== original) await writeFile(page, updated, 'utf8');
	if (license !== currentLicense) await writeFile(publishedLicense, license, 'utf8');
}
