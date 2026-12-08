"use strict";

async function mountAgentDefinitionForm(root, library) {
	const list = root.querySelector("[data-agent-list]");
	const editor = root.querySelector("[data-agent-editor]");
	const form = editor.form;
	const fields = [...form.querySelectorAll("textarea[name]")];
	const save = form.querySelector('[type="submit"]');
	const reset = form.querySelector("[data-restore-definition]");
	const status = form.querySelector('[role="status"]');
	const drafts = new Map();
	const originals = new Map();
	let current, selection;
	function notice(text, error = false) {
		status.textContent = text;
		status.toggleAttribute("data-error", error);
	}
	const active = () => fields.filter(input => Object.hasOwn(current, input.name));
	const changes = () => Object.fromEntries(active().filter(input => input.value !== current[input.name])
		.map(input => [input.name, input.value]));
	function edited() {
		for (const input of active()) {
			const token = current.name === "coding" && (input.name === "systemPrompt" ? "<file>" :
				input.name === "selectedTextInstructions" ? "<marked>" : "");
			const required = input.name === "systemPrompt" && ["chat-title", "chat-summary"].includes(current.name);
			input.setCustomValidity(token && !input.value.includes(token) ? `Include the ${token} placeholder.` :
				required && !input.value.trim() ? "Enter a system prompt." : "");
		}
		save.disabled = !Object.keys(changes()).length;
		notice("");
	}
	async function select(name) {
		if (current) drafts.set(current.name, changes());
		current = undefined;
		selection = name;
		editor.disabled = true;
		for (const input of fields) input.value = "";
		notice("Loading definition…");
		try {
			const definition = originals.get(name) ?? await library.read(name);
			if (selection !== name) return;
			originals.set(name, definition);
			current = definition;
			const values = { ...definition, ...drafts.get(name) };
			for (const input of fields) {
				input.disabled = !Object.hasOwn(definition, input.name);
				input.closest("label").hidden = input.disabled;
				input.value = values[input.name] ?? "";
			}
			editor.disabled = false;
			reset.disabled = name !== "chat" && !Object.hasOwn(library.defaults, name);
			edited();
		} catch (error) {
			if (selection === name) notice(error.message || String(error), true);
		}
	}
	if (list) {
		const systemRows = list.querySelector("[data-system-agents]");
		const userRows = list.querySelector("[data-user-agents]");
		const deleteButton = list.querySelector("[data-delete-agent]").content.firstElementChild;
		async function removeRow(name, row) {
			if (list.disabled || !confirm(`Delete the user definition ${name} from configuration?`)) return;
			list.disabled = true;
			try {
				await library.remove(name);
				row.remove();
				drafts.delete(name);
				originals.delete(name);
				if (selection === name) {
					current = undefined;
					first.checked = true;
					await select(first.value);
				}
				if (current) notice(`Deleted definition ${name}.`);
			} catch (error) {
				notice(error.message || String(error), true);
			} finally {
				list.disabled = false;
				if (!row.isConnected) list.querySelector("input:checked")?.focus();
			}
		}
		function addRow(name) {
			const row = document.createElement("li");
			const card = document.createElement("div");
			card.className = "settings-card";
			const label = document.createElement("label");
			const radio = document.createElement("input");
			Object.assign(radio, { type: "radio", name: "definition", value: name });
			label.append(name, radio);
			card.append(label);
			row.append(card);
			const system = library.isSystem(name);
			(system ? systemRows : userRows).append(row);
			if (!system && !AgentDefinition.isAutomation(name)) {
				const button = deleteButton.cloneNode(true);
				button.title = `Delete ${name}`;
				button.setAttribute("aria-label", button.title);
				button.addEventListener("click", () => removeRow(name, row));
				card.append(button);
			}
			radio.addEventListener("change", () => select(name));
			return radio;
		}
		for (const name of library.names()) addRow(name);
		const first = systemRows.querySelector("input");
		first.checked = true;
		const create = list.querySelector("[data-new-agent]");
		create.addEventListener("submit", async event => {
			event.preventDefault();
			if (list.disabled || !create.reportValidity()) return;
			const name = create.elements.namedItem("name").value;
			list.disabled = true;
			try {
				const definition = await library.create(name);
				originals.set(name, definition);
				const radio = addRow(name);
				radio.checked = true;
				create.reset();
				await select(name);
				fields[0].focus();
				notice(`Created definition ${name}.`);
			} catch (error) {
				notice(error.message || String(error), true);
			} finally {
				list.disabled = false;
			}
		});
		list.disabled = false;
		await select(first.value);
	} else {
		await select("chat");
	}
	form.addEventListener("input", event => {
		if (current && fields.includes(event.target)) edited();
	});
	reset.addEventListener("click", () => {
		const defaults = current.name === "chat" ? WorkspaceConfigStore.defaultChatProfile : library.defaults[current.name];
		for (const input of active()) input.value = defaults[input.name];
		edited();
		fields[0].focus();
	});
	form.addEventListener("submit", async event => {
		event.preventDefault();
		if (!current || editor.disabled || list?.disabled || save.disabled || !form.reportValidity()) return;
		editor.disabled = true;
		if (list) list.disabled = true;
		try {
			current = await library.save(current, changes());
			originals.set(current.name, current);
			drafts.delete(current.name);
			for (const input of active()) input.value = current[input.name];
			edited();
			notice(`Saved profile ${current.name}.`);
		} catch (error) {
			notice(error.message || String(error), true);
		} finally {
			editor.disabled = false;
			if (list) list.disabled = false;
		}
	});
}
