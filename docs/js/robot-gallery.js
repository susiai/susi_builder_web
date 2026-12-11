"use strict";

async function mountRobotGallery(store, list, { home, dialog, empty, signal, notice, initial }) {
	const tiles = new Map(), previews = new Map(), meshes = new Map();
	const createLink = list.querySelector(".workspace-new");
	const uploadTile = list.querySelector(".gallery-upload");
	const repairs = new Map();
	let revision = 0, selected;
	const observer = new IntersectionObserver(entries => {
		for (const { target, isIntersecting } of entries) {
			const tile = previews.get(target);
			if (!tile) continue;
			tile.visible = isIntersecting;
			if (!isIntersecting) {
				tile.draw?.(undefined);
				continue;
			}
			if (!meshes.has(tile.path)) meshes.set(tile.path, readRobotWireframe(store.vfs, tile.path, tile.agent.name));
			meshes.get(tile.path).then(mesh => {
				if (!tile.visible || tile.lifetime.signal.aborted) return;
				tile.draw ??= mountWireframePreview(target, { signal: tile.lifetime.signal });
				tile.draw(mesh);
			}).catch(() => {
				if (tile.lifetime.signal.aborted) return;
				observer.unobserve(target);
				target.replaceWith(robotElement("small", "Wireframe unavailable"));
			});
		}
	});

	function removeTile(tile) {
		tile.lifetime.abort();
		observer.unobserve(tile.canvas);
		previews.delete(tile.canvas);
		tile.item.remove();
	}

	function createTile(agent, path) {
		const item = robotElement("li", "", "robot-tile");
		const link = robotElement("a");
		link.href = robotUrl(agent.name);
		const artwork = robotElement("span", "", "app-artwork");
		artwork.setAttribute("aria-hidden", "true");
		const canvas = robotElement("canvas");
		artwork.append(canvas);
		link.append(artwork, robotElement("strong", agent.name));
		const tile = { agent, item, path, canvas, lifetime: new AbortController() };
		if (dialog) {
			const controls = robotElement("div", "", "app-tile-controls");
			const pin = tile.pin = robotElement("button", "", "app-pin");
			pin.type = "button";
			pin.onclick = async () => {
				const pinned = pin.getAttribute("aria-pressed") !== "true";
				pin.disabled = true;
				try {
					await store.setPinned(agent, pinned);
					await refresh();
					notice(pinned ? "Pinned " + agent.name + " to Home." : "Unpinned " + agent.name + " from Home.");
				} catch (error) { notice(error.message || String(error)); }
				finally { pin.disabled = false; }
			};
			const remove = robotElement("button", "", "app-delete");
			remove.type = "button";
			remove.title = "Delete robot";
			remove.setAttribute("aria-label", "Delete " + agent.name);
			const icon = robotElement("img");
			icon.alt = "";
			icon.src = "icons/action-edit-delete.svg";
			icon.width = icon.height = 18;
			remove.append(icon);
			remove.onclick = () => {
				selected = agent;
				dialog.querySelector("strong").textContent = store.root(agent.name);
				dialog.querySelector('[role="alert"]').textContent = "";
				dialog.showModal();
			};
			controls.append(pin, remove);
			item.append(controls);
		}
		item.append(link);
		if (dialog) {
			const actions = robotElement("footer");
			actions.setAttribute("role", "group");
			actions.setAttribute("aria-label", "Actions for " + agent.name);
			const automation = robotElement("a", "Automation");
			automation.href = "robot_build_automation.html?" + new URLSearchParams({ name: agent.name });
			automation.title = "Open Automation for " + agent.name;
			const soul = robotElement("a", "Soul");
			soul.href = "app_build_codestudio.html?" + new URLSearchParams({ file: store.root(agent.name) + "Mind/instructions.md" });
			soul.title = "Open the robot’s Mind instructions in Code Studio";
			const run = robotElement("a", "Run");
			run.href = robotUrl(agent.name);
			run.title = "Open the dashboard for " + agent.name;
			const extract = createZipDownloadButton("Soul Extraction", "Soul extraction for " + agent.name);
			bindSoulExtraction(extract, store, () => agent, notice);
			actions.append(automation, soul, run, extract);
			item.append(actions);
		}
		previews.set(canvas, tile);
		observer.observe(canvas);
		return tile;
	}

	function showRepairs(entries) {
		const present = new Set();
		for (const { name, problem } of entries) {
			present.add(name);
			let tile = repairs.get(name);
			if (!tile) {
				tile = robotElement("li", "", "robot-tile robot-repair");
				const link = robotElement("a", "Open agent.json");
				link.href = "app_build_codestudio.html?" + new URLSearchParams({ file: store.definitionPath(name) });
				link.setAttribute("aria-label", "Open agent.json for " + name);
				tile.append(robotElement("strong", name), robotElement("b", "Unreadable definition"), robotElement("p"), link);
				repairs.set(name, tile);
				list.insertBefore(tile, createLink?.closest("li") ?? createLink);
			}
			tile.querySelector("p").textContent = problem;
		}
		for (const [name, tile] of repairs) {
			if (!present.has(name)) { tile.remove(); repairs.delete(name); }
		}
	}

	async function refresh(agents) {
		const id = ++revision;
		const all = agents ?? await store.instances({ includeDamaged: !home });
		if (signal.aborted || id !== revision) return;
		const visible = all.filter(agent => agent.data && (!home || agent.data.pinned === true));
		if (!home) showRepairs(all.filter(agent => agent.problem));
		const ids = new Set(visible.map(agent => agent.data.instanceId));
		for (const [key, tile] of tiles) {
			if (!ids.has(key)) { removeTile(tile); tiles.delete(key); }
		}
		let previous = null;
		for (const agent of visible) {
			const key = agent.data.instanceId, path = robotWireframePath(agent);
			let tile = tiles.get(key);
			if (!tile || tile.path !== path || tile.agent.name !== agent.name ||
				tile.agent.data.robot?.wireframeRevision !== agent.data.robot?.wireframeRevision) {
				if (tile) removeTile(tile);
				if (agent.data.robot?.wireframeRevision) meshes.delete(path);
				tiles.set(key, tile = createTile(agent, path));
			}
			if (tile.pin) {
				const pinned = agent.data.pinned === true;
				tile.pin.setAttribute("aria-pressed", String(pinned));
				tile.pin.title = pinned ? "Unpin from Home" : "Pin to Home";
				tile.pin.setAttribute("aria-label", pinned ? "Unpin " + agent.name + " from Home" : "Pin " + agent.name + " to Home");
			}
			const next = previous ? previous.nextElementSibling : list.firstElementChild;
			if (next !== tile.item) list.insertBefore(tile.item, next);
			previous = tile.item;
		}
		if (home) home.hidden = !visible.length;
		if (empty) empty.hidden = Boolean(visible.length || repairs.size);
	}

	if (uploadTile) mountGalleryUpload(uploadTile, async file => {
		const notes = [];
		const name = await importRobotSoul(store, file, notes);
		await refresh();
		notice(["Imported " + name + ".", ...notes].join(" "));
	}, notice, signal);

	if (dialog) {
		const form = dialog.querySelector("form"), cancel = dialog.querySelector('[type="button"]'), confirm = form.querySelector('[type="submit"]');
		cancel.onclick = () => dialog.close();
		dialog.addEventListener("cancel", event => { if (confirm.disabled) event.preventDefault(); }, { signal });
		form.onsubmit = async event => {
			event.preventDefault();
			if (!dialog.open || confirm.disabled || signal.aborted) return;
			const target = selected;
			confirm.disabled = cancel.disabled = true;
			try {
				await store.deleteInstance(target);
				dialog.close();
				await refresh();
				notice("Deleted " + target.name + ".");
				createLink.focus();
			} catch (error) {
				const message = error.message || String(error);
				if (dialog.open) dialog.querySelector('[role="alert"]').textContent = message;
				else notice(message);
			} finally { confirm.disabled = cancel.disabled = false; }
		};
	}
	const update = () => refresh().catch(error => notice(error.message || String(error)));
	store.channel?.addEventListener("message", ({ data }) => {
		if (data?.type === "robot-wireframe" && data.path) {
			meshes.delete(data.path);
			for (const [key, tile] of tiles) {
				if (tile.path === data.path) { removeTile(tile); tiles.delete(key); }
			}
		}
		if (["robot-created", "robot-renamed", "robot-deleted", "robot-pinned", "robot-wireframe"].includes(data?.type)) update();
	}, { signal });
	window.addEventListener("focus", update, { signal });
	window.addEventListener("pageshow", event => { if (event.persisted) update(); }, { signal });
	signal.addEventListener("abort", () => {
		revision++;
		observer.disconnect();
		for (const tile of tiles.values()) removeTile(tile);
		dialog?.close();
		if (home) home.hidden = true;
	}, { once: true });
	await refresh(initial);
}
