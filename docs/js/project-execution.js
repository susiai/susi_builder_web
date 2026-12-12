"use strict";

// One context per reply. A robot's Mind and an app are both project directories.
// The caller owns the run lease and closes the context even after a stopped reply.
function createProjectExecutionContext({ vfs, root, guard, review, onStatus, bash = true }) {
	if (!guard || !isVfsPreviewFolder(root) || root === "/" || root.startsWith("/.webstation/")) {
		throw new Error("Choose a project and an active run.");
	}
	const robot = !!guard.robotId;
	const onFileChanges = robot ? review?.acceptCommitted : undefined;
	const fence = Object.freeze(onFileChanges ? { ...guard, reviewId: crypto.randomUUID() } : { ...guard });
	const snapshotReview = robot ? undefined : review;
	const guidance = (robot
		? "Your project is your Mind folder. Use ./plan.md, ./knowledge/ for notes and ./workspace/ for programs and results. Leave ./instructions.md unchanged."
		: "Use ./index.html and ./assets/style.css for app files.") +
		" Your working directory (./) is already the project root. Use the same relative paths across tools without a parent folder prefix." +
		" Python and JavaScript scripts see this root at /workspace." +
		(bash ? " Each Bash command starts at ~/susi (/home/user/susi), the same root. Keep persistent work here. Native Debian files outside it are shared." : "");
	let usedLinux = false, closed = false;

	async function check(signal) {
		signal.throwIfAborted();
		await vfs.checkRun({ ...fence, signal }, root);
		signal.throwIfAborted();
		if (closed) throw new Error("This project execution has ended.");
	}

	async function files({ signal }) {
		await check(signal);
		return createProjectVfs(vfs, root, { guard: { ...fence, signal, onFileChanges }, review: snapshotReview });
	}

	async function runBash(command, { signal }) {
		await check(signal);
		await loadBuilderScript("linux-client.js");
		const run = () => {
			signal.throwIfAborted();
			if (closed) throw new Error("This project execution has ended.");
			usedLinux = true;
			return susiLinuxClient.run(vfs, root, command, { guard: fence, signal, onFileChanges, status(message) {
				if (!signal.aborted) onStatus?.(message);
			} });
		};
		return snapshotReview ? snapshotReview.trackProject(run) : run();
	}

	async function close() {
		if (closed) return;
		closed = true;
		if (usedLinux) {
			try { await susiLinuxClient.finishRun(vfs, root, fence); }
			catch (error) { console.warn("Closing Linux project session:", error); }
		}
	}

	return { root, guidance, files, runBash: bash ? runBash : undefined, close };
}
