"use strict";

class ConsoleChat {
  #client;
  #markdown;

  constructor(client, markdown) {
    this.#client = client;
    this.#markdown = markdown;
  }

  async suggest(config, instruction, { cwd, signal, onStatus, linux = false, runLinux }) {
    const directory = linux ? "The user is in an interactive Debian Bash session. The SUSI workspace is mounted at /home/user/susi and SUSI /bin at /home/user/.local/bin." : `The current Bash working directory in the virtual file system is ${JSON.stringify(cwd)}. ` +
      "Resolve relative paths in the user's request and in suggested commands from this directory. " +
      "Absolute paths start at the virtual file system root (/).";
    const formatting = "Always put code and shell commands in Markdown code blocks fenced with triple backticks, " +
      "including single-line commands. Put the opening and closing fences on their own lines. " +
      "For Bash commands omit the shell prompt." + (linux ? "" : " The last code block will be inserted into the Bash input line for the user to review.");
    const execution = runLinux && "Use run_linux when the user asks you to execute a task. Each command starts in ~/susi on the running terminal's Debian system. Its workspace files and Linux system changes persist.";
    const messages = [
      { role: "system", content: [config.systemprompt, directory, execution, formatting].filter(Boolean).join("\n\n") },
      { role: "user", content: instruction }
    ];
    let message;
    if (runLinux) {
      await loadBuilderScripts("tool-registry.js", "workstation-tools.js", "agent-settings.js", "agent-runtime.js");
      const settings = await readAgentSettings();
      const registry = new WorkstationToolRegistry({ runLinux });
      const tools = registry.listTools(settings.toolDescriptions).filter(tool => tool.function.name === "run_linux");
      message = await runAgent({ client: this.#client, registry, config, messages, tools, signal,
        maxToolCalls: settings.maxToolCalls, onStatus, onToolStart: () => onStatus?.("Running Linux command…") });
    } else {
      const { options } = this.#client.selectModel(config);
      ({ message } = await this.#client.completeChat({ ...options, signal, onStatus, messages }));
    }
    const text = message.content;
    if (!text?.trim()) return;
    const env = {};
    const tokens = this.#markdown.parse(text.endsWith("\n") ? text : text + "\n", env);
    const lastBlock = tokens.findLast(token => {
      if (token.type !== "fence" || !token.markup.startsWith("`")) return false;
      // Markdown also accepts an unclosed fence. Only a complete block has both delimiter lines in its source range.
      const contentLines = token.content.split("\n").length - 1;
      return token.map[1] - token.map[0] === contentLines + 2;
    });
    return {
      html: this.#markdown.renderer.render(tokens, this.#markdown.options, env),
      command: lastBlock?.content.replace(/\n$/, "")
    };
  }
}

function mountConsoleChat({ terminal, output, getWorkingDirectory, insertDraft, linux = false, runLinux }) {
  const form = document.getElementById("console-chat");
  const toggle = document.getElementById("console-chat-toggle");
  const prompt = document.getElementById("console-chat-prompt");
  const submit = form.querySelector('[type="submit"]');
  const close = form.querySelector('[type="button"]');
  const status = form.querySelector('[role="status"]');
  const result = document.getElementById("console-chat-result");
  const resultOutput = result.querySelector(".prompt-chat-output");
  const inserted = document.getElementById("console-chat-inserted");
  const execute = document.getElementById("linux-chat-execute");
  let markdown;
  let ready = false;
  let request;

  function update() {
    toggle.disabled = !ready || Boolean(request);
    prompt.disabled = toggle.disabled;
    if (execute) execute.disabled = prompt.disabled;
    submit.disabled = prompt.disabled || !prompt.value.trim();
    close.textContent = request ? "Cancel" : "×";
    close.setAttribute("aria-label", request ? "Cancel request" : "Close console chat");
    form.setAttribute("aria-busy", String(Boolean(request)));
    output.inert = Boolean(request);
  }

  function setStatus(text, error = false) {
    status.textContent = text;
    status.toggleAttribute("data-error", error);
  }

  function setOpen(open) {
    form.hidden = !open;
    toggle.setAttribute("aria-expanded", String(open));
    if (open) {
      setStatus("Enter to send · Shift+Enter for a new line");
      prompt.focus();
    } else terminal.focus();
  }

  function cancel() {
    request?.abort();
    request = undefined;
    update();
  }

  function setReady(value) {
    ready = value;
    if (!ready && request) cancel();
    else update();
  }

  toggle.addEventListener("click", () => setOpen(form.hidden));
  close.addEventListener("click", () => {
    if (request) {
      cancel();
      setStatus("Request canceled.");
      prompt.focus();
    } else setOpen(false);
  });
  prompt.addEventListener("input", update);
  form.addEventListener("keydown", event => {
    if (event.isComposing) return;
    if (event.key === "Escape") {
      event.preventDefault();
      close.click();
    } else if (event.target === prompt && event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      if (!submit.disabled && !event.repeat) form.requestSubmit();
    }
  });
  document.addEventListener("keydown", event => {
    if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey || event.key.toLowerCase() !== "i" || result.open) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.repeat || toggle.disabled) return;
    if (!form.hidden && !form.contains(document.activeElement)) prompt.focus();
    else setOpen(form.hidden);
  }, true);
  result.addEventListener("close", () => {
    if (inserted.hidden && !form.hidden && ready) prompt.focus();
    else terminal.focus();
  });

  form.addEventListener("submit", async event => {
    event.preventDefault();
    const instruction = prompt.value.trim();
    if (!ready || request || form.hidden || !instruction) return;
    const cwd = getWorkingDirectory?.();
    const runner = execute?.checked ? runLinux : undefined;
    const controller = request = new AbortController();
    const { signal } = controller;
    update();
    close.focus();
    setStatus("Thinking…");
    try {
      const [config] = await Promise.all([readBuilderModelConfig(), loadBuilderScript("vendor/markdown-it-15.0.3.min.js")]);
      signal.throwIfAborted();
      markdown ??= window.markdownit({ html: false }).disable("image");
      const chat = new ConsoleChat(llmClient.create({ readApiKey: readLLMApiKey }), markdown);
      const reply = await chat.suggest(config, instruction, {
        cwd, signal, linux, runLinux: runner,
        onStatus: text => { if (!signal.aborted) setStatus(text); }
      });
      signal.throwIfAborted();
      if (reply) {
        resultOutput.innerHTML = reply.html;
        inserted.hidden = !reply.command || Boolean(runner);
        if (reply.command) insertDraft?.(reply.command);
        result.showModal();
      }
      prompt.value = "";
      setStatus("Enter to send · Shift+Enter for a new line");
    } catch (error) {
      if (!signal.aborted) setStatus(error.message || "Unable to get a reply.", true);
    } finally {
      if (request === controller) {
        request = undefined;
        update();
        if (!result.open) prompt.focus();
      }
    }
  });
  return { setReady };
}
