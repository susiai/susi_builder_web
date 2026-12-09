"use strict";

// Each connected Builder chat consumes one queued reading per idle turn.
const chatSensorInput = {
	sources: WorkstationToolRegistry.sensorSources(),

	open(vfs, source, onChange, signal, chatKey) {
		const label = this.sources.get(source);
		if (!label) throw new Error("Unknown sensor.");
		const queue = new SensorDeliveryQueue(vfs, source);
		queue.reserveForChat(signal, chatKey);
		const settings = new WorkspaceConfigStore(vfs);
		const eligible = row => chatReadingAvailable(row) && !row.skippedChats?.includes(chatKey);
		queue.addEventListener("change", onChange, { signal });
		window.addEventListener("focus", onChange, { signal });
		queue.maintain(signal);
		return {
			async next() {
				for (;;) {
					signal.throwIfAborted();
					const reading = (await queue.retained()).find(eligible);
					if (!reading) return;
					const { id, sensor, text, imagePath } = reading;
					if (source !== sensor || typeof text !== "string" || !id) throw new Error("Invalid sensor reading.");
					const config = await settings.read();
					const entry = await sensorInputEntry(reading, sensorPrompt(sensor, config.pages?.sensorPrompts), signal);
					if (imagePath) {
						entry.attachments = await queue.imageAttachments(reading, signal);
						if (!entry.attachments) {
							if ((await queue.retained()).find(eligible)?.id !== id) continue;
							throw new Error("The queued snapshot is unavailable.");
						}
					}
					return {
						entry,
						// The queue head and the destination conversation change in one transaction.
						async commit(path, updateChat) {
							try {
								return await vfs.fileSystem.updateWithFile(path, previous => {
									if (chatKey && sensorLogUnfinished(JSON.parse(previous ?? "[]"))) {
										throw Object.assign(new Error("Conversation is busy."), { code: "ESENSORBUSY" });
									}
									return updateChat(previous);
								}, { action: "update", path: queue.path,
									update(source) {
										signal.throwIfAborted();
										const rows = JSON.parse(source ?? "[]");
										const first = rows.find(eligible);
										if (first?.id !== id) {
											throw Object.assign(new Error("Reading already handled."), { code: "ESTALE" });
										}
										first.deliveredTo = path;
										return JSON.stringify(rows);
									} });
							} catch (error) {
								if (error.code !== "ESENSORBUSY") throw error;
								await vfs.update(queue.path, previous => {
									const rows = JSON.parse(previous ?? "[]");
									const row = rows.find(item => item.id === id);
									if (row) queue.markBusy(row, { chats: [chatKey], agents: [] });
									return JSON.stringify(rows);
								});
								queue.changed();
								throw Object.assign(error, { code: "ESTALE" });
							}
						},
						acknowledge: () => queue.changed()
					};
				}
			}
		};
	}
};
