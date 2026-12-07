"use strict";

const ChatRenderer = (() => {
	async function loadMermaid(doc, path) {
		const url = new URL(path, doc.baseURI);
		const script = doc.createElement("script");
		let factory;
		script.susiSource = value => { factory = value; };
		script.src = url.href;
		try {
			await new Promise((resolve, reject) => {
				script.onload = resolve;
				script.onerror = () => reject(new Error("Could not load " + url.pathname + "."));
				doc.head.append(script);
			});
			const source = Function.prototype.toString.call(factory);
			return source.slice(source.indexOf("{") + 1, source.lastIndexOf("}"));
		} finally { script.remove(); }
	}

	function closedFence({ map: [start, end], content }) {
		const lines = content ? content.split("\n").length - Number(content.endsWith("\n")) : 0;
		return end - start === lines + 2;
	}

	function svgPreview(source, defaultAlt = "SVG preview") {
		// SVG images need no DTD. Reject it before XML parsing to avoid processing entities.
		if (/<!DOCTYPE\b/.test(source)) return;
		const svg = new DOMParser().parseFromString(source, "image/svg+xml");
		const root = svg.documentElement;
		const svgNamespace = "http://www.w3.org/2000/svg";
		if (root?.localName !== "svg" || (root.namespaceURI && root.namespaceURI !== svgNamespace) ||
			svg.querySelector("parsererror")) return;

		// Serialize just the root and display it only as an image. SVG image mode disables
		// scripts, event handlers, and loads of external resources.
		if (!root.namespaceURI) root.setAttribute("xmlns", svgNamespace);
		const image = new XMLSerializer().serializeToString(root);
		const alt = Array.from(root.children).find(child => child.localName === "title")?.textContent.trim();
		return { url: "data:image/svg+xml," + encodeURIComponent(image), alt: alt || defaultAlt };
	}

	function startMermaidFrame() {
		const nonce = document.currentScript.nonce;
		let renderer;
		let diagramId = 0;
		window.addEventListener("message", async ({ source, data, ports: [reply] }) => {
			if (source !== parent || !reply) return;
			try {
				if (!renderer && typeof data.runtime === "string") {
					const script = document.createElement("script");
					script.nonce = nonce;
					script.textContent = data.runtime;
					document.head.append(script);
					const mermaid = globalThis.mermaid;
					mermaid.initialize({
						startOnLoad: false, securityLevel: "strict", htmlLabels: false, suppressErrorRendering: true,
						secure: ["secure", "securityLevel", "startOnLoad", "maxTextSize", "maxEdges", "suppressErrorRendering",
							"htmlLabels", "themeCSS", "dompurifyConfig"]
					});
					renderer = mermaid;
					reply.postMessage(true);
				} else {
					const { svg } = await renderer.render("susi-mermaid-" + ++diagramId, data.source);
					reply.postMessage(svg);
				}
			} catch { reply.postMessage(null); }
			finally { reply.close(); }
		});
	}

	return class ChatRenderer {
		#container;
		#document;
		#status;
		#onLayoutChange;
		#loadMarkdown;
		#loadMermaidSource;
		#lifetime = new AbortController();
		#markdown;
		#replyRendering = new WeakMap();
		#mermaidFrame;
		#mermaidReady;
		#copyRequest = 0;
		#copyNoticeTimer;

		// The caller supplies a transcript container and can supply a status element with role="status".
		// Scripts can be preloaded or provided lazily through the asset callbacks.
		constructor({ container, status, onLayoutChange, loadMarkdown, loadMermaidSource,
			mermaidURL = "js/vendor/mermaid-12.4.0.min.js" }) {
			this.#container = container;
			this.#document = container.ownerDocument;
			this.#status = status;
			this.#onLayoutChange = onLayoutChange;
			this.#loadMarkdown = loadMarkdown ?? (() => ({
				markdownit: this.#document.defaultView.markdownit,
				highlighter: this.#document.defaultView.hljs
			}));
			this.#loadMermaidSource = loadMermaidSource ?? (() => loadMermaid(this.#document, mermaidURL));
			const { signal } = this.#lifetime;
			container.addEventListener("error", this.#onImageError, { capture: true, signal });
			container.addEventListener("click", this.#onCopyClick, { signal });
		}

		dispose() {
			this.#lifetime.abort();
			this.#mermaidFrame?.remove();
			this.#mermaidFrame = undefined;
			this.#mermaidReady = undefined;
			clearTimeout(this.#copyNoticeTimer);
			if (this.#status) this.#status.textContent = "";
		}

		async prepare() {
			if (this.#markdown || this.#lifetime.signal.aborted) return;
			const { markdownit, highlighter } = await this.#loadMarkdown();
			if (this.#markdown || this.#lifetime.signal.aborted || typeof markdownit !== "function") return;
			const markdown = this.#markdown = markdownit({
				html: false,
				highlight(source, language) {
					// Long blocks stay readable without slowing down the stream.
					if (!language || source.length > 32 * 1024 || !highlighter?.getLanguage(language)) return "";
					try { return highlighter.highlight(source, { language }).value; }
					catch { return ""; }
				}
			}).disable("image");
			for (const type of ["fence", "code_block"]) {
				const renderCode = markdown.renderer.rules[type];
				markdown.renderer.rules[type] = (tokens, index, options, env, renderer) => {
					const token = tokens[index];
					const { info, content } = token;
					const language = markdown.utils.unescapeAll(info).trim().split(/\s+/, 1)[0];
					const kind = language.toLowerCase();
					const format = kind === "svg" ? "SVG" : kind === "mermaid" ? "Mermaid" : "";
					const escape = markdown.utils.escapeHtml;
					const copyLabel = format ? "Copy " + format + " source" : "Copy code";
					const copy = '<button class="chat-copy" type="button" aria-label="' + copyLabel +
						'" title="' + copyLabel + ' to clipboard"><span aria-hidden="true"></span></button>';
					const source = renderCode(tokens, index, options, env, renderer).replace(/^<pre>/, '<pre tabindex="0">');
					const block = '<div class="chat-code' + (format ? ' chat-diagram" data-format="' + format : '') +
						'" data-source="' + escape(content) + '">';
					const complete = format && closedFence(token);
					const preview = complete && this.#diagramPreview(format, content, env.round, env.state);
					const unavailable = '<div class="chat-diagram-note">' + format + ' preview unavailable.</div>';
					if (preview) {
						const showSource = env.state.manualSources.has(format + ":" + content);
						const fallback = showSource ? '<div class="chat-diagram-fallback"><div class="chat-diagram-note" hidden>' +
							format + ' preview unavailable.</div>' : '<div class="chat-diagram-fallback" hidden>' + unavailable;
						return block + copy + '<img class="chat-diagram-preview" src="' + escape(preview.url) +
							'" alt="' + escape(preview.alt) + '">' + fallback + source + '</div></div>\n';
					}
					const label = format || highlighter?.getLanguage(language)?.name || language || "Plain text";
					return block + '<div class="chat-code-bar"><span class="chat-code-language">' + escape(label) + '</span>' +
						copy + '</div>' + (preview === null ? unavailable : '') + source + '</div>\n';
				};
			}
		}

		render(round, text) {
			if (this.#lifetime.signal.aborted) return;
			round.classList.add("chat-round");
			if (!this.#markdown) { round.textContent = text; return; }
			let state = this.#replyRendering.get(round);
			if (!state) this.#replyRendering.set(round, state = { previews: new Map(), manualSources: new Set() });
			state.text = text;
			const active = this.#document.activeElement;
			const focusedBlock = active?.matches(".chat-copy") && round.contains(active) ? active.closest(".chat-code") : null;
			const focusedIndex = focusedBlock ? Array.from(round.querySelectorAll(".chat-code")).indexOf(focusedBlock) : -1;
			const parsed = this.#document.createElement("template");
			parsed.innerHTML = this.#markdown.render(text, { round, state });
			const blocks = Array.from(parsed.content.childNodes);
			let firstChange = 0;
			while (round.childNodes[firstChange]?.isEqualNode(blocks[firstChange])) firstChange += 1;
			while (round.childNodes.length > firstChange) round.lastChild.remove();
			round.append(...blocks.slice(firstChange));
			if (focusedBlock && !round.contains(active)) {
				const replacement = round.querySelectorAll(".chat-code")[focusedIndex];
				if (replacement?.dataset.source === focusedBlock.dataset.source &&
					replacement.dataset.format === focusedBlock.dataset.format) {
					replacement.querySelector(".chat-copy").focus({ preventScroll: true });
				}
			}
		}

		#appendModel(container, model) {
			if (typeof model !== "string" || !model.trim()) return;
			const label = this.#document.createElement("small");
			label.className = "chat-reply-model";
			label.textContent = "Model · " + model;
			container.append(label);
		}

		append(container, text, model) {
			const round = this.#document.createElement("div");
			container.append(round);
			this.render(round, text);
			this.#appendModel(container, model);
			return round;
		}

		panelProgress(container) {
			const doc = this.#document;
			const panel = doc.createElement("section");
			panel.className = "chat-panel-progress";
			panel.setAttribute("aria-label", "Expert Panel progress");
			const title = doc.createElement("strong");
			title.textContent = "Expert Panel";
			const summary = doc.createElement("span");
			summary.setAttribute("role", "status");
			const bar = doc.createElement("progress");
			bar.setAttribute("aria-label", "Expert requests finished");
			const list = doc.createElement("ul");
			panel.append(title, summary, bar, list);
			const labels = { checking: "Checking availability…", working: "Working…", preparing: "Loading model…",
				answered: "Answered", skipped: "Busy · skipped", failed: "Failed" };
			return experts => {
				if (!experts) { panel.remove(); return; }
				if (!panel.parentNode) container.append(panel);
				const active = experts.filter(expert => expert.state !== "skipped");
				const finished = active.filter(expert => expert.state === "answered" || expert.state === "failed").length;
				const checking = active.some(expert => expert.state === "checking");
				const text = checking ? "Checking availability…" : active.length ? `${finished} of ${active.length} finished` : "All experts busy";
				if (summary.textContent !== text) summary.textContent = text;
				bar.hidden = !active.length;
				bar.max = active.length || 1;
				if (checking) bar.removeAttribute("value");
				else bar.value = finished;
				list.replaceChildren(...experts.map(({ model, state, percent }) => {
					const row = doc.createElement("li");
					const name = doc.createElement("span");
					name.textContent = model;
					const status = doc.createElement("small");
					status.dataset.state = state;
					status.textContent = state === "downloading" ? `Downloading · ${percent}%` : labels[state];
					row.append(name, status);
					return row;
				}));
				this.#onLayoutChange?.();
			};
		}

		reasoning(container, text = "") {
			const details = this.#document.createElement("details");
			details.className = "chat-reasoning";
			const summary = this.#document.createElement("summary");
			summary.textContent = "Model reasoning";
			const body = this.#document.createElement("pre");
			const content = this.#document.createTextNode(text);
			body.append(content);
			details.append(summary, body);
			details.hidden = !text;
			container.prepend(details);
			return {
				append(chunk) {
					content.appendData(chunk);
					details.hidden = false;
				},
				replace(value) {
					content.data = value;
					details.hidden = !value;
				}
			};
		}

		// Coalesce tokens into one repaint per frame. Each committed message keeps its own round.
		stream(container, onRender) {
			const view = this.#document.defaultView;
			let round;
			let draft = "";
			let frame = 0;
			const cancelFrame = () => {
				view.cancelAnimationFrame(frame);
				frame = 0;
			};
			const flush = model => {
				cancelFrame();
				if (this.#lifetime.signal.aborted) return;
				if (draft) {
					if (round) this.render(round, draft);
					else round = this.append(container, draft);
					if (model) this.#appendModel(container, model);
				} else {
					round?.remove();
					round = undefined;
				}
				onRender?.();
			};
			return {
				update(text) { draft = text; if (!frame) frame = view.requestAnimationFrame(() => flush()); },
				flush,
				restart() { draft = ""; flush(); },
				finish(text, model) {
					draft = text;
					flush(model);
					draft = "";
					round = undefined;
				},
				dispose: cancelFrame
			};
		}

		async copyText(text, successMessage, showSource) {
			const { signal } = this.#lifetime;
			if (signal.aborted) return;
			const request = ++this.#copyRequest;
			clearTimeout(this.#copyNoticeTimer);
			if (this.#status) this.#status.textContent = "";
			let copied = false;
			try {
				await this.#document.defaultView.navigator.clipboard.writeText(text);
				copied = true;
			} catch {
				if (signal.aborted || request !== this.#copyRequest) return;
				// Local files and browsers with restricted clipboard access can still support a native copy command.
				const active = this.#document.activeElement;
				const selection = this.#document.getSelection();
				const ranges = Array.from({ length: selection?.rangeCount ?? 0 }, (_, index) => selection.getRangeAt(index).cloneRange());
				const input = this.#document.createElement("textarea");
				input.className = "chat-copy-input";
				input.value = text;
				input.readOnly = true;
				input.tabIndex = -1;
				this.#document.body.append(input);
				try {
					input.focus({ preventScroll: true });
					input.select();
					copied = this.#document.execCommand("copy");
				} catch { /* Report a failed copy without interrupting the conversation. */ }
				finally {
					input.remove();
					active?.focus({ preventScroll: true });
					selection?.removeAllRanges();
					for (const range of ranges) selection.addRange(range);
				}
			}
			if (signal.aborted || request !== this.#copyRequest) return;
			if (!copied) showSource?.();
			if (!this.#status) return;
			this.#status.textContent = copied ? successMessage : "Unable to copy. Select the source and copy it manually.";
			this.#status.toggleAttribute("data-error", !copied);
			this.#copyNoticeTimer = setTimeout(() => { this.#status.textContent = ""; }, 4000);
		}

		#onCopyClick = event => {
			const block = event.target.closest?.(".chat-copy")?.closest(".chat-code");
			const round = block?.closest(".chat-round");
			const state = this.#replyRendering.get(round);
			if (!state) return;
			const text = block.dataset.source;
			const format = block.dataset.format;
			void this.copyText(text, format ? format + " source copied." : "Code copied.", () => {
				if (!format) return;
				const fallback = block.querySelector(".chat-diagram-fallback");
				if (fallback?.hidden) {
					state.manualSources.add(format + ":" + text);
					fallback.querySelector(".chat-diagram-note").hidden = true;
					fallback.hidden = false;
				}
			});
		};

		#onImageError = event => {
			const image = event.target;
			if (!image.matches?.(".chat-diagram-preview")) return;
			const block = image.closest(".chat-diagram");
			const round = block.closest(".chat-round");
			const state = this.#replyRendering.get(round);
			if (!state) return;
			state.previews.set(block.dataset.format + ":" + block.dataset.source, null);
			image.hidden = true;
			const fallback = block.querySelector(".chat-diagram-fallback");
			fallback.querySelector(".chat-diagram-note").hidden = false;
			fallback.hidden = false;
		};

		#diagramPreview(format, source, round, state) {
			const key = format + ":" + source;
			if (state.previews.has(key)) return state.previews.get(key);
			if (format === "Mermaid") {
				state.previews.set(key, undefined);
				this.#mermaidPreview(source).catch(() => null).then(preview => {
					if (this.#lifetime.signal.aborted) return;
					state.previews.set(key, preview || null);
					if (this.#container.contains(round)) {
						this.render(round, state.text);
						this.#onLayoutChange?.();
					}
				});
				return;
			}
			let preview;
			try { preview = svgPreview(source); }
			catch { /* Show the source when XML parsing or serialization fails. */ }
			state.previews.set(key, preview || null);
			return state.previews.get(key);
		}

		#requestMermaid(frame, message) {
			const { signal } = this.#lifetime;
			signal.throwIfAborted();
			return new Promise((resolve, reject) => {
				const { port1, port2 } = new MessageChannel();
				const close = () => {
					clearTimeout(timer);
					signal.removeEventListener("abort", abort);
					port1.close();
					port2.close();
				};
				const abort = () => {
					close();
					reject(signal.reason);
				};
				const timer = setTimeout(() => {
					close();
					reject(new Error("Mermaid renderer did not respond."));
				}, 20000);
				signal.addEventListener("abort", abort, { once: true });
				port1.onmessage = ({ data }) => {
					close();
					if (data) resolve(data);
					else reject(new Error("Mermaid could not render the diagram."));
				};
				try { frame.contentWindow.postMessage(message, "*", [port2]); }
				catch (error) {
					close();
					reject(error);
				}
			});
		}

		async #loadMermaidFrame() {
			const { signal } = this.#lifetime;
			const runtime = await this.#loadMermaidSource?.();
			signal.throwIfAborted();
			if (!runtime) throw new Error("Mermaid runtime is unavailable.");
			const nonce = Array.from(crypto.getRandomValues(new Uint32Array(4)), value => value.toString(16).padStart(8, "0")).join("");
			const frame = this.#mermaidFrame = this.#document.createElement("iframe");
			frame.className = "chat-mermaid-renderer";
			frame.setAttribute("sandbox", "allow-scripts");
			frame.setAttribute("aria-hidden", "true");
			frame.tabIndex = -1;
			// Mermaid needs a document to measure labels. Give it an opaque origin with no network access.
			const policy = "default-src 'none'; script-src 'nonce-" + nonce +
				"'; style-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'";
			frame.srcdoc = '<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="' + policy +
				'"><script nonce="' + nonce + '">(' + startMermaidFrame.toString() + ')();<\/script><body></body>';
			try {
				await new Promise((resolve, reject) => {
					const abort = () => reject(signal.reason);
					signal.addEventListener("abort", abort, { once: true });
					frame.addEventListener("load", () => {
						signal.removeEventListener("abort", abort);
						resolve();
					}, { once: true, signal });
					this.#document.body.append(frame);
				});
				await this.#requestMermaid(frame, { runtime });
				return frame;
			} catch (error) {
				frame.remove();
				this.#mermaidFrame = undefined;
				throw error;
			}
		}

		async #mermaidPreview(source) {
			this.#mermaidReady ??= this.#loadMermaidFrame().catch(error => {
				this.#mermaidReady = undefined;
				throw error;
			});
			const svg = await this.#requestMermaid(await this.#mermaidReady, { source });
			return svgPreview(svg, "Mermaid diagram");
		}
	};
})();
