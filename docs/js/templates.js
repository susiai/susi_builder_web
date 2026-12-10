"use strict";

(async () => {
	const form = document.getElementById('template-form');
	const name = document.getElementById('template-name');
	const defaultAppName = name.defaultValue;
	const purpose = document.getElementById('template-purpose');
	const starterPicker = document.getElementById('template-starter-picker');
	const starterSelection = document.getElementById('template-starter-selection');
	const starterMenu = document.getElementById('template-starter-menu');
	const layout = form.elements.layout;
	const status = document.getElementById('template-status');
	const create = document.getElementById('template-create');
	const previewStatus = document.getElementById('template-preview-status');
	const frame = document.getElementById('template-preview');
	const shell = document.getElementById('template-frame-shell');
	const phoneButton = document.getElementById('template-phone');
	pageSettings.rememberDisclosure(document.getElementById('template-files'), 'templates', 'filesOpen');
	const narrow = matchMedia('(max-width: 43rem)');
	const libraryOptions = document.getElementById('template-library-options');
	const independentLibraries = document.querySelector('#template-independent-libraries > div');
	const chartChoices = ['plotly', 'uplot'];
	const chatLibraries = ['chat-workbench', 'chat'];
	const dataSource = document.getElementById('template-data-source');
	const dataSelect = document.getElementById('template-dataset');
	const dataFile = document.getElementById('template-data-file');
	const dataStatus = document.getElementById('template-data-status');
	const journal = globalThis.questJournal;
	let vfs;
	let preview, previewEnabled = false;
	let previewTimer;
	let previewRequest = 0;
	let creating = false;
	let phoneOverride;
	let selectionChanged = false;
	let includedChat;
	let gameDraft, notesDraft, notebookText, kanbanText, editToken;
	let editRevision = 0;
	let dataset, localDataset, preferredDataset;
	let datasetKey = '', sourceRequest = 0, readingData = false, listingTables = false;
	const size = bytes => bytes < 1024 * 1024 ? `${Math.ceil(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

	for (const block of templateCatalog.blocks) {
		const label = document.createElement('label');
		const input = document.createElement('input');
		input.type = 'checkbox'; input.name = 'block'; input.value = block.id;
		const text = document.createElement('span');
		text.textContent = block.name;
		if (block.summary) {
			const summary = document.createElement('small');
			summary.textContent = block.summary; text.append(summary);
		}
		label.append(input, text);
		const group = { games: 'game', data: 'data' }[block.category] || 'content';
		document.getElementById('template-' + group + '-blocks').append(label);
	}
	function libraryOption(library, type, group) {
		const label = document.createElement('label');
		const input = document.createElement('input');
		input.type = type; input.name = group; input.value = library.id;
		const text = document.createElement('span');
		const title = document.createElement('strong');
		title.textContent = library.version ? `${library.name} ${library.version}` : library.name;
		text.append(title);
		if (library.summary) {
			const summary = document.createElement('small');
			const bytes = templateEngine.libraryPackages([library.id]).reduce((total, item) => total + item.bytes, 0);
			summary.textContent = `${library.summary} · ${size(bytes)}`;
			text.append(summary);
		}
		label.append(input, text);
		return label;
	}
	const chartGroup = document.createElement('fieldset');
	const chartLegend = document.createElement('legend');
	chartLegend.textContent = 'Chart library';
	chartGroup.append(chartLegend, libraryOption({ id: 'none', name: 'No chart library' }, 'radio', 'chart'));
	for (const id of chartChoices) {
		const library = templateCatalog.libraries.find(item => item.id === id);
		chartGroup.append(libraryOption(library, 'radio', 'chart'));
	}
	libraryOptions.insertBefore(chartGroup, independentLibraries.parentElement);
	for (const library of templateCatalog.libraries) {
		if (!chartChoices.includes(library.id) && !chatLibraries.includes(library.id)) {
			independentLibraries.append(libraryOption(library, 'checkbox', 'library'));
		}
	}
	const chart = form.elements.chart;
	const selectedLibraries = () => [includedChat, chart.value, ...Array.from(independentLibraries.querySelectorAll('input:checked'), input => input.value)]
		.filter(id => id && id !== 'none');
	const selectedBlocks = () => [...form.querySelectorAll('[name="block"]:checked')].map(input => input.value);
	const libraryPreferences = () => ({
		libraries: selectedLibraries().filter(id => id !== chart.value), librarySelectionVersion: 2
	});

	function selectLibraries(ids) {
		chart.value = chartChoices.findLast(id => ids.includes(id)) || 'none';
		for (const input of independentLibraries.querySelectorAll('input')) input.checked = ids.includes(input.value);
	}

	function options(forPreview = false) {
		return {
			name: name.value.trim() || (forPreview ? 'Your next website' : ''),
			design: form.querySelector('[name="design"]:checked').value,
			purpose: purpose.value, layout: layout.value,
			gameData: gameDraft, playtestNotes: notesDraft, notebookText, kanbanText, dataset,
			blocks: selectedBlocks(),
			libraries: selectedLibraries()
		};
	}

	function showSelection() {
		const selected = options(true);
		const packages = templateEngine.projectPackages(selected);
		const showData = packages.includes(templateCatalog.dataAssets);
		if (showData && dataSource.hidden) listTables();
		dataSource.hidden = !showData;
		create.disabled = !vfs || creating || (showData && readingData);
		document.getElementById('template-game-help').hidden =
			!selected.blocks.some(id => ['level-editor', 'sprite-editor', 'playtest'].includes(id));
		document.getElementById('template-notebook-help').hidden = !selected.blocks.includes('project-notebook');
		document.getElementById('template-kanban-help').hidden = !selected.blocks.includes('kanban-board');
		document.getElementById('template-design-help').textContent = templateCatalog.designs.find(item => item.id === selected.design).summary;
		document.getElementById('template-block-summary').textContent = `${selected.blocks.length} selected`;
		const optionalLibraries = selected.libraries.length - Number(Boolean(includedChat));
		document.getElementById('template-library-summary').textContent = `${optionalLibraries} optional · ` +
			size(packages.reduce((bytes, item) => bytes + item.bytes, 0)) + ' total assets';
		document.getElementById('template-layout-summary').textContent = templateCatalog.layouts.find(item => item.id === layout.value).name;
	}

	async function listTables() {
		if (!vfs || listingTables) return;
		listingTables = true;
		try {
			const paths = (await vfs.ls('/')).filter(tableFileFormat).sort().map(path => '/' + path);
			const current = dataSelect.value;
			// A selected file remains a usable snapshot even if another tab moves it.
			if (datasetKey.startsWith('/') && !paths.includes(datasetKey)) paths.push(datasetKey);
			const group = dataSelect.querySelector('optgroup');
			group.replaceChildren(...paths.map(path => new Option(path, path)));
			dataSelect.value = current;
			if (!dataSource.hidden && !datasetKey && !readingData && paths.includes(preferredDataset)) {
				dataSelect.value = preferredDataset;
				await selectDataset(undefined, false);
			}
		} catch (error) {
			dataStatus.textContent = 'Unable to list workspace tables. ' + (error.message || error);
		} finally { listingTables = false; }
	}
	dataSelect.addEventListener('focus', listTables);
	document.getElementById('template-choose-data').addEventListener('click', () => dataFile.click());

	async function selectDataset(file, remember = true) {
		const request = ++sourceRequest;
		const key = file ? 'local' : dataSelect.value;
		readingData = true;
		updateCreateStatus();
		dataStatus.removeAttribute('data-error');
		dataStatus.textContent = 'Reading table…';
		try {
			let next;
			if (key === 'local' && !file) next = localDataset;
			else if (key) {
				const name = file ? file.name : key.split('/').at(-1);
				const format = tableFileFormat(name);
				const [buffer] = await Promise.all([
					file ? file.arrayBuffer() : vfs.fileSystem.readBytes(key),
					loadBuilderScripts('vendor/lossless-json-4.3.3.min.js', 'table-formats.js')
				]);
				if (request !== sourceRequest) return;
				const sheet = await tableFormats.read(format, buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer));
				if (request !== sourceRequest) return;
				const columns = sheet.columns.map(column => column.name);
				next = { name, columns, rows: sheet.rows.map(row => columns.map((_, i) =>
					row[i] == null ? null : tableFormats.textValue(row[i]))) };
			}
			dataset = next;
			datasetKey = key;
			if (file) {
				localDataset = next;
				dataSelect.querySelector('option[value="local"]')?.remove();
				dataSelect.add(new Option(file.name, 'local'), dataSelect.querySelector('optgroup'));
			}
			dataSelect.value = key;
			if (remember) {
				preferredDataset = key.startsWith('/') ? key : null;
				pageSettings.save('templates', { dataset: preferredDataset });
			}
			const source = dataset || templateCatalog.dataAssets.defaults;
			dataStatus.textContent = source.name + ' · ' + source.rows.length.toLocaleString('en') +
				(source.rows.length === 1 ? ' record · ' : ' records · ') + source.columns.length + (source.columns.length === 1 ? ' column' : ' columns');
			if (!dataSource.hidden) refreshPreview();
		} catch (error) {
			if (request !== sourceRequest) return;
			dataSelect.value = datasetKey;
			dataStatus.textContent = (error.message || String(error)) + ' Current dataset: ' + (dataset || templateCatalog.dataAssets.defaults).name + '.';
			dataStatus.setAttribute('data-error', '');
		} finally {
			if (request === sourceRequest) {
				readingData = false;
				if (!dataSource.hidden) updateCreateStatus();
			}
		}
	}

	function recommend() {
		const selected = templateCatalog.purposes.find(item => item.id === purpose.value);
		if (name.value === name.defaultValue) {
			name.defaultValue = selected.appName || defaultAppName;
			name.value = name.defaultValue;
		}
		layout.value = selected.layout;
		includedChat = chatLibraries.find(id => selected.libraries.includes(id));
		selectLibraries([...selected.libraries, selected.chart]);
		for (const input of form.querySelectorAll('[name="block"]')) input.checked = selected.blocks.includes(input.value);
		document.getElementById('template-purpose-help').textContent = selected.summary;
		starterSelection.textContent = selected.name;
		for (const choice of starterMenu.querySelectorAll('[data-starter]')) {
			choice.setAttribute('aria-current', String(choice.dataset.starter === selected.id));
		}
		showSelection();
	}

	function clearPreview() {
		editToken = undefined;
		preview?.dispose();
		preview = undefined;
		document.getElementById('template-file-list').textContent = '';
		document.querySelector('#template-files summary').textContent = 'App files';
	}

	// Installed only in the Templates preview. Standalone projects export their edits to local files.
	function shareDesignEdits(token) {
		const send = (key, value) => parent.postMessage({ templateEdit: token, key, value }, '*');
		document.addEventListener('game-data-change', () => send('gameData', gameData));
		document.getElementById('playtest-notes')?.addEventListener('input', event => send('notes', event.target.value));
	}

	window.addEventListener('message', event => {
		const edit = event.data;
		if (!editToken || event.source !== frame.contentWindow || edit?.templateEdit !== editToken) return;
		if (edit.key === 'gameData') {
			try { gameDraft = templateEngine.gameData(edit.value); } catch { return; }
		} else if (edit.key === 'notes' && typeof edit.value === 'string' && edit.value.length <= 16000) {
			notesDraft = edit.value;
		} else return;
		editRevision++;
	});

	async function refreshPreview() {
		if (!previewEnabled) return;
		clearTimeout(previewTimer);
		const request = ++previewRequest;
		previewStatus.removeAttribute('data-error');
		previewStatus.textContent = 'Preparing preview…';
		try {
			const revision = editRevision;
			const [project] = await Promise.all([templateEngine.build(options(true)), loadBuilderScript('vfs-preview.js')]);
			if (request !== previewRequest) return;
			if (project.settings.libraries.some(id => id === 'chat' || id === 'chat-workbench')) {
				for (const entry of project.entries) {
					if (['index.html', 'config.html', 'tools.html', 'agent-chat.html', 'agent-chat-config.html', 'agent-tools.html'].includes(entry.path)) {
						entry.value = entry.value.replace('<body ', '<body data-chat-demo ');
					}
				}
			}
			const editable = project.settings.blocks.some(id => ['level-editor', 'sprite-editor', 'playtest'].includes(id));
			const token = editable ? request : undefined;
			if (editable) {
				const app = project.entries.find(entry => entry.path === 'js/app.js');
				app.value += '\n(' + shareDesignEdits.toString() + ')(' + JSON.stringify(token) + ');\n';
			}
			const snapshot = await prepareVfsPreview(project.entries);
			if (request !== previewRequest) return;
			if (editRevision !== revision) return refreshPreview();
			preview?.dispose();
			editToken = token;
			// Edits in the live preview become files in the new project.
			const drafts = new Map(project.entries.filter(entry => ['notes.md', 'kanban.json'].includes(entry.path))
				.map(({ path, value }) => [path, new File([value], path, { lastModified: 0 })]));
			function draftFile(path) {
				const file = drafts.get(path);
				if (!file) throw new Error('Choose a data file included in this template.');
				return file;
			}
			const projectFiles = drafts.size ? {
				readFile: draftFile,
				async writeFile(path, value, previous, signal) {
					const next = await new Blob([value]).text();
					signal.throwIfAborted();
					const current = draftFile(path);
					if (previous === null || (previous && previous.lastModified !== current.lastModified)) {
						throw new Error('The file changed. Reload it before saving.');
					}
					const file = new File([next], path, { lastModified: current.lastModified + 1 });
					drafts.set(path, file);
					if (path === 'notes.md') notebookText = next;
					else kanbanText = next;
					editRevision++;
					return file;
				}
			} : undefined;
			preview = createVfsPreview(frame, snapshot, {
				generatedTemplate: true,
				projectFiles,
				onNavigate: path => preview.open(path).catch(error => { if (error.name !== 'AbortError') previewStatus.textContent = error.message; }),
				onError: message => { previewStatus.textContent = message; previewStatus.setAttribute('data-error', ''); }
			});
			await preview.open();
			if (request !== previewRequest) return;
			const files = project.entries.filter(entry => !entry.path.endsWith('/')).map(entry => entry.path).sort();
			document.getElementById('template-file-list').textContent = files.join('\n');
			document.querySelector('#template-files summary').textContent = `App files (${files.length})`;
			previewStatus.textContent = `${templateCatalog.designs.find(item => item.id === project.settings.design).name} · ` +
				templateCatalog.purposes.find(item => item.id === project.settings.purpose).name + ' · Preview ready';
		} catch (error) {
			if (request !== previewRequest || error.name === 'AbortError') return;
			clearPreview();
			previewStatus.textContent = error.message || 'Unable to prepare this preview.';
			previewStatus.setAttribute('data-error', '');
		}
	}

	form.addEventListener('change', event => {
		if (event.target === dataSelect) { selectDataset(); return; }
		if (event.target === dataFile) {
			const file = dataFile.files[0]; dataFile.value = '';
			if (file) selectDataset(file);
			return;
		}
		if (event.target !== name) selectionChanged = true;
		if (event.target === purpose) recommend();
		else showSelection();
		const control = event.target;
		if (control === purpose) {
			pageSettings.save('templates', { purpose: purpose.value, layout: layout.value, chart: chart.value,
				blocks: selectedBlocks(), ...libraryPreferences() });
		} else if (control.name === 'block') {
			pageSettings.save('templates', { blocks: selectedBlocks() });
		} else if (['design', 'layout', 'chart'].includes(control.name)) {
			pageSettings.save('templates', { [control.name]: control.value });
		} else if (libraryOptions.contains(control)) {
			pageSettings.save('templates', libraryPreferences());
		}
		if (previewEnabled) {
			clearTimeout(previewTimer);
			previewTimer = setTimeout(refreshPreview, 350);
		}
	});
	function chooseStarter(id) {
		if (purpose.value === id) return;
		purpose.value = id;
		purpose.dispatchEvent(new Event('input', { bubbles: true }));
		purpose.dispatchEvent(new Event('change', { bubbles: true }));
	}

	if (typeof starterMenu.showPopover === 'function') {
		purpose.hidden = true;
		starterPicker.hidden = false;
		document.getElementById('template-starter-label').htmlFor = starterPicker.id;
		starterMenu.addEventListener('toggle', event => {
			if (event.newState !== 'open') return;
			const maker = journal?.makerTemplate?.();
			const firstChoice = maker?.restore === false ? '[data-starter="landing"]' : '[aria-current="true"]';
			starterMenu.querySelector(firstChoice)?.focus();
		});
		starterMenu.addEventListener('click', event => {
			const choice = event.target.closest('[data-starter]');
			if (!choice || creating) return;
			chooseStarter(choice.dataset.starter);
			starterMenu.hidePopover();
			starterPicker.focus({ preventScroll: true });
		});
		starterMenu.addEventListener('keydown', event => {
			const current = event.target.closest('[data-starter]');
			if (!current || event.altKey || event.ctrlKey || event.metaKey) return;
			const choices = [...starterMenu.querySelectorAll('[data-starter]')];
			const index = choices.indexOf(current);
			const offset = { ArrowUp: -1, ArrowDown: 1 }[event.key];
			let next;
			if (offset) next = choices[(index + offset + choices.length) % choices.length];
			else if (event.key === 'Home') next = choices[0];
			else if (event.key === 'End') next = choices.at(-1);
			else if (/^[\p{L}\p{N}]$/u.test(event.key)) {
				const letter = event.key.toLowerCase();
				const ordered = [...choices.slice(index + 1), ...choices.slice(0, index + 1)];
				next = ordered.find(choice => choice.querySelector('strong').textContent.toLowerCase().startsWith(letter));
			}
			if (!next) return;
			event.preventDefault();
			next.focus();
		});
		starterPicker.addEventListener('keydown', event => {
			if (!['ArrowDown', 'ArrowUp', 'F4'].includes(event.key) || event.ctrlKey || event.metaKey) return;
			event.preventDefault();
			starterMenu.showPopover({ source: starterPicker });
		});
	}

	function startPreview() {
		previewObserver.disconnect();
		previewEnabled = true;
		refreshPreview();
	}
	const previewObserver = new IntersectionObserver(entries => {
		if (entries.some(entry => entry.isIntersecting)) startPreview();
	});
	document.getElementById('template-refresh').addEventListener('click', startPreview);
	function sizePreview() {
		const phone = phoneOverride ?? narrow.matches;
		phoneButton.setAttribute('aria-pressed', String(phone));
		const style = getComputedStyle(shell);
		const left = parseFloat(style.paddingLeft);
		const top = parseFloat(style.paddingTop);
		const available = shell.clientWidth - left - parseFloat(style.paddingRight);
		if (available <= 0) return;
		const width = phone ? 375 : 1100;
		const scale = Math.min(1, available / width);
		frame.style.width = `${width}px`;
		frame.style.height = `${(shell.clientHeight - top - parseFloat(style.paddingBottom)) / scale}px`;
		frame.style.transform = `scale(${scale})`;
		frame.style.left = `${left + (available - width * scale) / 2}px`;
		frame.style.top = `${top}px`;
	}
	function restoreMakerDraft() {
		const draft = journal?.makerTemplate?.();
		if (!draft?.restore) return;
		// A resumed tutorial takes its starter and draft from the quest, even
		// when the last ordinary Create App visit used a different starter.
		if (purpose.value !== 'landing') {
			purpose.value = 'landing';
			recommend();
		}
		if (draft.appName) name.value = draft.appName;
		const design = Array.from(form.querySelectorAll('[name="design"]')).find(input => input.value === draft.design);
		if (design) design.checked = true;
		if (draft.phoneSeen) {
			phoneOverride = true;
			sizePreview();
		}
		showSelection();
		refreshPreview();
	}
	new ResizeObserver(sizePreview).observe(shell);
	narrow.addEventListener('change', sizePreview);
	phoneButton.addEventListener('click', () => {
		phoneOverride = phoneButton.getAttribute('aria-pressed') !== 'true';
		pageSettings.save('templates', { phoneView: phoneOverride });
		sizePreview();
	});
	form.addEventListener('submit', async event => {
		event.preventDefault();
		if (creating || !vfs || (readingData && !dataSource.hidden)) return;
		const selected = options();
		const phonePreview = phoneButton.getAttribute('aria-pressed') === 'true';
		const maker = journal?.makerTemplate?.();
		if (maker && (selected.purpose !== 'landing' || (!maker.phoneSeen && !phonePreview))) {
			status.textContent = selected.purpose !== 'landing'
				? 'Choose the Landing page starter for Hello, Maker Night. Pause the quest to create a different app.'
				: 'Try Phone view before saving your Hello, Maker Night landing page.';
			status.setAttribute('data-error', '');
			return;
		}
		const attempt = journal?.captureAttempt?.();
		creating = true;
		for (const control of form.querySelectorAll('input, select, button')) control.disabled = true;
		status.textContent = 'Creating your app…';
		status.removeAttribute('data-error');
		try {
			const project = await templateEngine.create(vfs, selected);
			const { purpose, blocks, libraries } = project.settings;
			await journal?.reportAttempt(attempt, 'created', { project: project.path, purpose, blocks, libraries, phonePreview });
			await pageSettings.save('chat', { project: project.path });
			document.getElementById('template-created-path').textContent = project.path;
			const play = createProjectPreviewLink(project.path);
			play.textContent = 'View app ↗';
			play.removeAttribute('aria-label');
			const studio = document.createElement('a');
			studio.href = 'app_build_codestudio.html?' + new URLSearchParams({ file: project.path + 'index.html' });
			studio.textContent = 'Open Code Studio';
			const chat = document.createElement('a'); chat.href = 'app_build_codingagent.html?' + new URLSearchParams({ project: project.path });
			chat.id = 'template-continue-chat';
			chat.textContent = 'Edit with Coding Agent';
			document.getElementById('template-created-links').replaceChildren(chat, play, studio);
			const created = document.getElementById('template-created');
			created.hidden = false;
			status.textContent = '';
			created.scrollIntoView({ block: 'nearest' });
			(maker ? play : chat).focus({ preventScroll: true });
		} catch (error) {
			status.textContent = error.message || 'Unable to create the app.';
			status.setAttribute('data-error', '');
		} finally {
			creating = false;
			for (const control of form.querySelectorAll('input, select, button')) control.disabled = false;
		}
	});
	window.addEventListener('pagehide', () => { clearTimeout(previewTimer); preview?.dispose(); });
	function updateCreateStatus() {
		create.disabled = !vfs || creating || (readingData && !dataSource.hidden);
		if (vfs) {
			status.textContent = readingData && !dataSource.hidden ? 'Reading table…' : '';
			status.removeAttribute('data-error');
		}
	}
	recommend();
	try {
		const settings = await pageSettings.read('templates');
		const selected = (select, value) => [...select.options].some(option => option.value === value);
		if (!selectionChanged && Object.keys(settings).length) {
			if (selected(purpose, settings.purpose)) purpose.value = settings.purpose;
			const libraryIds = Array.isArray(settings.libraries) ? settings.libraries : null;
			const savedChat = libraryIds && chatLibraries.find(id => libraryIds.includes(id));
			if (purpose.value === 'chat' && savedChat === 'chat-workbench') purpose.value = 'chat-workbench';
			recommend();
			for (const radio of form.querySelectorAll('[name="design"]')) {
				if (radio.value === settings.design) radio.checked = true;
			}
			if ([...layout].some(radio => radio.value === settings.layout)) layout.value = settings.layout;
			// Keep chat in an already saved custom starter until the user chooses another starter.
			includedChat ??= savedChat;
			if (Array.isArray(libraryIds)) selectLibraries([...libraryIds, chart.value]);
			if ([...chart].some(radio => radio.value === settings.chart)) chart.value = settings.chart;
			if (Array.isArray(settings.blocks)) {
				for (const input of form.querySelectorAll('[name="block"]')) input.checked = settings.blocks.includes(input.value);
			}
			showSelection();
			refreshPreview();
		}
		if (phoneOverride === undefined && typeof settings.phoneView === 'boolean') {
			phoneOverride = settings.phoneView; sizePreview();
		}
		if (preferredDataset === undefined && !readingData && typeof settings.dataset === 'string' &&
			settings.dataset.startsWith('/')) preferredDataset = settings.dataset;
		await journal?.ready;
		restoreMakerDraft();
		previewObserver.observe(shell);
		vfs = await window.vfsReady;
		if (!dataSource.hidden) await listTables();
		updateCreateStatus();
	} catch (error) {
		status.textContent = error.message || 'Unable to open the workspace.';
		status.setAttribute('data-error', '');
	}
})();
