"use strict";

function openConsoleTerminal(output, { convertEol = true } = {}) {
  const terminal = new Terminal({
    convertEol,
    cursorInactiveStyle: 'none',
    fontFamily: 'ui-monospace, "SF Mono", Menlo, Consolas, monospace',
    fontSize: matchMedia('(max-width: 43rem)').matches ? 12 : 14,
    scrollback: 4000,
    screenReaderMode: true,
    theme: {
      background: '#0b0f1a',
      foreground: '#dce3f0',
      cursor: '#dafc3d',
      selectionBackground: '#35435d',
      black: '#080a12',
      brightBlack: '#a5b2cc',
      red: '#ff85bd',
      brightRed: '#ffa7cf',
      green: '#dafc3d',
      brightGreen: '#efffa1',
      yellow: '#f7df7a',
      brightYellow: '#fff2a9',
      blue: '#91abff',
      brightBlue: '#bbcbff',
      magenta: '#c8a0fa',
      brightMagenta: '#e2caff',
      cyan: '#97eaf9',
      brightCyan: '#c4f8ff',
      white: '#dce3f0',
      brightWhite: '#f1f4ff'
    }
  });
  const fit = new FitAddon.FitAddon();
  terminal.loadAddon(fit);
  terminal.open(output);
  terminal.textarea.setAttribute('aria-label', 'Bash command');
  terminal.textarea.setAttribute('aria-describedby', 'console-keys');
  new ResizeObserver(() => fit.fit()).observe(output);
  document.fonts.ready.then(() => fit.fit());

  function sizeViewport() {
    const viewport = window.visualViewport;
    if (viewport?.scale === 1) {
      document.body.style.setProperty('--console-viewport', `${viewport.height}px`);
    } else {
      document.body.style.removeProperty('--console-viewport');
    }
  }
  window.visualViewport?.addEventListener('resize', sizeViewport);
  sizeViewport();

  return terminal;
}
