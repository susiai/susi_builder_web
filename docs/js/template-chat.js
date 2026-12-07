(globalThis.document?.currentScript?.susiSource || (run => run.call(globalThis)))(function () { /* susi source */
"use strict";

(() => {
	const demo = document.body.hasAttribute('data-chat-demo');
	const configPanel = document.getElementById('chat-model-settings');
	const toolsPanel = document.getElementById('agent-tools-form');
	const get = id => document.getElementById(id);
	const appId = document.body.dataset.appId;

	async function openBasicChat() {
		const projectFiles = window.susi?.files;
		const settingsPath = 'chat-settings.json';
		const bridge = window.susi?.workspace;
		const keyStore = llmClient.createSessionKeyStore(appId ?? new URL('./', document.baseURI).pathname);
		const apiKey = bridge ? (host, value) => value === undefined
			? bridge('readApiKey', [host]) : bridge('writeApiKey', [host, value]) : keyStore;
		let storage, path;
		if (projectFiles) {
			async function readFile(path) {
				try { return await projectFiles.readFile(path); }
				catch (error) { if (error.code !== 'ENOENT') throw error; return null; }
			}
			// Adapt the preview's versioned file API to the same settings store used by standalone apps.
			storage = {
				async getasync(path) {
					const file = await readFile(path);
					if (!file) throw 'Key not found';
					return file.text();
				},
				async update(path, updater) {
					// The preview bridge uses conditional writes. Reapply the edit to newer settings on conflict.
					for (let attempt = 1; ; attempt++) {
						const file = await readFile(path);
						const source = await file?.text();
						const value = updater(source);
						if (value === source) return value;
						try {
							await projectFiles.writeFile(path, value, { ifUnchanged: file });
							return value;
						} catch (error) {
							if (attempt === 8 || !["EEXIST", "ESTALE"].includes(error.code)) throw error;
						}
					}
				}
			};
			path = settingsPath;
		} else {
			storage = await window.vfsReady;
			if (!/^\w[\w-]*$/.test(appId ?? '') || !storage) throw new Error('The app could not open its shared file storage.');
			path = '/.webstation/apps/' + appId + '/' + settingsPath;
		}
		const settingsStore = new WorkspaceConfigStore(storage, path);
		await seedChatToolSettings(settingsStore, 'chat');
		const { read, write } = llmClient.createConfigStore(storage, path);
		return { readConfig: read, writeConfig: write, apiKey, settingsStore };
	}

	async function configureTools() {
		const workbench = document.body.hasAttribute('data-chat-workspace');
		let store;
		if (!demo) {
			store = workbench
				? new WorkspaceConfigStore(await susiChatApp.open(appId).ready) : (await openBasicChat()).settingsStore;
		}
		mountToolSettings({ store, demo, profileId: document.body.dataset.toolProfile, toolScope: workbench ? undefined : 'basic' });
	}

	async function configure() {
		const workbench = document.body.hasAttribute('data-chat-workspace');
		const workspace = demo ? {} : workbench ? susiChatApp.open(appId) : await openBasicChat();
		const promptForm = document.querySelector('[data-agent-form]');
		let library;
		if (demo) promptForm.elements.systemPrompt.value = defaultAgentDefinitions.chat.systemPrompt;
		else {
			const store = workbench ? new WorkspaceConfigStore(await workspace.ready) : workspace.settingsStore;
			library = await AgentDefinitions.open(store);
			await mountAgentDefinitionForm(promptForm, library);
		}
		await mountChatModelSettings(configPanel, {
			demo, readDefinition: name => library.read(name), readConfig: workspace.readConfig, writeConfig: workspace.writeConfig,
			readKey: workspace.apiKey, writeKey: workspace.apiKey
		});
	}

	function report(status, message, error = false) {
		status.textContent = message;
		status.classList.toggle('project-error', error);
	}

	async function chat() {
		const form = get('chat-form'), log = get('chat-log'), input = get('chat-message');
		const send = get('chat-send'), stop = get('chat-stop'), reset = get('chat-new'), status = get('chat-status');
		const modelStatus = get('chat-model-status');
		const updateDownloadHelp = bindChatDownloadHelp(status);
		const workspace = demo ? undefined : await openBasicChat();
		const client = llmClient.create({ readApiKey: workspace?.apiKey });
		const settings = await workspace?.readConfig();
		const selectedModel = settings && client.selectModel(settings);
		const inference = selectedModel?.options;
		const usesKey = Boolean(inference && inference.provider !== 'browser');
		const toolFree = llmClient.requiresToolFreeChat(settings);
		const key = get('chat-api-key');
		get('chat-auth').hidden = !usesKey;
		if (demo) report(modelStatus, 'Template preview · sample replies');
		else {
			const preparation = new AbortController();
			window.addEventListener('pagehide', () => preparation.abort(), { once: true });
			const model = await selectedModel.status({ signal: preparation.signal, prepare: false });
			if (model.ready || model.pending) report(modelStatus, [model.label, model.fallbackReason,
				toolFree && 'Chat without function tools'].filter(Boolean).join(' · '));
			else {
				report(modelStatus, (model.message || 'No model active.') + ' ', true);
				const setup = document.createElement('a');
				setup.href = 'config.html';
				setup.textContent = 'Select and save a model in Configuration';
				modelStatus.append(setup, ' to start chatting.');
				return;
			}
			if (usesKey) key.value = await workspace.apiKey(settings.apihost);
		}

		let following = true;
		const followLatest = () => { if (following) log.scrollTop = log.scrollHeight; };
		log.addEventListener('scroll', () => {
			following = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
		}, { passive: true });
		const renderer = new ChatRenderer({
			container: log, status: get('chat-copy-status'), onLayoutChange: followLatest
		});
		const session = new ChatSession({
			async runReply({ turn, turns, signal, onToken, onReasoning, onRestart, onMessage }, { onPanelProgress }) {
				if (demo) {
					await onMessage({ role: 'assistant', content: '**Sample reply.** Set a model in the new app to receive real replies.' });
					return;
				}
				try {
					const apiKey = usesKey ? llmClient.validateApiKey(settings.apihost, key.value.trim()) : undefined;
					if (usesKey) await workspace.apiKey(settings.apihost, apiKey);
					const config = await workspace.settingsStore.read();
					const library = await AgentDefinitions.open(workspace.settingsStore, config);
					const history = [];
					for (const item of turns) {
						if (item === turn || item.state === 'complete') {
							history.push({ role: 'user', content: item === turn ? turn.prompt : item.requestPrompt ?? item.prompt }, ...item.messages);
						}
					}
					const messages = WorkstationToolRegistry.normalizeMessages(history);
					const events = { signal, messages, onToken, onReasoning, onRestart, onPanelProgress,
						readDefinition: name => library.read(name),
						onStatus: stage => report(status, stage),
						onProgress(state) {
							updateDownloadHelp(state);
							if (state.message) report(status, state.message);
							if (state.ready) report(modelStatus, [state.label, state.fallbackReason].filter(Boolean).join(' · '));
						}
					};
					const toolSettings = agentSettings(config);
					const registry = new WorkstationToolRegistry({ enabledTools: agentEnabledTools(agentProfiles(config).chat, toolSettings, 'basic') });
					const tools = toolFree ? [] : registry.listTools(toolSettings.toolDescriptions);
					if (tools.length) {
						await runAgent({ ...events, registry, tools, config: settings,
							client,
							maxToolCalls: toolSettings.maxToolCalls, onMessage });
						return;
					}
					const { message, finishReason } = await client.streamChat({ ...inference, apiKey, ...events,
						messages: toolFree ? llmClient.withoutFunctionCalls(messages) : messages });
					if (!message.content?.trim()) throw new Error('The model returned no text.');
					await onMessage({ role: 'assistant', content: message.content, model: message.model,
						...(message.reasoningText && { reasoningText: message.reasoningText }) }, [], finishReason);
				} catch (error) {
					if (usesKey && !signal.aborted && error instanceof TypeError) throw new Error('Could not reach the model endpoint. Check the URL and its CORS settings.', { cause: error });
					throw error;
				}
			}
		});

		function updateControls() {
			send.disabled = reset.disabled = session.running;
			reset.disabled ||= !session.turns.length;
			stop.hidden = !session.running;
			stop.disabled = !session.canStop;
		}

		function addMessage(role, content) {
			const article = document.createElement('article');
			article.dataset.role = role;
			const name = document.createElement('h3');
			name.textContent = role === 'user' ? 'You' : 'Assistant';
			article.append(name);
			if (content) {
				const body = document.createElement('p');
				body.textContent = content;
				article.append(body);
			}
			log.append(article);
			return article;
		}

		await renderer.prepare();
		updateControls();
		form.addEventListener('submit', async event => {
			event.preventDefault();
			const content = input.value.trim();
			if (!content || session.running) return;
			const turn = session.addTurn({ prompt: content });
			addMessage('user', turn.prompt);
			const assistant = addMessage('assistant');
			const panelProgress = renderer.panelProgress(assistant);
			const reasoningView = renderer.reasoning(assistant);
			const reply = renderer.stream(assistant, followLatest);
			input.value = '';
			try {
				await session.reply(turn, { onPanelProgress: panelProgress }, {
					onStart() {
						following = true;
						followLatest();
						updateControls();
						report(status, 'Waiting for a reply…');
					},
					onToken: reply.update,
					onReasoning(chunk) {
						reasoningView.append(chunk);
						followLatest();
					},
					onRestart() {
						reasoningView.replace(ConversationStore.reasoningText(turn));
						reply.restart();
					},
					onMessage(message, results) {
						panelProgress(null);
						reply.finish(message.content, message.model);
						const reasoning = ConversationStore.reasoningText(turn);
						reasoningView.replace(reasoning && results.length ? reasoning + '\n\n' : reasoning);
					},
					onInterrupted: reply.finish
				});
				if (turn.state === 'complete') report(status, turn.note || 'Reply received.');
				else {
					if (!input.value) input.value = turn.prompt;
					report(status, turn.state === 'stopped' ? 'Reply stopped.' : turn.note, turn.state === 'error');
				}
			} finally {
				panelProgress(null);
				reply.dispose();
				updateDownloadHelp();
				updateControls();
			}
		});
		stop.addEventListener('click', () => { session.stop(); updateControls(); });
		reset.addEventListener('click', () => {
			session.reset();
			log.replaceChildren();
			input.value = '';
			updateControls();
			report(status, '');
			input.focus();
		});
		window.addEventListener('pagehide', event => {
			session.stop();
			if (!event.persisted) {
				session.dispose();
				renderer.dispose();
			}
		});
	}

	(toolsPanel ? configureTools() : configPanel ? configure() : chat()).catch(error => {
		if (error?.name === 'AbortError') return;
		const status = toolsPanel ? get('agent-tools-status') : configPanel ? get('chat-model-settings-status') : get('chat-model-status');
		report(status, 'Could not load settings. ' + (error.message || error), true);
	});
})();

/* end susi source */
});
