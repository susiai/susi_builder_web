import { readFile, writeFile } from 'node:fs/promises';
import '../docs/templates/catalog.js';

const { designs, purposes } = globalThis.templateCatalog;
const page = new URL('../docs/create_app.html', import.meta.url);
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
const purposeChoices = purposes.map(({ id, name }) => `<option value="${escapeHTML(id)}">${escapeHTML(name)}</option>`);
const catalogEntries = purposes.flatMap(({ id, name, summary }) => [
	'<li>',
	`\t<h3><a href="#template-purpose" data-template-purpose="${escapeHTML(id)}">${escapeHTML(name)}</a></h3>`,
	`\t<p>${escapeHTML(summary)}</p>`,
	'</li>'
]);

let updated = replaceBlock(original, 'designs', designChoices);
updated = replaceBlock(updated, 'purposes', purposeChoices);
updated = replaceBlock(updated, 'catalog', catalogEntries);

if (process.argv.includes('--check')) {
	if (updated !== original || license !== currentLicense) {
		console.error('Run node tools/sync-template-catalog.mjs to refresh the template catalog and published license.');
		process.exitCode = 1;
	}
} else {
	if (updated !== original) await writeFile(page, updated, 'utf8');
	if (license !== currentLicense) await writeFile(publishedLicense, license, 'utf8');
}
