"use strict";

async function mountSystemPromptForm(form, store) {
	const fields = [...form.querySelectorAll("[data-system-prompt]")];
	const save = form.querySelector('[type="submit"]');
	const reset = form.querySelector('[data-restore-prompts]');
	const status = form.querySelector('[role="status"]');
	function notice(message, error = false) {
		status.textContent = message;
		status.toggleAttribute("data-error", error);
	}

	try {
		let saved = systemPromptSettings.resolve(await store.read());
		const key = input => input.dataset.systemPrompt;
		const changed = input => input.value !== saved[key(input)];
		const setValues = prompts => {
			for (const input of fields) input.value = prompts[key(input)];
		};
		const edited = () => {
			for (const input of fields) {
				const { placeholderToken } = input.dataset;
				input.setCustomValidity(placeholderToken && !input.value.includes(placeholderToken)
					? `Include the ${placeholderToken} placeholder.` :
					input.required && !input.value.trim() ? "Enter a system prompt." : "");
			}
			save.disabled = !fields.some(changed);
			notice("");
		};
		setValues(saved);
		for (const input of fields) input.disabled = false;
		reset.disabled = false;
		edited();
		form.addEventListener("input", edited);
		reset.addEventListener("click", () => {
			setValues(systemPromptSettings.defaults);
			edited();
			fields[0].focus();
		});
		form.addEventListener("submit", async event => {
			event.preventDefault();
			if (save.disabled || !form.reportValidity()) return;
			const changes = Object.fromEntries(fields.filter(changed).map(input => [key(input), input.value]));
			save.disabled = reset.disabled = true;
			for (const input of fields) input.disabled = true;
			try {
				saved = await systemPromptSettings.save(store, changes, saved);
				setValues(saved);
				edited();
				notice("System prompts saved.");
			} catch (error) {
				notice(error.message, true);
			} finally {
				for (const input of fields) input.disabled = false;
				reset.disabled = false;
				save.disabled = !fields.some(changed);
			}
		});
	} catch (error) {
		notice(error.message || "Unable to load the system prompts.", true);
	}
}
