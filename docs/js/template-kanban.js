(globalThis.document?.currentScript?.susiSource || (run => run.call(globalThis)))(function () { /* susi source */
"use strict";

(async () => {
	const app = document.getElementById("kanban-app");
	const lanes = app.querySelector(".kb-columns");
	const status = app.querySelector('[role="status"]');
	const dialog = app.querySelector("dialog");
	const form = dialog.querySelector("form");
	const filters = app.querySelector(".kb-filters");
	const picker = app.querySelector('[type="file"]');
	const archiveButton = app.querySelector('[data-action="archive"]');
	const reload = app.querySelector('[data-action="reload"]');
	const files = window.susi?.files;
	const path = "kanban.json";
	const storageKey = files ? null : "susi-kanban:" + location.pathname.replace(/[^/]*$/, path);
	let board, original = null, stored = null;
	let archived = false, dragging, onSubmit;
	let writes = Promise.resolve(), saveError = "", invalidSavedBoard = false;

	function node(tag, text) {
		const el = document.createElement(tag);
		if (text !== undefined) el.textContent = text;
		return el;
	}
	function button(label, click) {
		const el = node("button", label);
		el.type = "button";
		el.addEventListener("click", click);
		return el;
	}
	function input(type, value) {
		const el = node("input");
		el.type = type;
		el.value = value;
		return el;
	}
	function field(label, control) {
		const el = node("label", label);
		el.append(control);
		return el;
	}
	function option(value, label) {
		return new Option(label, value);
	}
	function validate(text) {
		const value = JSON.parse(text);
		const ids = new Set();
		function unique(id) {
			if (typeof id !== "string" || !id || ids.has(id)) return false;
			ids.add(id);
			return true;
		}
		const named = text => typeof text === "string" && Boolean(text.trim());
		function validCard(c) {
			return c && unique(c.id) && named(c.title) && typeof c.description === "string" &&
				typeof c.assignee === "string" && typeof c.due === "string" && (!c.due || /^\d{4}-\d{2}-\d{2}$/.test(c.due) &&
					input("date", c.due).value === c.due) && typeof c.archived === "boolean" &&
				Array.isArray(c.labels) && c.labels.every(named) && Array.isArray(c.checklist) &&
				c.checklist.every(item => item && named(item.text) && typeof item.done === "boolean");
		}
		if (value?.version !== 1 || !Array.isArray(value.columns) || !value.columns.length ||
			!value.columns.every(col => col && unique(col.id) && named(col.name) &&
				(col.limit === null || Number.isSafeInteger(col.limit) && col.limit > 0) &&
				Array.isArray(col.cards) && col.cards.every(validCard))) throw new Error("Choose a valid version 1 Kanban board.");
		return value;
	}
	function serialize() { return JSON.stringify(board, null, 2) + "\n"; }
	function announce(message) { status.textContent = message; }
	function failed(error) {
		saveError = error.message || String(error);
		reload.hidden = false;
		announce("Board edits are unsaved. " + saveError + " Export JSON to keep your edits, or reload the saved board.");
	}
	function save(message) {
		render();
		const text = serialize();
		writes = writes.then(async () => {
			if (saveError) throw new Error(saveError);
			if (files) original = await files.writeFile(path, text, { ifUnchanged: original });
			else {
				function write() {
					if (localStorage.getItem(storageKey) !== stored) throw new Error("Another tab changed this board.");
					localStorage.setItem(storageKey, text);
					stored = text;
				}
				if (navigator.locks) await navigator.locks.request(storageKey, write);
				else write();
			}
			announce(message);
		}).catch(failed);
	}
	async function load() {
		app.inert = true;
		try {
			await writes;
			let text = app.dataset.seed;
			let storageAvailable = true;
			invalidSavedBoard = false;
			if (files) {
				try { original = await files.readFile(path); text = await original.text(); }
				catch (error) { if (error.code !== "ENOENT") throw error; original = null; }
			} else {
				try { stored = localStorage.getItem(storageKey); }
				catch { storageAvailable = false; }
				if (stored !== null) text = stored;
				else if (/^https?:$/.test(location.protocol)) {
					const response = await fetch(path, { cache: "no-cache" });
					if (response.ok) text = await response.text();
					else if (response.status !== 404) throw new Error("Could not open " + path + ".");
				}
			}
			try { board = validate(text); }
			catch (error) { invalidSavedBoard = true; throw error; }
			saveError = "";
			reload.hidden = true;
			render();
			announce(files ? "Changes save to kanban.json." : storageAvailable ? "Changes save in this browser." : "Browser storage is unavailable. Use Export JSON to keep changes.");
		} catch (error) {
			board ??= validate(app.dataset.seed);
			render();
			failed(error);
		} finally { app.inert = false; }
	}

	function choices(select, values, all) {
		const previous = select.value;
		select.replaceChildren(option("", all), ...[...new Set(values)].sort().map(v => option(v, v)));
		if (values.includes(previous)) select.value = previous;
	}
	function dateAt(offset) {
		const d = new Date();
		d.setDate(d.getDate() + offset);
		return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join("-");
	}
	function render() {
		const focusKey = document.activeElement?.dataset.focus;
		const cards = board.columns.flatMap(col => col.cards);
		const visible = cards.filter(card => card.archived === archived);
		const select = name => filters.querySelector('[name="' + name + '"]');
		choices(select("label"), visible.flatMap(c => c.labels), "All labels");
		choices(select("assignee"), visible.map(c => c.assignee).filter(Boolean), "All assignees");
		const query = select("search").value.trim().toLowerCase(), label = select("label").value;
		const assignee = select("assignee").value, due = select("due").value;
		const today = dateAt(0), week = dateAt(7);
		function matches(c) {
			const dates = { late: c.due && c.due < today, today: c.due === today, week: c.due > today && c.due <= week, none: !c.due };
			return c.archived === archived && (!due || dates[due]) && (!label || c.labels.includes(label)) &&
				(!assignee || c.assignee === assignee) && (!query || [c.title, c.description, c.assignee, ...c.labels, ...c.checklist.map(i => i.text)]
					.some(text => text.toLowerCase().includes(query)));
		}
		archiveButton.textContent = archived ? "Back to board" : "Archive (" + (cards.length - visible.length) + ")";
		archiveButton.setAttribute("aria-pressed", String(archived));
		lanes.replaceChildren();
		for (const col of board.columns) {
			const lane = node("section");
			lane.dataset.column = col.id;
			const active = col.cards.filter(c => !c.archived).length;
			const shown = col.cards.filter(matches);
			const header = node("header"), heading = node("h3", col.name);
			const count = node("span", archived ? String(shown.length) : col.limit ? active + " / " + col.limit : String(active));
			count.className = "kb-count";
			count.title = archived ? "Archived cards shown" : col.limit ? "Active cards / work-in-progress limit" : "Active cards";
			header.append(heading, count);
			lane.append(header);
			if (!archived && col.limit && active > col.limit) lane.append(node("strong", "Over limit by " + (active - col.limit)));
			if (!archived) {
				const tools = node("div");
				tools.className = "kb-lane-tools";
				const add = button("Add card", () => editCard(col));
				const edit = button("Edit column", () => editColumn(col));
				add.dataset.focus = "add-" + col.id;
				edit.dataset.focus = "edit-" + col.id;
				edit.setAttribute("aria-label", "Edit column " + col.name);
				tools.append(add, edit);
				lane.append(tools);
			}
			const list = node("ul");
			for (const card of shown) {
				const item = node("li");
				item.dataset.card = card.id;
				item.draggable = !archived;
				const open = button(card.title, () => editCard(col, card));
				open.className = "kb-card-title";
				open.dataset.focus = "card-" + card.id;
				item.append(open);
				if (card.labels.length) {
					const tags = node("div");
					tags.className = "kb-tags";
					for (const tag of card.labels) tags.append(node("span", tag));
					item.append(tags);
				}
				const details = [card.assignee, card.due && "Due " + card.due, card.checklist.length ?
					card.checklist.filter(i => i.done).length + "/" + card.checklist.length + " complete" : ""].filter(Boolean);
				if (details.length) item.append(node("small", details.join(" · ")));
				list.append(item);
			}
			lane.append(list);
			if (!shown.length) lane.append(node("p", query || label || assignee || due ? "No matching cards" : archived ? "No archived cards" : "No cards"));
			lanes.append(lane);
		}
		if (focusKey) [...lanes.querySelectorAll("[data-focus]")].find(el => el.dataset.focus === focusKey)?.focus();
	}

	function openForm(title, fields, action, submit, extra = []) {
		const heading = node("h3", title);
		heading.id = "kb-dialog-title";
		const actions = node("div");
		actions.className = "kb-actions";
		const ok = node("button", action);
		ok.type = "submit";
		actions.append(ok, button("Cancel", () => dialog.close()), ...extra);
		form.replaceChildren(heading, ...fields, actions);
		onSubmit = submit;
		if (!dialog.open) dialog.showModal();
	}
	form.addEventListener("submit", event => {
		event.preventDefault();
		onSubmit();
	});
	function editColumn(col) {
		const name = input("text", col?.name || "");
		name.required = true;
		const limit = input("number", col?.limit ?? "");
		limit.min = "1"; limit.max = String(Number.MAX_SAFE_INTEGER);
		const position = node("select");
		const size = board.columns.length + (col ? 0 : 1);
		for (let i = 0; i < size; i++) position.add(option(String(i), String(i + 1)));
		position.value = String(col ? board.columns.indexOf(col) : size - 1);
		const fields = [field("Column name", name), field("Work-in-progress limit (optional)", limit),
			field("Column position (left to right)", position)];
		const actions = [];
		if (col && size > 1) actions.push(button("Remove column…", () => removeColumn(col)));
		if (col && size === 1) fields.push(node("small", "Add another column before removing this one."));
		openForm(col ? "Edit column" : "Add column", fields, "Save column", () => {
			if (!name.value.trim()) { name.focus(); return; }
			const target = col || { id: newId(), cards: [] };
			if (col) board.columns.splice(board.columns.indexOf(col), 1);
			target.name = name.value.trim(); target.limit = limit.value ? Number(limit.value) : null;
			board.columns.splice(Number(position.value), 0, target);
			dialog.close(); save("Column saved.");
		}, actions);
	}
	function removeColumn(col) {
		const destination = node("select");
		const count = col.cards.length;
		const fields = [node("p", "Remove “" + col.name + "” from the board?")];
		if (count) {
			destination.required = true;
			destination.add(option("", "Choose a column"));
			for (const target of board.columns) {
				if (target !== col) destination.add(option(target.id, target.name));
			}
			fields.push(node("p", "All cards in this column will move, including archived cards."));
			fields.push(field("Move cards to", destination));
		}
		openForm("Remove column", fields, count ? "Move cards and remove column" : "Remove column", () => {
			if (count) {
				const target = board.columns.find(column => column !== col && column.id === destination.value);
				if (!target) { destination.reportValidity(); return; }
				target.cards = target.cards.concat(col.cards);
			}
			board.columns.splice(board.columns.indexOf(col), 1);
			dialog.close();
			save("Removed “" + col.name + "”.");
		});
		if (count) destination.focus();
		else form.querySelector('[type="submit"]').focus();
	}
	function newId() {
		return Array.from(crypto.getRandomValues(new Uint32Array(4)), n => n.toString(16).padStart(8, "0")).join("");
	}
	function moveCard(from, card, to, before) {
		if (before === card) return;
		if (from) from.cards.splice(from.cards.indexOf(card), 1);
		to.cards.splice(before ? to.cards.indexOf(before) : to.cards.length, 0, card);
	}
	function editCard(col, card) {
		const title = input("text", card?.title || "");
		title.required = true;
		const desc = node("textarea"); desc.value = card?.description || "";
		const labels = input("text", card?.labels.join(", ") || "");
		const assignee = input("text", card?.assignee || ""), due = input("date", card?.due || "");
		const checks = node("fieldset"); checks.append(node("legend", "Checklist"));
		const rows = node("div");
		function addItem(text, done) {
			const row = node("div");
			row.className = "kb-check";
			const check = input("checkbox", ""); check.checked = done;
			check.setAttribute("aria-label", "Completed");
			const entry = input("text", text); entry.setAttribute("aria-label", "Checklist item");
			row.append(check, entry, button("Remove", () => row.remove()));
			rows.append(row);
			return entry;
		}
		for (const item of card?.checklist || []) addItem(item.text, item.done);
		checks.append(rows, button("Add checklist item", () => addItem("", false).focus()));
		const dest = node("select"), position = node("select");
		for (const lane of board.columns) dest.add(option(lane.id, lane.name));
		dest.value = col.id;
		const destination = () => board.columns.find(c => c.id === dest.value);
		function positions() {
			const others = destination().cards.filter(c => c !== card && c.archived === Boolean(card?.archived));
			position.replaceChildren(...others.map(c => option(c.id, "Before " + c.title)), option("", "Last"));
			const next = card && destination() === col && col.cards.slice(col.cards.indexOf(card) + 1).find(c => c.archived === card.archived);
			position.value = next?.id || "";
		}
		dest.addEventListener("change", positions); positions();
		const fields = [field("Title", title), field("Description", desc), field("Labels (comma-separated)", labels),
			field("Assignee", assignee), field("Due date", due), checks, field("Move to column", dest), field("Position", position)];
		function commit(archive) {
			if (!title.value.trim()) { title.focus(); return; }
			const target = card || { id: newId(), archived: false };
			Object.assign(target, { title: title.value.trim(), description: desc.value, labels: [...new Set(labels.value.split(",").map(s => s.trim()).filter(Boolean))],
				assignee: assignee.value.trim(), due: due.value,
				checklist: [...rows.children].map(row => ({ text: row.children[1].value.trim(), done: row.children[0].checked })).filter(i => i.text) });
			const to = destination();
			moveCard(card && col, target, to, to.cards.find(c => c.id === position.value));
			const wasArchived = target.archived;
			target.archived = archive;
			dialog.close();
			save(wasArchived === archive ? "Card saved." : archive ? "Card archived." : "Card restored.");
		}
		const extra = [];
		if (card) extra.push(button(card.archived ? "Restore card" : "Archive card", () => {
			commit(!card.archived);
		}));
		if (card?.archived) extra.push(button("Delete card…", () => openForm("Delete archived card?", [node("p", card.title)], "Delete permanently", () => {
			col.cards.splice(col.cards.indexOf(card), 1);
			dialog.close(); save("Card deleted.");
		})));
		openForm(card ? card.archived ? "Archived card" : "Edit card" : "New card", fields, "Save card",
			() => commit(Boolean(card?.archived)), extra);
	}

	function dropTarget(event) {
		const lane = event.target.closest("[data-column]");
		if (!dragging || !lane) return;
		const to = board.columns.find(c => c.id === lane.dataset.column);
		const item = event.target.closest("[data-card]");
		let before;
		if (item) {
			const target = to.cards.find(c => c.id === item.dataset.card);
			if (target === dragging.card) return;
			const bounds = item.getBoundingClientRect();
			before = event.clientY < bounds.top + bounds.height / 2 ? target :
				to.cards.slice(to.cards.indexOf(target) + 1).find(c => !c.archived);
		}
		return { to, before };
	}
	lanes.addEventListener("dragstart", event => {
		const item = event.target.closest("[data-card]");
		if (!item || archived) return;
		const from = board.columns.find(c => c.id === item.closest("[data-column]").dataset.column);
		dragging = { from, card: from.cards.find(c => c.id === item.dataset.card) };
		event.dataTransfer.setData("text/plain", dragging.card.title);
		event.dataTransfer.effectAllowed = "move";
	});
	lanes.addEventListener("dragover", event => {
		if (dropTarget(event)) { event.preventDefault(); event.dataTransfer.dropEffect = "move"; }
	});
	lanes.addEventListener("dragend", () => { dragging = null; });
	lanes.addEventListener("drop", event => {
		const target = dropTarget(event);
		if (!target) return;
		event.preventDefault();
		moveCard(dragging.from, dragging.card, target.to, target.before);
		dragging = null;
		save("Card moved to " + target.to.name + ".");
	});
	filters.addEventListener("input", render);
	app.querySelector('[data-action="add-column"]').onclick = () => editColumn();
	archiveButton.onclick = () => { archived = !archived; render(); };
	app.querySelector('[data-action="import"]').onclick = () => picker.click();
	picker.onchange = async () => {
		const file = picker.files[0]; picker.value = "";
		if (!file) return;
		try {
			const imported = validate(await file.text());
			openForm("Replace this board?", [node("p", file.name + " contains " + imported.columns.length + " columns. Export the current board first if you want to keep a copy.")], "Replace board", () => {
				// A confirmed import can replace malformed saved JSON using the version we read.
				if (invalidSavedBoard) { saveError = ""; invalidSavedBoard = false; reload.hidden = true; }
				board = imported; archived = false;
				dialog.close(); save("Imported " + file.name + ".");
			});
		} catch (error) { announce("Import failed. " + error.message); }
	};
	app.querySelector('[data-action="export"]').onclick = () => {
		const url = URL.createObjectURL(new Blob([serialize()], { type: "application/json" }));
		const link = node("a");
		link.href = url; link.download = path;
		app.append(link); link.click(); link.remove();
		setTimeout(() => URL.revokeObjectURL(url), 1000);
	};
	reload.onclick = () => openForm("Reload saved board?", [node("p", "This discards unsaved changes. Export JSON first to keep a copy.")], "Reload", () => {
		dialog.close(); load();
	});
	await load();
})();

/* end susi source */
});
