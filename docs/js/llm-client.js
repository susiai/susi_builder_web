(globalThis.document?.currentScript?.susiSource || (run => run.call(globalThis)))(function () { /* susi source */
"use strict";

// Shared by the main Chat page and standalone Chat projects.
globalThis.llmClient = (() => {
    function llmRequestLifetime(signal, timeoutMs = 120000) {
        if (!Number.isFinite(timeoutMs) || timeoutMs < 1 || timeoutMs > 600000) throw new Error('Invalid request timeout.');
        signal?.throwIfAborted();
        const controller = new AbortController();
        let timer;
        const abort = () => controller.abort(signal.reason);
        const touch = () => {
            clearTimeout(timer);
            timer = setTimeout(() => controller.abort(new DOMException('The model endpoint stopped responding.', 'TimeoutError')), timeoutMs);
        };
        signal?.addEventListener('abort', abort, { once: true }); touch();
        return { signal: controller.signal, touch, dispose() { clearTimeout(timer); signal?.removeEventListener('abort', abort); } };
    }

    function isRetiredEndpoint(host) {
        try { return new URL(host).hostname.replace(/\.$/, '') === 'llm.susi.ai'; }
        catch { return false; }
    }

    async function fetchModelEndpoint(baseUrl, path, options) {
        try { return await fetch(baseUrl + path, options); }
        catch (error) {
            if (!(error instanceof TypeError) || options.signal.aborted || !URL.canParse(baseUrl)) throw error;
            const { host, hostname } = new URL(baseUrl);
            const local = ['localhost', '127.0.0.1', '[::1]'].includes(hostname);
            const help = local
                ? 'Check that the server is running on this port and allows requests from this page. You can also choose Browser model in model settings.'
                : 'Check the endpoint address and confirm it allows requests from this page.';
            throw new Error(`Could not reach the model endpoint at ${host}. ${help}`, { cause: error });
        }
    }

    function llmEndpointKey(host, key) {
        if (isRetiredEndpoint(host)) throw new Error('This model endpoint has been retired. Choose a different endpoint.');
        if (key && key !== '_') {
            const url = new URL(host);
            if (url.protocol !== 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) {
                throw new Error('API keys require HTTPS, except for a local loopback endpoint.');
            }
        }
        return key;
    }

    async function readLLMJSON(response, onActivity) {
        if (!response.body) return null;
        const reader = response.body.getReader(); const decoder = new TextDecoder();
        const parts = []; let length = 0;
        try {
            while (true) {
                const { value, done } = await reader.read(); if (done) break;
                length += value.byteLength;
                if (length > 4194304) throw new Error('The model response exceeded the 4 MiB limit.');
                onActivity?.(); parts.push(decoder.decode(value, { stream: true }));
            }
            parts.push(decoder.decode()); return length ? JSON.parse(parts.join('')) : null;
        } finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
    }

    async function readOllamaPull(response, onActivity, onProgress) {
        if (!response.body) throw new Error('Ollama returned no download progress.');
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let pending = '', latest;
        function readLine(line) {
            if (line.length > 4194304) throw new Error('Ollama returned an oversized download update.');
            if (!line.trim()) return;
            const event = JSON.parse(line);
            if (event?.error) throw new Error(event.error);
            if (typeof event?.status !== 'string') throw new Error('Ollama returned an invalid download update.');
            latest = event;
            onProgress(event);
        }
        try {
            while (true) {
                const { value, done } = await reader.read();
                if (value?.byteLength) onActivity();
                const lines = (pending + decoder.decode(value, { stream: !done })).split('\n');
                pending = lines.pop();
                if (pending.length > 4194304) throw new Error('Ollama returned an oversized download update.');
                for (const line of lines) readLine(line);
                if (done) break;
            }
            readLine(pending);
            if (latest?.status !== 'success') throw new Error('Ollama stopped reporting progress before the download finished.');
            return latest;
        } finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
    }

    const DEFAULT_OLLAMA_PORT = "11434";
    const apiEnginePorts = Object.freeze({
        ollama: DEFAULT_OLLAMA_PORT, "lm-studio": "1234", "llama-cpp": "9931", vllm: "8000", jan: "1337"
    });
    const hostedApiEndpoints = Object.freeze({
        openai: "https://api.openai.com", openrouter: "https://openrouter.ai/api"
    });
    const reasoningEfforts = Object.freeze(['minimal', 'low', 'medium', 'high', 'xhigh', 'max']);
    const saveReasoning = Symbol('saveReasoning');
    const reasoningKey = (endpoint, model) => JSON.stringify([endpoint, model]);

    function modelReasoning(config) {
        const effort = config.apiReasoningByModel?.[reasoningKey(config.apihost, config.model)];
        return effort === 'none' || reasoningEfforts.includes(effort) ? effort : undefined;
    }

    function reasoningSetting(config, effort) {
        return { apiReasoningByModel: { [reasoningKey(config.apihost, config.model)]: effort } };
    }

    function requiresToolFreeChat(config) {
        return config?.chatProvider !== 'browser' && config?.apihost === hostedApiEndpoints.openai &&
            /^gpt-6\.2-sol(?:-\d{4}-\d{2}-\d{2})?$/.test(config.model);
    }

    function withoutFunctionCalls(messages) {
        const expertCallIds = new Set();
        return messages.flatMap(message => {
            for (const call of message.tool_calls ?? []) {
                if (call.function?.name === 'ask_experts') expertCallIds.add(call.id);
            }
            if (message.role === 'tool' && expertCallIds.has(message.tool_call_id)) {
                return [{ role: 'user', content: 'Results from ask_experts, which asks the idle experts my question. Read and evaluate their individual answers.\n' + message.content }];
            }
            if (message.role === 'tool' || message.role === 'function') return [];
            if (message.role !== 'assistant' || !(message.tool_calls || message.function_call)) return [message];
            return message.content ? [{ role: 'assistant', content: message.content }] : [];
        });
    }

    // Some experts accept conversation text but reject native tool messages.
    function panelTextHistory(messages) {
        return messages.map(message => {
            if (message.role === 'tool' || message.role === 'function') {
                return { role: 'user', content: 'Tool result (' + (message.tool_call_id || message.name) + ')\n' + message.content };
            }
            const calls = message.tool_calls ?? message.function_call;
            if (message.role === 'assistant' && calls) {
                return { role: 'assistant', content: [message.content, JSON.stringify(calls)].filter(Boolean).join('\n') };
            }
            return message;
        });
    }

    function withoutDisplayMetadata(messages) {
        return messages.map(message => {
            if (!Object.hasOwn(message, 'reasoningText') && !Object.hasOwn(message, 'model') && !Object.hasOwn(message, 'originalPrompt')) return message;
            const { reasoningText, model, originalPrompt, ...input } = message;
            return input;
        });
    }
    const DEFAULT_LLM_API_HOST = `http://localhost:${DEFAULT_OLLAMA_PORT}`;

    function normalizeLLMConfig(config) {
        const host = typeof config?.apihost === "string" ? config.apihost.trim() : "";
        const endpoint = host.replace(/\/+$/, "").replace(/([^/])\/v1$/, "$1") || DEFAULT_LLM_API_HOST;
        const url = new URL(endpoint);
        if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
            throw new Error('Use an HTTP or HTTPS API endpoint without embedded credentials, a query, or a fragment.');
        }
        if (config?.requestTimeoutMs !== undefined && (!Number.isInteger(config.requestTimeoutMs) ||
            config.requestTimeoutMs < 10000 || config.requestTimeoutMs > 600000)) throw new Error('Request timeout must be 10–600 seconds.');
        const provider = config?.chatProvider;
        if (provider !== undefined && provider !== 'api' && provider !== 'browser') {
            throw new Error('Choose API endpoint or Browser model for chat inference.');
        }
        return {
            // The client adds /v1 when it builds the model and chat URLs.
            apihost: endpoint,
            model: typeof config?.model === "string" ? config.model : "",
            ...(Number.isSafeInteger(config?.chatDefaultModelVersion) && config.chatDefaultModelVersion >= 0
                ? { chatDefaultModelVersion: config.chatDefaultModelVersion } : {}),
            // Older configs leave the reasoning setting to the API.
            thinking: typeof config?.thinking === "boolean" ? config.thinking : undefined,
            ...(config?.apiReasoningByModel && typeof config.apiReasoningByModel === 'object' && !Array.isArray(config.apiReasoningByModel)
                ? { apiReasoningByModel: config.apiReasoningByModel } : {}),
            ...(config?.requestTimeoutMs !== undefined ? { requestTimeoutMs: config.requestTimeoutMs } : {}),
            ...(provider !== undefined ? { chatProvider: provider } : {}),
            ...(Object.hasOwn(apiEnginePorts, config?.chatApiEngine) || config?.chatApiEngine === "openai-compatible" ||
                (Object.hasOwn(hostedApiEndpoints, config?.chatApiEngine) && hostedApiEndpoints[config.chatApiEngine] === endpoint)
                ? { chatApiEngine: config.chatApiEngine } : {}),
            ...(typeof config?.chatLocalPrimary === 'string' ? { chatLocalPrimary: config.chatLocalPrimary } : {}),
            ...(typeof config?.chatLocalPrimaryDesktop === 'string' ? { chatLocalPrimaryDesktop: config.chatLocalPrimaryDesktop } : {}),
            ...(typeof config?.chatLocalPrimaryMobile === 'string' ? { chatLocalPrimaryMobile: config.chatLocalPrimaryMobile } : {}),
            ...(typeof config?.chatLocalWebGL2 === 'string' ? { chatLocalWebGL2: config.chatLocalWebGL2 } : {}),
            ...(typeof config?.chatLocalFallback === 'string' ? { chatLocalFallback: config.chatLocalFallback } : {})
        };
    }

    function normalizeWorkspaceLLMConfig(current, changes = {}) {
        if (globalThis.llmLocal && Object.hasOwn(changes, "chatLocalPrimary")) {
            // Models saves the primary shown on this device.
            const { chatLocalPrimary, ...settings } = changes;
            changes = { [llmLocal.primaryConfigKey]: chatLocalPrimary, ...settings };
        }
        const updated = { ...current, ...changes };
        if (changes.apiReasoningByModel) {
            updated.apiReasoningByModel = { ...current.apiReasoningByModel, ...changes.apiReasoningByModel };
        }
        if (isRetiredEndpoint(updated.apihost)) {
            Object.assign(updated, { apihost: "", model: "", chatProvider: globalThis.llmLocal ? "browser" : "api" });
        }
        const config = normalizeLLMConfig(updated);
        if (!globalThis.llmLocal) return { ...current, ...config };

        const { chatLocalModel, chatLocalDevice } = updated;
        // Older workspaces with no selected model can use the same first-run setup.
        if (!config.chatProvider && !config.model.trim() && config.apihost === DEFAULT_LLM_API_HOST) {
            config.chatProvider = llmLocal.defaultConfig.chatProvider;
            config.thinking = llmLocal.defaultConfig.thinking;
        }
        const saved = { ...current, ...config };
        const { chatLocalPrimary, chatLocalFallback } = config;
        const hasLegacyPrimary = chatLocalPrimary !== undefined || chatLocalModel !== undefined;
        if (config.chatProvider === "browser" || hasLegacyPrimary || chatLocalDevice !== undefined) {
            const legacy = llmLocal.localConfig({ chatLocalModel, chatLocalPrimary, chatLocalFallback });
            saved.chatLocalFallback = legacy.chatLocalFallback;
            if (hasLegacyPrimary) {
                saved.chatLocalPrimaryDesktop = config.chatLocalPrimaryDesktop ?? legacy.chatLocalPrimary;
                saved.chatLocalPrimaryMobile = config.chatLocalPrimaryMobile ?? legacy.chatLocalPrimary;
            }
        }
        delete saved.chatLocalPrimary;
        delete saved.chatLocalModel;
        delete saved.chatLocalDevice;
        return saved;
    }

    // Store model settings only. Credentials remain scoped to their endpoint in the tab.
    function workerModel(config) {
        const settings = { thinking: config.thinking, requestTimeoutMs: config.requestTimeoutMs };
        if (config.chatProvider === 'browser') {
            return { ...settings, chatProvider: 'browser', ...(globalThis.llmLocal?.localConfig(config) ?? { chatLocalPrimary: config.chatLocalPrimary,
                    chatLocalWebGL2: config.chatLocalWebGL2, chatLocalFallback: config.chatLocalFallback }),
                chatLocalPrimaryDesktop: config.chatLocalPrimaryDesktop,
                chatLocalPrimaryMobile: config.chatLocalPrimaryMobile };
        }
        return { ...settings, chatProvider: 'api', model: config.model, apihost: config.apihost, chatApiEngine: config.chatApiEngine };
    }

    function modelKey(model) {
        return JSON.stringify(model.chatProvider === 'browser'
            ? ['browser', model.chatLocalPrimaryDesktop ?? model.chatLocalPrimary, model.chatLocalPrimaryMobile ?? model.chatLocalPrimary,
                model.chatLocalWebGL2, model.chatLocalFallback]
            : ['api', model.apihost, model.model]);
    }

    function initialModels(config) {
        const models = [];
        if (config.chatProvider === 'browser' || config.model?.trim()) models.push(workerModel(config));
        if (config.chatProvider !== 'browser' && globalThis.llmLocal) models.push(workerModel(llmLocal.defaultConfig));
        return models;
    }

    const workerRoute = Symbol('workerRoute');
    const expertPanelRequirement = 'Mark at least two worker models as Expert in Chat Models to enable Expert Panel.';
    function panelExperts(worker) {
        const experts = Array.isArray(worker?.models) ? worker.models.filter(entry => entry?.expert === true) : [];
        return experts.length >= 2 ? experts : [];
    }

    function hasExpertPanel(config) {
        return panelExperts(config?.workers?.[config.defaultWorker ?? 'default']).length > 0;
    }
    const activeModels = new Set();
    function lockName(worker, model) {
        return 'susi-worker:' + JSON.stringify([worker.scope, worker.name, modelKey(model)]);
    }

    // Web Locks make a reservation exclusive across tabs and release it if the tab closes.
    // Sandboxed previews without access to origin locks still coordinate clients in the page.
    async function tryReserve(worker, model) {
        const name = lockName(worker, model);
        if (activeModels.has(name)) return;
        let unlock;
        const held = new Promise(resolve => { unlock = resolve; });
        let locks;
        try { locks = globalThis.navigator?.locks; }
        catch (error) { if (error.name !== 'SecurityError') throw error; }
        if (locks) {
            const acquired = await new Promise((resolve, reject) => {
                locks.request(name, { ifAvailable: true }, lock => {
                    resolve(Boolean(lock));
                    if (lock) return held;
                }).catch(error => error.name === 'SecurityError' ? resolve(true) : reject(error));
            });
            if (!acquired || activeModels.has(name)) { unlock(); return; }
        }
        activeModels.add(name);
        let busy = true;
        let started = false;
        return { worker, model, get status() { return busy ? 'busy' : 'idle'; },
            start() {
                if (!busy || started) throw new Error('This model reservation has already been used.');
                started = true;
            },
            release() {
                if (!busy) return;
                busy = false;
                activeModels.delete(name);
                unlock();
            }
        };
    }

    async function busyModelKeys(worker) {
        let held = new Set();
        try { held = new Set((await globalThis.navigator?.locks?.query())?.held.map(lock => lock.name)); }
        catch { /* An opaque origin only exposes page-local reservations. */ }
        return worker.models.filter(model => {
            const name = lockName(worker, model);
            return activeModels.has(name) || held.has(name);
        }).map(modelKey);
    }

    async function reserveModelFromWorker(worker, signal) {
        for (;;) {
            signal?.throwIfAborted();
            if (worker.reload) worker = await worker.reload();
            signal?.throwIfAborted();
            if (!worker.models.length) throw new Error('Add a model to the worker in Chat Models.');
            for (const model of worker.models) {
                const reservation = await tryReserve(worker, model);
                if (reservation) return reservation;
            }
            await new Promise(resolve => setTimeout(resolve, 75));
        }
    }

    function createConfigStore(vfs, path) {
        const store = new WorkspaceConfigStore(vfs, path);
        function resolveConfig(saved) {
            const configured = saved.workers?.[saved.defaultWorker]?.models;
            const head = configured?.[0] ?? (configured ? { chatProvider: 'api', model: '' } : {});
            const config = normalizeLLMConfig({ ...saved, ...head });
            config[saveReasoning] = async (endpoint, model, effort) => {
                const key = reasoningKey(endpoint, model);
                const previous = config.apiReasoningByModel?.[key];
                const next = await store.update(current => {
                    // Let an edit made while this request was running take precedence.
                    if (current.apiReasoningByModel?.[key] !== previous) return;
                    return { ...current, apiReasoningByModel: { ...current.apiReasoningByModel, [key]: effort } };
                });
                config.apiReasoningByModel = next.apiReasoningByModel;
            };
            if (globalThis.llmLocal && config.chatProvider === "browser") {
                if (head.chatProvider === 'browser') {
                    config.chatLocalPrimaryDesktop = head.chatLocalPrimaryDesktop;
                    config.chatLocalPrimaryMobile = head.chatLocalPrimaryMobile;
                }
                Object.assign(config, llmLocal.localConfig(config));
            }
            config.defaultWorker = saved.defaultWorker ?? 'default';
            config.workers = saved.workers ?? { [config.defaultWorker]: { models: initialModels(config) } };
            const worker = config.workers[config.defaultWorker];
            if (!Array.isArray(worker?.models)) throw new Error('Invalid default worker configuration.');
            config[workerRoute] = { name: config.defaultWorker,
                readDefinition: name => new AgentDefinitions(store, saved).read(name),
                apiReasoningByModel: config.apiReasoningByModel, [saveReasoning]: config[saveReasoning],
                scope: [globalThis.document?.body?.dataset?.appId || '', path || '/config.json'],
                reload: async () => resolveConfig(normalizeWorkspaceLLMConfig(await store.read()))[workerRoute],
                models: worker.models.map(model => model.chatProvider === 'browser' && globalThis.llmLocal
                    ? { ...model, ...llmLocal.localConfig(model) } : model) };
            return config;
        }

        function defaultModelTarget(config) {
            const { provider, baseUrl, model, webgl2Model, fallbackModel } = requestOptions(config);
            return JSON.stringify([provider, baseUrl, model, webgl2Model, fallbackModel]);
        }

        function update(changes, validate) {
            return store.update(current => {
                const { workerEdit, ...draft } = changes ?? {};
                const next = normalizeWorkspaceLLMConfig(current, draft);
                const previous = resolveConfig(normalizeWorkspaceLLMConfig(current));
                const name = previous.defaultWorker;
                let models = [...previous.workers[name].models];
                if (workerEdit && workerEdit.action !== 'add') {
                    const index = previous[workerRoute].models.findIndex(model => modelKey(model) === workerEdit.key);
                    if (index < 0) throw new Error('The model was removed in another tab. Reload the list.');
                    if (workerEdit.action === 'expert') models[index] = { ...models[index], expert: workerEdit.expert === true };
                    else if (workerEdit.action === 'remove') models.splice(index, 1);
                    else {
                        const offset = { up: -1, down: 1 }[workerEdit.action];
                        if (!offset) throw new Error('Unknown worker list action.');
                        const to = index + offset;
                        if (to >= 0 && to < models.length) [models[index], models[to]] = [models[to], models[index]];
                    }
                    if (workerEdit.action !== 'expert') {
                        const { expert, ...headSettings } = models[0] ?? { chatProvider: 'api', model: '' };
                        Object.assign(next, headSettings);
                    }
                } else if (workerEdit || (validate && Object.keys(draft).some(key => key !== 'apiReasoningByModel'))) {
                    // Each newly added browser setup is a portable entry. Legacy entries retain
                    // their separately saved desktop and mobile choices until explicitly edited.
                    const model = workerEdit?.action === 'add' && next.chatProvider === 'browser'
                        ? workerModel({ ...next, chatLocalPrimary: draft.chatLocalPrimary,
                            chatLocalPrimaryDesktop: undefined, chatLocalPrimaryMobile: undefined })
                        : workerModel(next);
                    if (model.chatProvider === 'api' && !model.model?.trim()) throw new Error('Enter a model ID.');
                    const key = modelKey(model);
                    const sameEntry = previous[workerRoute].models.find(entry => modelKey(entry) === key);
                    model.expert = sameEntry?.expert === true;
                    models = [model, ...models.filter((_, i) => modelKey(previous[workerRoute].models[i]) !== key)];
                }
                next.defaultWorker = name;
                next.workers = { ...previous.workers, [name]: { ...previous.workers[name], models } };
                if (validate) {
                    const config = resolveConfig(next);
                    if (globalThis.llmLocal && config.chatProvider === "browser") {
                        llmLocal.modelPair(config.chatLocalPrimary, config.chatLocalFallback, config.chatLocalWebGL2);
                    }
                    const previousTarget = defaultModelTarget(previous);
                    if (defaultModelTarget(config) !== previousTarget) {
                        next.chatDefaultModelVersion = (config.chatDefaultModelVersion ?? 0) + 1;
                    }
                }
                return next;
            });
        }

        return {
            async read() {
                const current = await store.read();
                const config = normalizeWorkspaceLLMConfig(current);
                if (!current.workers || !current.defaultWorker || Object.keys(config).some(key => current[key] !== config[key]) ||
                    Object.keys(current).some(key => !Object.hasOwn(config, key))) {
                    // Normalize the latest settings atomically, retaining unrelated configuration sections.
                    return resolveConfig(await update());
                }
                return resolveConfig(config);
            },
            async write(changes) {
                return resolveConfig(await update(changes, true));
            }
        };
    }

    function createSessionKeyStore(scope, fallback) {
        return (host, value) => {
            if (typeof host !== "string" || (value !== undefined && typeof value !== "string")) {
                throw new Error("Invalid model credentials.");
            }
            const key = "project-chat.key:" + JSON.stringify([scope, host]);
            if (value === undefined) {
                if (fallback?.has(key)) return fallback.get(key);
                try { return sessionStorage.getItem(key) || ""; } catch { return ""; }
            }
            try {
                if (value) sessionStorage.setItem(key, value);
                else sessionStorage.removeItem(key);
                fallback?.delete(key);
                return true;
            } catch {
                fallback?.set(key, value);
                return Boolean(fallback);
            }
        };
    }

    function requestOptions(config, { pin = false } = {}) {
        const worker = config[workerRoute];
        const settings = { thinking: config.thinking, timeoutMs: config.requestTimeoutMs };
        if (worker) {
            const target = { ...config, chatProvider: config.chatProvider ?? 'api' };
            if (!pin && (!worker.models.length || modelKey(target) === modelKey(worker.models[0]))) {
                settings[workerRoute] = worker;
            } else {
                // A form test or explicit conversation selection reserves that exact model.
                const model = workerModel({ ...target, chatLocalPrimaryDesktop: undefined, chatLocalPrimaryMobile: undefined });
                model.expert = worker.models.find(entry => modelKey(entry) === modelKey(model))?.expert === true;
                settings[workerRoute] = { ...worker, apiReasoningByModel: config.apiReasoningByModel, reload: undefined, models: [model] };
            }
        }
        if (config.chatProvider === 'browser') {
            return { ...settings, provider: 'browser', model: config.chatLocalPrimary, webgl2Model: config.chatLocalWebGL2, fallbackModel: config.chatLocalFallback };
        }
        const effort = modelReasoning(config) ?? (config.thinking === true ? 'low' : undefined);
        const remember = config[saveReasoning];
        const { apihost: baseUrl, model } = config;
        return { ...settings, baseUrl, model, apiReasoning: {
            effort, save: remember && (value => remember(baseUrl, model, value))
        } };
    }

    async function inlineBrowserImages(messages, { signal, timeoutMs }) {
        if (!Array.isArray(messages)) return messages;
        const images = new Map();
        async function load(url) {
            const address = new URL(url);
            if (address.username || address.password) throw new Error('Image URLs must omit embedded credentials.');
            const request = llmRequestLifetime(signal, timeoutMs);
            try {
                // Read in the caller's origin so sandboxed apps retain their existing network permissions.
                const response = await fetch(address, {
                    signal: request.signal, credentials: 'omit', mode: 'cors', referrerPolicy: 'no-referrer'
                });
                const type = response.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase();
                if (!response.ok || !response.body || !/^image\/(png|jpeg|webp|gif)$/.test(type)) {
                    await response.body?.cancel();
                    throw new Error('The image URL must return a PNG, JPEG, WebP, or GIF image.');
                }
                let bytes = 0;
                const body = response.body.pipeThrough(new TransformStream({
                    transform(chunk, controller) {
                        bytes += chunk.byteLength;
                        if (bytes > 1500000) throw new Error('Remote browser images are limited to 1.5 MB.');
                        request.touch();
                        controller.enqueue(chunk);
                    }
                }));
                const blob = await new Response(body, { headers: { 'Content-Type': type } }).blob();
                const dataURL = await new Promise((resolve, reject) => {
                    const reader = new FileReader();
                    reader.onload = () => resolve(reader.result);
                    reader.onerror = () => reject(reader.error);
                    reader.readAsDataURL(blob);
                });
                request.signal.throwIfAborted();
                return dataURL;
            } catch (error) {
                if (request.signal.aborted) throw request.signal.reason;
                if (error instanceof TypeError) throw new Error('Could not load the image URL. Check that the site allows browser access (CORS).', { cause: error });
                throw error;
            } finally { request.dispose(); }
        }
        return Promise.all(messages.map(async message => {
            if (message?.role !== 'user' || !Array.isArray(message.content)) return message;
            const content = await Promise.all(message.content.map(async part => {
                const url = part?.image_url?.url;
                if (part?.type !== 'image_url' || typeof url !== 'string' || !/^https?:\/\//i.test(url)) return part;
                if (!images.has(url)) images.set(url, load(url));
                return { ...part, image_url: { ...part.image_url, url: await images.get(url) } };
            }));
            return { ...message, content };
        }));
    }

    const buildHeaders = (apiKey, hasJsonBody = true) => {
        const headers = hasJsonBody ? { 'Content-Type': 'application/json' } : {};
        if (apiKey && apiKey !== '' && apiKey !== '_') {
            headers.Authorization = 'Bearer ' + apiKey;
        }
        return headers;
    };

    function nextReasoningEffort(detail, current) {
        if (current !== undefined && current !== 'none') return;
        if (Array.isArray(detail)) {
            for (const issue of detail) {
                const effort = nextReasoningEffort(issue, current);
                if (effort) return effort;
            }
            return;
        }
        const param = detail?.param ?? detail?.loc?.at(-1);
        const message = typeof detail === 'string' ? detail : detail?.message ?? detail?.msg;
        if (current === 'none') {
            if (typeof message !== 'string' || (param && param !== 'reasoning_effort')) return;
            if (param !== 'reasoning_effort' && !/\breasoning_effort\b/i.test(message)) return;
            const supported = /['"]none['"].*?\bsupported values(?: are)?\s*:?\s*((?:['"][\w-]+['"])(?:\s*,?\s*(?:and\s+)?['"][\w-]+['"])*)/is.exec(message);
            if (!supported) return;
            const available = Array.from(supported[1].matchAll(/['"]([\w-]+)['"]/g), match => match[1].toLowerCase());
            return reasoningEfforts.find(effort => available.includes(effort));
        }
        if (param === 'reasoning_effort' &&
            ['missing_required_parameter', 'missing', 'value_error.missing'].includes(detail.code ?? detail.type)) return 'none';
        if (typeof message !== 'string') return;
        const text = message.replace(/['"`]/g, '');
        if (/(?:^|[.;,:]\s*|\b(?:or|please|must|should)\s+)(?:set|use)\s+reasoning_effort\s*(?:to\s+|[=:]\s*)none\b/i.test(text) ||
            /\breasoning_effort\s+must be\s+(?:set to\s+)?none\b/i.test(text) ||
            /\bmissing (?:required )?(?:(?:parameter|field)\s*:?\s*)?reasoning_effort\b/i.test(text) ||
            /\breasoning_effort (?:field |parameter )?is (?:required|missing)\b/i.test(text)) return 'none';
    }

    // Decode complete SSE events even when a response splits a line across chunks.
    async function* readChatEvents(body, onActivity) {
        const reader = body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let data = [];
        let eventCharacters = 0;
        let wireBytes = 0;
        try {
            while (true) {
                const { value, done } = await reader.read();
                wireBytes += value?.byteLength || 0;
                if (wireBytes > 16777216) throw new Error('The model stream exceeded the 16 MiB transport limit.');
                if (value?.byteLength) onActivity?.();
                buffer += decoder.decode(value, { stream: !done });
                if (buffer.length > 4194304) throw new Error('The model stream exceeded the 4-million-character event limit.');
                for (let end = buffer.match(/\r\n?|\n/); end; end = buffer.match(/\r\n?|\n/)) {
                    const nextIndex = end.index + end[0].length;
                    if (!done && end[0] === '\r' && nextIndex === buffer.length) break;
                    const line = buffer.slice(0, end.index);
                    buffer = buffer.slice(nextIndex);
                    if (line.startsWith('data:')) {
                        const part = line.slice(5).replace(/^ /, '');
                        eventCharacters += part.length + 1;
                        if (eventCharacters > 4194304) throw new Error('The model stream exceeded the 4-million-character event limit.');
                        data.push(part);
                    } else if (!line && data.length) {
                        const event = data.join('\n');
                        data = [];
                        eventCharacters = 0;
                        yield event;
                    }
                }
                if (done) return;
            }
        } finally {
            // Also closes the response when a [DONE] event arrives before EOF.
            await reader.cancel().catch(() => {});
            reader.releaseLock();
        }
    }

    function tokenUsage(usage) {
        const count = value => Number.isSafeInteger(value) && value >= 0 ? value : undefined;
        const prompt = count(usage?.prompt_tokens);
        const completion = count(usage?.completion_tokens);
        const total = count(usage?.total_tokens) ?? count(prompt + completion);
        if (prompt === undefined && completion === undefined && total === undefined) return;
        return { prompt_tokens: prompt, completion_tokens: completion, total_tokens: total };
    }

    // A document can have several clients using the same browser worker.
    const selectedBrowserModels = new WeakMap();

    class LlmClient {
        #browserBackend;
        #readApiKey;
        #getMessages;
        #normalizeMessages;
        #systemPrompt;

        constructor({ browserBackend, readApiKey = () => "", agentDefinition, systemPrompt = "",
            getMessages = () => [], normalizeMessages = messages => messages } = {}) {
            this.#browserBackend = browserBackend;
            this.#readApiKey = readApiKey;
            this.#getMessages = getMessages;
            this.#normalizeMessages = normalizeMessages;
            this.#systemPrompt = agentDefinition?.systemPrompt ?? systemPrompt;
        }

        supportsImages(options) {
            return options.provider !== 'browser' || this.#browserBackend?.supportsImages?.(options) === true;
        }

        selectModel(config) {
            const browserBackend = this.#browserBackend;
            const options = requestOptions(config);
            const canPrepareOnDemand = Boolean(browserBackend && options.provider === 'browser');
            let selection = selectedBrowserModels.get(browserBackend);
            if (selection && (!canPrepareOnDemand || selection.model !== options.model ||
                selection.webgl2Model !== options.webgl2Model || selection.fallbackModel !== options.fallbackModel)) {
                selection.controller.abort();
                browserBackend.closeIdle?.();
                selectedBrowserModels.delete(browserBackend);
                selection = undefined;
            }
            if (canPrepareOnDemand && !selection) {
                selection = { model: options.model, webgl2Model: options.webgl2Model, fallbackModel: options.fallbackModel, controller: new AbortController() };
                selectedBrowserModels.set(browserBackend, selection);
            }
            const status = async (preparation = {}) => {
                if (!selection) return this.modelStatus(options, preparation);
                const lifetime = selection.controller.signal;
                const signal = preparation.signal ? AbortSignal.any([lifetime, preparation.signal]) : lifetime;
                signal.throwIfAborted();
                const onProgress = preparation.onProgress && (state => {
                    if (!signal.aborted) preparation.onProgress(state);
                });
                const result = await this.modelStatus(options, { signal, onProgress, prepare: preparation.prepare });
                signal.throwIfAborted();
                return result;
            };
            return { options, canPrepareOnDemand, status };
        }

        onModelStatusChange(listener) {
            return this.#browserBackend?.onModelStatusChange?.(listener) ?? (() => {});
        }

        async modelStatus(options = {}, preparation) {
            const browserBackend = this.#browserBackend;
            preparation?.signal?.throwIfAborted();
            if (options.provider === 'browser') return browserBackend
                ? browserBackend.status(options, preparation)
                : { ready: false, label: '', message: 'Browser inference is unavailable on this page.' };
            const label = options.model?.trim() || '';
            return { ready: Boolean(label), label, message: '' };
        }

        async #generateInBrowser(options) {
            const browserBackend = this.#browserBackend;
            if (!browserBackend) throw new Error('Browser inference is unavailable on this page.');
            // The browser backend times downloads and each device attempt independently.
            options.signal?.throwIfAborted();
            const messages = withoutDisplayMetadata(this.#normalizeMessages(options.messages || this.#getMessages()));
            const { model, message, finishReason, promptTokens, completionTokens } = await browserBackend.generate({
                model: options.model, webgl2Model: options.webgl2Model, fallbackModel: options.fallbackModel, device: options.device, thinking: options.thinking,
                stream: options.stream, maxTokens: options.maxTokens, temperature: options.temperature, stopTokens: options.stopTokens,
                tools: options.tools, toolChoice: options.toolChoice, timeoutMs: options.timeoutMs, cacheConversation: options.cacheConversation,
                messages: this.supportsImages(options) ? await inlineBrowserImages(messages, options) : messages,
                signal: options.signal, onStatus: options.onStatus, onProgress: options.onProgress,
                onRestart: options.onRestart, onToken: options.onToken
            });
            return { model, message, finishReason, usage: { prompt_tokens: promptTokens, completion_tokens: completionTokens } };
        }

        // Build /v1/chat/completions payload from history + overrides.
        buildChatPayload(options = {}) {
            const model = options.model;
            const messages = withoutDisplayMetadata(this.#normalizeMessages(options.messages || this.#getMessages()));
            if (!model) {
                throw new Error('Missing model');
            }
            const payload = {
                model: model,
                messages: messages,
                stream: options.stream !== false
            };
            if (payload.stream) payload.stream_options = { include_usage: true };
            const maxTokens = options.maxTokens;
            const temperature = options.temperature;
            const stopTokens = Array.isArray(options.stopTokens) ? options.stopTokens : null;
            const tools = Array.isArray(options.tools) ? options.tools : null;
            const toolChoice = options.toolChoice;
            const openAI = options.baseUrl === hostedApiEndpoints.openai;
            const openRouter = options.baseUrl === hostedApiEndpoints.openrouter;
            const limitedSampling = model.startsWith('o4') || model.startsWith('gpt-4.1');
            if (typeof maxTokens === 'number') {
                if (openAI || limitedSampling) payload.max_completion_tokens = maxTokens;
                else payload.max_tokens = maxTokens;
            }
            if (!limitedSampling) {
                if (typeof temperature === 'number') payload.temperature = temperature;
                if (stopTokens && stopTokens.length) payload.stop = stopTokens;
            }
            if (tools && tools.length) payload.tools = tools;
            if (toolChoice) payload.tool_choice = toolChoice;
            const effort = options.apiReasoning?.effort;
            if (reasoningEfforts.includes(effort)) {
                if (openRouter) payload.reasoning = { effort };
                else payload.reasoning_effort = effort;
            } else if ((effort === 'none' || options.thinking === false) && openRouter) {
                payload.reasoning = { enabled: false };
            } else if (effort === 'none' || (options.thinking === false && !openAI)) {
                if (!openAI) payload.enable_thinking = false;
                payload.reasoning_effort = 'none';
            }
            return payload;
        }

        async #requestChat(options) {
            if (!options.baseUrl) {
                throw new Error('Missing baseUrl');
            }
            const payload = this.buildChatPayload(options);
            let learnedEffort;
            const lifetime = llmRequestLifetime(options.signal, options.timeoutMs);
            try {
                const headers = buildHeaders(llmEndpointKey(options.baseUrl, options.apiKey ?? await this.#readApiKey(options.baseUrl)));
                for (;;) {
                    const response = await fetchModelEndpoint(options.baseUrl, '/v1/chat/completions', {
                        method: 'POST', headers, body: JSON.stringify(payload), signal: lifetime.signal
                    });
                    if (response.ok) return { response, learnedEffort, ...lifetime };
                    const data = await readLLMJSON(response, lifetime.touch).catch(() => null);
                    const detail = data?.error ?? data?.detail ?? data?.message;
                    if ([400, 422].includes(response.status)) {
                        // Some compatible endpoints reject the optional usage field during request validation.
                        if (payload.stream_options && /\b(stream_options|include_usage)\b/i.test(JSON.stringify(detail))) {
                            delete payload.stream_options;
                            continue;
                        }
                        const effort = nextReasoningEffort(detail, payload.reasoning_effort ?? payload.reasoning?.effort);
                        if (effort) {
                            delete payload.reasoning;
                            delete payload.enable_thinking;
                            if (effort !== 'none' && options.baseUrl === hostedApiEndpoints.openrouter) {
                                delete payload.reasoning_effort;
                                payload.reasoning = { effort };
                            } else payload.reasoning_effort = effort;
                            if (effort !== 'none') learnedEffort = effort;
                            continue;
                        }
                    }
                    throw new Error((typeof detail === 'string' ? detail : detail?.message) || 'HTTP ' + response.status);
                }
            } catch (error) { lifetime.dispose(); throw lifetime.signal.aborted ? lifetime.signal.reason : error; }
        }

        async #generateAtEndpoint(options) {
            let model;
            let usage;
            let content = '';
            let reasoningText = '';
            let finishReason;
            let responseCharacters = 0;
            const calls = new Map();
            const request = await this.#requestChat(options);
            const response = request.response;

            function readChoice(data) {
                if (data?.error) throw new Error(data.error.message || String(data.error));
                if (typeof data?.model === 'string' && data.model.trim()) model = data.model.trim();
                if (data?.usage) usage = { ...usage, ...data.usage };
                return data?.choices?.[0];
            }

            const addDelta = (delta) => {
                if (!delta || typeof delta !== 'object' || (delta.content != null && typeof delta.content !== 'string') ||
                    (delta.tool_calls != null && !Array.isArray(delta.tool_calls))) throw new Error('The model returned an invalid message delta.');
                const reasoning = [delta.reasoning, delta.reasoning_content, delta.thinking]
                    .find(value => typeof value === 'string' && value) || '';
                responseCharacters += (delta.content?.length || 0) + reasoning.length + JSON.stringify(delta.tool_calls || []).length;
                if (responseCharacters > 4194304) throw new Error('The model response exceeded the 4-million-character limit.');
                if (reasoning) {
                    reasoningText += reasoning;
                    options.onReasoning?.(reasoning);
                }
                if (delta.content) {
                    content += delta.content;
                    options.onToken?.(delta.content, model || options.model);
                }
                for (const [position, part] of (delta.tool_calls || []).entries()) {
                    if (!part || typeof part !== 'object') throw new Error('The model returned an invalid tool-call delta.');
                    const index = part.index ?? position;
                    if (!Number.isSafeInteger(index) || index < 0 || index >= 256 ||
                        (part.id !== undefined && (typeof part.id !== 'string' || part.id.length > 200)) ||
                        (part.function?.name !== undefined && typeof part.function.name !== 'string') ||
                        (part.function?.arguments !== undefined && typeof part.function.arguments !== 'string')) {
                        throw new Error('The model returned an invalid tool-call delta.');
                    }
                    const call = calls.get(index) || { id: '', type: 'function', function: { name: '', arguments: '' } };
                    if (part.id) call.id = part.id;
                    call.function.name += part.function?.name || '';
                    call.function.arguments += part.function?.arguments || '';
                    if (call.function.name.length > 128) throw new Error('The model returned an invalid tool name.');
                    calls.set(index, call);
                }
            };

            try {
                if (!options.stream || response.headers.get('content-type')?.includes('application/json')) {
                    const choice = readChoice(await readLLMJSON(response, request.touch));
                    if (!choice?.message) throw new Error('The model returned no message.');
                    addDelta(choice.message);
                    finishReason = choice.finish_reason;
                } else {
                    if (!response.body) throw new Error('Missing response stream.');
                    let sawDone = false;
                    for await (const event of readChatEvents(response.body, request.touch)) {
                        if (event.trim() === '[DONE]') {
                            sawDone = true;
                            break;
                        }
                        const choice = readChoice(JSON.parse(event));
                        if (choice?.delta) addDelta(choice.delta);
                        if (choice?.finish_reason) finishReason = choice.finish_reason;
                    }
                    if (!sawDone && !finishReason) throw new Error('The response stream was interrupted.');
                }

                const message = { role: 'assistant', content };
                if (reasoningText.trim()) message.reasoningText = reasoningText;
                if (calls.size) {
                    message.tool_calls = Array.from(calls.keys()).sort((a, b) => a - b).map((index) => calls.get(index));
                    if (message.tool_calls.some((call) => !call.id || !call.function.name)) {
                        throw new Error('The model returned an incomplete tool call.');
                    }
                }
                return { model, message, finishReason, usage, learnedEffort: request.learnedEffort };
            } catch (error) {
                throw request.signal.aborted ? request.signal.reason : error;
            } finally {
                request.dispose();
            }
        }

        async #preparePrompt(options, model) {
            if (!options.readDefinition) return options;
            const definition = await options.readDefinition(model?.expert === true ? 'expert' : 'chat');
            options.signal?.throwIfAborted();
            const messages = definition.messages(options.messages, options.guidance);
            options.onDefinition?.(definition, messages);
            return { ...options, messages };
        }

        async #generateChat(options, stream) {
            const worker = options[workerRoute];
            if (worker || options.reservation) {
                const lease = options.reservation ?? await reserveModelFromWorker(worker, options.signal);
                lease.start();
                try {
                    options.signal?.throwIfAborted();
                    const target = lease.model;
                    const selected = requestOptions({ ...target, apiReasoningByModel: lease.worker.apiReasoningByModel,
                        [saveReasoning]: lease.worker[saveReasoning] });
                    const same = selected.model === options.model && selected.baseUrl === options.baseUrl &&
                        selected.provider === options.provider;
                    const prepared = await this.#preparePrompt(options, target);
                    const request = { ...prepared, provider: undefined, baseUrl: undefined, apiReasoning: undefined,
                        ...selected,
                        apiKey: selected.baseUrl === options.baseUrl ? options.apiKey : undefined };
                    if (same && options.apiReasoning?.effort === selected.apiReasoning?.effort) {
                        request.apiReasoning = options.apiReasoning;
                    }
                    if (selected.provider === 'browser' && options.browserThinking !== undefined) request.thinking = options.browserThinking;
                    if (requiresToolFreeChat(target)) {
                        request.messages = withoutFunctionCalls(request.messages || this.#getMessages());
                        request.tools = undefined;
                        request.toolChoice = undefined;
                    }
                    return await this.#executeChat(request, stream);
                } finally { lease.release(); }
            }
            return this.#executeChat(await this.#preparePrompt(options), stream);
        }

        async #executeChat(options, stream) {
            const startedAt = performance.now();
            let firstTokenAt = 0;
            const request = { ...options, stream,
                onToken: stream ? (text, model) => {
                    if (!firstTokenAt) firstTokenAt = performance.now();
                    options.onToken?.(text, model);
                } : undefined,
                onRestart: options.onRestart && (() => { firstTokenAt = 0; options.onRestart(); })
            };
            try {
                const reply = options.provider === 'browser' ? await this.#generateInBrowser(request) : await this.#generateAtEndpoint(request);
                options.signal?.throwIfAborted();
                if (reply.learnedEffort && (options.apiReasoning?.effort === 'none' ||
                    (options.apiReasoning?.effort === undefined && options.thinking === false))) {
                    if (options.apiReasoning) {
                        options.apiReasoning.effort = reply.learnedEffort;
                        try { await options.apiReasoning.save?.(reply.learnedEffort); }
                        catch (error) { console.warn('Could not save the discovered reasoning effort.', error); }
                    }
                }
                const usage = tokenUsage(reply.usage);
                const model = reply.model || options.model;
                const result = { model, message: { ...reply.message, model: reply.message.model || model }, finishReason: reply.finishReason,
                    usage, tokenCount: usage?.completion_tokens, startedAt, firstTokenAt, endedAt: performance.now() };
                if (stream) options.onDone?.(result);
                return result;
            } catch (error) {
                if (stream && !options.signal?.aborted) options.onError?.(error.message);
                throw options.signal?.aborted ? options.signal.reason : error;
            }
        }

        streamChat(options = {}) { return this.#generateChat(options, true); }

        completeChat(options = {}) { return this.#generateChat(options, false); }

        async consultExperts({ config, messages, guidance, signal, onProgress }) {
            signal.throwIfAborted();
            let worker = config[workerRoute];
            if (worker?.reload) worker = await worker.reload();
            signal.throwIfAborted();
            const experts = panelExperts(worker);
            if (!experts.length) throw new Error(expertPanelRequirement);
            const progress = experts.map(entry => ({ model: entry.chatProvider === 'browser' ? entry.chatLocalPrimary : entry.model,
                state: 'checking' }));
            function report(index, state, percent, model = progress[index].model) {
                if (!onProgress || signal.aborted) return;
                const old = progress[index];
                if (old.state === state && old.percent === percent && old.model === model) return;
                progress[index] = { model, state, percent };
                onProgress([...progress]);
            }
            onProgress?.([...progress]);
            const definition = await worker.readDefinition('expert');
            signal.throwIfAborted();
            const history = definition.messages(messages.filter(message => message.role !== 'system'),
                [guidance, 'Answer the final question directly. You have no tools during this consultation.'].filter(Boolean).join('\n\n'));
            let textHistory;
            const replies = await Promise.all(experts.map(async (entry, index) => {
                let reservation;
                try {
                    const expertHistory = requiresToolFreeChat(entry) ? (textHistory ??= panelTextHistory(history)) : history;
                    // Skip a held slot immediately. Each accepted completion owns and releases its lease.
                    reservation = await tryReserve(worker, entry);
                    if (!reservation) { report(index, 'skipped'); return; }
                    report(index, 'working');
                    const { message } = await this.completeChat({ reservation, messages: expertHistory, signal, cacheConversation: false,
                        onProgress: onProgress && (state => {
                            if (state.total > 0) report(index, 'downloading', Math.floor(100 * state.loaded / state.total));
                            else report(index, state.ready ? 'working' : 'preparing');
                        }) });
                    if (message.tool_calls?.length || !message.content?.trim()) throw new Error('The expert returned no direct answer.');
                    report(index, 'answered', undefined, message.model);
                    return { model: message.model, answer: message.content };
                } catch (error) {
                    report(index, 'failed');
                    return { model: entry.chatProvider === 'browser' ? entry.chatLocalPrimary : entry.model,
                        error: error.message || String(error) };
                } finally { reservation?.release(); }
            }));
            signal.throwIfAborted();
            return replies.filter(Boolean);
        }

        async warmup(options = {}) {
            const messages = [options.agentDefinition?.systemMessage() ?? { role: 'system',
                content: typeof options.systemPrompt === 'string' ? options.systemPrompt : this.#systemPrompt }];
            const { message, usage } = await this.completeChat({
                ...options,
                messages
            });
            return {
                answer: message.content,
                completion_tokens: usage?.completion_tokens,
                prompt_tokens: usage?.prompt_tokens,
                total_tokens: usage?.total_tokens
            };
        }

        async #requestJSON(path, options, body, {
            method = body === undefined ? 'GET' : 'POST', allowEmpty = false, readResponse = readLLMJSON
        } = {}) {
            if (!options.baseUrl) throw new Error('Missing baseUrl');
            const lifetime = llmRequestLifetime(options.signal, options.timeoutMs ?? 30000);
            try {
                const response = await fetchModelEndpoint(options.baseUrl, path, { method,
                    headers: buildHeaders(llmEndpointKey(options.baseUrl, options.apiKey ?? await this.#readApiKey(options.baseUrl)), body !== undefined),
                    ...(body !== undefined ? { body: JSON.stringify(body) } : {}), signal: lifetime.signal });
                if (!response.ok) {
                    const data = await readLLMJSON(response, lifetime.touch).catch(() => null);
                    const message = typeof data?.error === 'string' ? data.error : data?.error?.message;
                    throw Object.assign(new Error(message || 'HTTP ' + response.status), { status: response.status });
                }
                const data = await readResponse(response, lifetime.touch);
                if (data === null && !allowEmpty) throw new Error('The model endpoint returned invalid JSON.');
                return data;
            } catch (error) { throw lifetime.signal.aborted ? lifetime.signal.reason : error; }
            finally { lifetime.dispose(); }
        }

        // Provider operations use the same credential scope, cancellation, and response deadline.
        llamaCppLoadModel(options = {}) {
            return this.#requestJSON('/models/load', options, { model: options.model });
        }

        listModels(options = {}) { return this.#requestJSON('/v1/models', options); }

        async ollamaPull(options = {}) {
            if (options.onProgress) {
                return this.#requestJSON('/api/pull', options, { model: options.model, stream: true }, {
                    readResponse: (response, onActivity) => readOllamaPull(response, onActivity, options.onProgress)
                });
            }
            try { return await this.#requestJSON('/api/pull', options, { model: options.model, stream: false }); }
            catch (error) {
                if (options.signal?.aborted || ![404, 405].includes(error.status)) throw error;
                return this.llamaCppLoadModel(options);
            }
        }

        ollamaDelete(options = {}) {
            return this.#requestJSON('/api/delete', options, { model: options.model }, { method: 'DELETE', allowEmpty: true });
        }
    }

    globalThis.LlmClient = LlmClient;

    // Workstation and generated apps share the browser worker installed in their own page.
    function create({ browserBackend = globalThis.llmLocal, ...options } = {}) {
        return new LlmClient({ ...options, browserBackend });
    }

    return { create, requestOptions, reserveModelFromWorker, modelKey, busyModelKeys, hasExpertPanel, expertPanelRequirement,
        configuredWorker: config => config[workerRoute], normalizeConfig: normalizeLLMConfig, createConfigStore,
        parseConfigFile: (source, path) => WorkspaceConfigStore.parse(source, path),
        createSessionKeyStore,
        validateApiKey: llmEndpointKey, isRetiredEndpoint, defaultOllamaPort: DEFAULT_OLLAMA_PORT, apiEnginePorts, hostedApiEndpoints,
        reasoningEfforts, modelReasoning, reasoningSetting, requiresToolFreeChat, withoutFunctionCalls, withoutDisplayMetadata };
})();

/* end susi source */
});
