globalThis.templateCatalog = {
  "version": 2,
  "base": {
    "id": "base",
    "name": "Starter foundation",
    "version": "1",
    "summary": "Portable HTML, CSS and JavaScript.",
    "files": [
      {
        "source": "docs/templates/base.css",
        "path": "css/base.css"
      },
      {
        "source": "docs/templates/app.css",
        "path": "css/app.css"
      },
      {
        "source": "LICENSE",
        "path": "licenses/susi-MIT.txt"
      }
    ],
    "scripts": [],
    "styles": [],
    "url": "",
    "license": "MIT",
    "bytes": 8759
  },
  "chatModelAssets": {
    "files": [
      { "source": "docs/js/llm-client.js", "path": "js/llm-client.js" },
      { "source": "docs/js/workspace-config-store.js", "path": "js/workspace-config-store.js", "rawScript": true },
      { "source": "docs/js/system-prompt-settings.js", "path": "js/system-prompt-settings.js", "rawScript": true },
      { "source": "docs/js/system-prompt-form.js", "path": "js/system-prompt-form.js", "rawScript": true },
      { "source": "docs/js/model-progress.js", "path": "js/model-progress.js", "rawScript": true },
      { "source": "docs/js/transformer-model-assets.js", "path": "js/transformer-model-assets.js", "rawScript": true },
      { "source": "docs/js/lfm3-webgl2.js", "path": "js/lfm3-webgl2.js", "rawScript": true },
      { "source": "docs/js/llm-local.js", "path": "js/llm-local.js", "rawScript": true },
      { "source": "docs/js/chat-model-settings.js", "path": "js/chat-model-settings.js", "rawScript": true },
      { "source": "docs/css/context-help.css", "path": "css/context-help.css" },
      { "source": "docs/js/context-help.js", "path": "js/context-help.js", "rawScript": true },
      { "source": "docs/js/vendor/interestfor-1.0.14.min.js", "path": "js/vendor/interestfor-1.0.14.min.js", "rawScript": true },
      { "source": "docs/js/vendor/interestfor-LICENSE.txt", "path": "js/vendor/interestfor-LICENSE.txt" },
      { "source": "docs/css/chat-model-settings.css", "path": "css/chat-model-settings.css" },
      { "source": "docs/icons/action-edit-delete.svg", "path": "icons/action-edit-delete.svg" },
      { "source": "docs/icons/action-edit-delete-active.svg", "path": "icons/action-edit-delete-active.svg" },
      { "source": "docs/js/template-chat.js", "path": "js/chat.js" },
      { "source": "docs/templates/chat.css", "path": "css/chat.css" },
      { "source": "docs/js/vendor/transformers-4.3.2.browser.js", "path": "js/vendor/transformers-4.3.2.browser.js" },
      { "source": "docs/js/vendor/transformers-LICENSE.txt", "path": "js/vendor/transformers-LICENSE.txt" },
      { "source": "docs/js/vendor/onnxruntime-LICENSE.txt", "path": "js/vendor/onnxruntime-LICENSE.txt" },
      { "source": "docs/js/vendor/onnxruntime-ThirdPartyNotices.txt", "path": "js/vendor/onnxruntime-ThirdPartyNotices.txt" }
    ],
    "scripts": ["js/context-help.js", "js/workspace-config-store.js", "js/system-prompt-settings.js", "js/llm-client.js", "js/model-progress.js", "js/transformer-model-assets.js", "js/lfm3-webgl2.js", "js/llm-local.js"],
    "bytes": 1241500
  },
  "chatCoreAssets": {
    "files": [
      {"source": "docs/js/conversation-store.js", "path": "js/conversation-store.js", "rawScript": true},
      {"source": "docs/js/chat-session.js", "path": "js/chat-session.js", "rawScript": true},
      {"source": "docs/js/chat-renderer.js", "path": "js/chat-renderer.js", "rawScript": true},
      {"source": "docs/css/chat-renderer.css", "path": "css/chat-renderer.css"},
      {"source": "docs/js/vendor/markdown-it-15.0.3.min.js", "path": "js/vendor/markdown-it-15.0.3.min.js"},
      {"source": "docs/js/highlight.min.js", "path": "js/vendor/highlight-11.9.0.min.js"},
      {"source": "docs/js/vendor/mermaid-12.4.0.min.js", "path": "js/vendor/mermaid-12.4.0.min.js", "keepResourceWrapper": true},
      {"source": "docs/js/vendor/markdown-it-LICENSE.txt", "path": "js/vendor/markdown-it-LICENSE.txt"},
      {"source": "docs/js/vendor/highlight-LICENSE.txt", "path": "js/vendor/highlight-LICENSE.txt"},
      {"source": "docs/js/vendor/mermaid-LICENSE.txt", "path": "js/vendor/mermaid-LICENSE.txt"}
    ],
    "scripts": ["js/vendor/markdown-it-15.0.3.min.js", "js/vendor/highlight-11.9.0.min.js",
      "js/conversation-store.js", "js/chat-session.js", "js/chat-renderer.js"],
    "styles": ["css/chat-renderer.css"],
    "bytes": 6028465
  },
  "chatToolAssets": {
    "files": [
      {"source": "docs/js/tool-registry.js", "path": "js/tool-registry.js", "rawScript": true},
      {"source": "docs/js/workstation-tools.js", "path": "js/workstation-tools.js", "rawScript": true},
      {"source": "docs/js/agent-settings.js", "path": "js/agent-settings.js", "rawScript": true},
      {"source": "docs/js/agent-runtime.js", "path": "js/agent-runtime.js", "rawScript": true},
      {"source": "docs/js/webfetch.js", "path": "js/webfetch.js", "rawScript": true},
      {"source": "docs/js/tool-settings.js", "path": "js/tool-settings.js", "rawScript": true},
      {"source": "docs/css/tools.css", "path": "css/tools.css"}
    ],
    "scripts": ["js/tool-registry.js", "js/workstation-tools.js", "js/agent-settings.js", "js/agent-runtime.js",
      "js/webfetch.js", "js/chat-tool-defaults.js"],
    "bytes": 75378
  },
  "designs": [
    {
      "id": "webstation",
      "name": "Webstation",
      "summary": "Citron accents, precise type and a future-facing dark canvas.",
      "colors": [
        "#080a12",
        "#dafc3d",
        "#91abff"
      ],
      "css": "css/susi.css",
      "styles": ["css/select.css"],
      "scripts": ["js/select-picker.js"],
      "files": [
        {
          "source": "docs/css/webstation.css",
          "path": "css/susi.css"
        },
        { "source": "docs/js/select-picker.js", "path": "js/select-picker.js", "rawScript": true },
        { "source": "docs/css/select.css", "path": "css/select.css" },
        {
          "source": "docs/fonts/OFL-Barlow-Condensed.txt",
          "path": "fonts/OFL-Barlow-Condensed.txt"
        },
        {
          "source": "docs/fonts/OFL-Geist.txt",
          "path": "fonts/OFL-Geist.txt"
        },
        {
          "source": "docs/fonts/barlow-condensed-800-italic.woff2",
          "path": "fonts/barlow-condensed-800-italic.woff2",
          "binary": true
        },
        {
          "source": "docs/fonts/barlow-condensed-800.woff2",
          "path": "fonts/barlow-condensed-800.woff2",
          "binary": true
        },
        {
          "source": "docs/fonts/geist-latin.woff2",
          "path": "fonts/geist-latin.woff2",
          "binary": true
        }
      ],
      "bytes": 119884
    },
    {
      "id": "field-notes",
      "name": "Notes",
      "summary": "Warm paper, editorial serif type and quiet olive details.",
      "colors": [
        "#f4efe4",
        "#874526",
        "#677b4b"
      ],
      "css": "css/field-notes.css",
      "files": [
        {
          "source": "docs/templates/field-notes.css",
          "path": "css/field-notes.css"
        }
      ],
      "bytes": 920
    },
    {
      "id": "harbor",
      "name": "Harbor",
      "summary": "A crisp, spacious workspace in cloud white and cobalt blue.",
      "colors": [
        "#eff5fb",
        "#175cce",
        "#12806f"
      ],
      "css": "css/harbor.css",
      "files": [
        {
          "source": "docs/templates/harbor.css",
          "path": "css/harbor.css"
        }
      ],
      "bytes": 645
    },
    {
      "id": "bloom",
      "name": "Bloom",
      "summary": "Plum, peach and expressive curves for ideas with personality.",
      "colors": [
        "#1a1228",
        "#ffad90",
        "#c5a7fb"
      ],
      "css": "css/bloom.css",
      "files": [
        {
          "source": "docs/templates/bloom.css",
          "path": "css/bloom.css"
        }
      ],
      "bytes": 832
    },
    {
      "id": "hacker",
      "name": "Hacker",
      "summary": "Phosphor green on near-black, with monospace type and a terminal grid.",
      "colors": [
        "#07120d",
        "#78f69b",
        "#e9c77e"
      ],
      "css": "css/hacker.css",
      "files": [
        {
          "source": "docs/templates/hacker.css",
          "path": "css/hacker.css"
        }
      ],
      "bytes": 1816
    },
    {
      "id": "flower",
      "name": "Flower",
      "summary": "Raspberry pink, lilac and apricot with floral shapes on a blush canvas.",
      "colors": [
        "#fff5f6",
        "#aa175d",
        "#146e60"
      ],
      "css": "css/flower.css",
      "files": [
        {
          "source": "docs/templates/flower.css",
          "path": "css/flower.css"
        }
      ],
      "bytes": 2464
    },
    {
      "id": "xp",
      "name": "XP",
      "summary": "Glossy cobalt, soft cream panels and a bright green accent.",
      "colors": [
        "#e6eef9",
        "#2457b0",
        "#366f21"
      ],
      "css": "css/xp.css",
      "files": [
        {
          "source": "docs/templates/xp.css",
          "path": "css/xp.css"
        }
      ],
      "bytes": 4002
    },
    {
      "id": "spectrum",
      "name": "Spectrum",
      "summary": "Pixel type, sharp color blocks and a deep blue 8-bit canvas.",
      "colors": [
        "#13132c",
        "#66f7e7",
        "#ffe157"
      ],
      "css": "css/spectrum.css",
      "files": [
        {
          "source": "docs/templates/spectrum.css",
          "path": "css/spectrum.css"
        },
        {
          "source": "docs/fonts/silkscreen-latin.woff2",
          "path": "fonts/silkscreen-latin.woff2",
          "binary": true
        },
        {
          "source": "docs/fonts/OFL-Silkscreen.txt",
          "path": "fonts/OFL-Silkscreen.txt"
        }
      ],
      "bytes": 17991
    }
  ],
  "libraries": [
    {
      "id": "plotly",
      "name": "Plotly basic",
      "version": "4.3.0",
      "summary": "Interactive bar, pie and line charts.",
      "files": [
        {
          "source": "docs/jsx/plotly-basic-4.3.0.min.js",
          "path": "js/vendor/plotly-basic-4.3.0.min.js"
        },
        {
          "source": "docs/jsx/plotly-LICENSE.txt",
          "path": "js/vendor/plotly-LICENSE.txt"
        }
      ],
      "scripts": [
        "js/vendor/plotly-basic-4.3.0.min.js"
      ],
      "styles": [],
      "url": "https://github.com/plotly/plotly.js",
      "license": "MIT",
      "bytes": 1205291
    },
    {
      "id": "uplot",
      "name": "uPlot",
      "version": "1.6.32",
      "summary": "Small, fast charts for time series.",
      "files": [
        {
          "source": "docs/jsx/uPlot-1.6.32.iife.min.js",
          "path": "js/vendor/uPlot-1.6.32.iife.min.js"
        },
        {
          "source": "docs/jsx/uPlot-1.6.32.min.css",
          "path": "css/vendor/uPlot-1.6.32.min.css"
        },
        {
          "source": "docs/jsx/uPlot-LICENSE.txt",
          "path": "js/vendor/uPlot-LICENSE.txt"
        }
      ],
      "scripts": [
        "js/vendor/uPlot-1.6.32.iife.min.js"
      ],
      "styles": [
        "css/vendor/uPlot-1.6.32.min.css"
      ],
      "url": "https://github.com/leeoniya/uPlot",
      "license": "MIT",
      "bytes": 54016
    },
    {
      "id": "ace",
      "name": "Ace editor",
      "version": "1.45.2",
      "summary": "Code editor, bundled language modes and search.",
      "files": [
        {
          "source": "docs/js/vendor/ace-1.45.2/LICENSE.txt",
          "path": "js/vendor/ace-1.45.2/LICENSE.txt"
        },
        {
          "source": "docs/js/vendor/ace-1.45.2/ace.js",
          "path": "js/vendor/ace-1.45.2/ace.js"
        },
        {
          "source": "docs/js/vendor/ace-1.45.2/ext-modelist.js",
          "path": "js/vendor/ace-1.45.2/ext-modelist.js"
        },
        {
          "source": "docs/js/vendor/ace-1.45.2/ext-searchbox.js",
          "path": "js/vendor/ace-1.45.2/ext-searchbox.js"
        },
        {
          "source": "docs/js/vendor/ace-1.45.2/mode-c_cpp.js",
          "path": "js/vendor/ace-1.45.2/mode-c_cpp.js"
        },
        {
          "source": "docs/js/vendor/ace-1.45.2/mode-css.js",
          "path": "js/vendor/ace-1.45.2/mode-css.js"
        },
        {
          "source": "docs/js/vendor/ace-1.45.2/mode-golang.js",
          "path": "js/vendor/ace-1.45.2/mode-golang.js"
        },
        {
          "source": "docs/js/vendor/ace-1.45.2/mode-html.js",
          "path": "js/vendor/ace-1.45.2/mode-html.js"
        },
        {
          "source": "docs/js/vendor/ace-1.45.2/mode-java.js",
          "path": "js/vendor/ace-1.45.2/mode-java.js"
        },
        {
          "source": "docs/js/vendor/ace-1.45.2/mode-javascript.js",
          "path": "js/vendor/ace-1.45.2/mode-javascript.js"
        },
        {
          "source": "docs/js/vendor/ace-1.45.2/mode-json.js",
          "path": "js/vendor/ace-1.45.2/mode-json.js"
        },
        {
          "source": "docs/js/vendor/ace-1.45.2/mode-jsx.js",
          "path": "js/vendor/ace-1.45.2/mode-jsx.js"
        },
        {
          "source": "docs/js/vendor/ace-1.45.2/mode-markdown.js",
          "path": "js/vendor/ace-1.45.2/mode-markdown.js"
        },
        {
          "source": "docs/js/vendor/ace-1.45.2/mode-python.js",
          "path": "js/vendor/ace-1.45.2/mode-python.js"
        },
        {
          "source": "docs/js/vendor/ace-1.45.2/mode-rust.js",
          "path": "js/vendor/ace-1.45.2/mode-rust.js"
        },
        {
          "source": "docs/js/vendor/ace-1.45.2/mode-sh.js",
          "path": "js/vendor/ace-1.45.2/mode-sh.js"
        },
        {
          "source": "docs/js/vendor/ace-1.45.2/mode-tsx.js",
          "path": "js/vendor/ace-1.45.2/mode-tsx.js"
        },
        {
          "source": "docs/js/vendor/ace-1.45.2/mode-typescript.js",
          "path": "js/vendor/ace-1.45.2/mode-typescript.js"
        },
        {
          "source": "docs/js/vendor/ace-1.45.2/mode-xml.js",
          "path": "js/vendor/ace-1.45.2/mode-xml.js"
        },
        {
          "source": "docs/js/vendor/ace-1.45.2/mode-yaml.js",
          "path": "js/vendor/ace-1.45.2/mode-yaml.js"
        }
      ],
      "scripts": [
        "js/vendor/ace-1.45.2/ace.js",
        "js/vendor/ace-1.45.2/mode-javascript.js",
        "js/vendor/ace-1.45.2/ext-searchbox.js"
      ],
      "styles": [],
      "url": "https://github.com/ajaxorg/ace",
      "license": "BSD-3-Clause",
      "bytes": 878450
    },
    {
      "id": "markdown",
      "name": "markdown-it",
      "version": "15.0.3",
      "summary": "Render Markdown documents and notes.",
      "files": [
        {
          "source": "docs/js/vendor/markdown-it-15.0.3.min.js",
          "path": "js/vendor/markdown-it-15.0.3.min.js"
        },
        {
          "source": "docs/js/vendor/markdown-it-LICENSE.txt",
          "path": "js/vendor/markdown-it-LICENSE.txt"
        }
      ],
      "scripts": [
        "js/vendor/markdown-it-15.0.3.min.js"
      ],
      "styles": [],
      "url": "https://github.com/markdown-it/markdown-it",
      "license": "MIT",
      "bytes": 108826
    },
    {
      "id": "highlight",
      "name": "Highlight.js",
      "version": "11.9.0",
      "summary": "Syntax highlighting for code examples.",
      "files": [
        {
          "source": "docs/js/highlight.min.js",
          "path": "js/vendor/highlight-11.9.0.min.js"
        },
        {
          "source": "docs/js/vendor/highlight-LICENSE.txt",
          "path": "js/vendor/highlight-LICENSE.txt"
        }
      ],
      "scripts": [
        "js/vendor/highlight-11.9.0.min.js"
      ],
      "styles": [],
      "url": "https://github.com/highlightjs/highlight.js",
      "license": "BSD-3-Clause",
      "bytes": 123241
    },
    {
      "id": "acorn",
      "name": "Acorn",
      "version": "8.18.0",
      "summary": "Parse JavaScript into a syntax tree.",
      "files": [
        {
          "source": "docs/js/vendor/acorn-8.18.0.js",
          "path": "js/vendor/acorn-8.18.0.js"
        },
        {
          "source": "docs/js/vendor/acorn-LICENSE.txt",
          "path": "js/vendor/acorn-LICENSE.txt"
        }
      ],
      "scripts": [
        "js/vendor/acorn-8.18.0.js"
      ],
      "styles": [],
      "url": "https://github.com/acornjs/acorn",
      "license": "MIT",
      "bytes": 246331
    },
    {
      "id": "zip",
      "name": "zip.js",
      "version": "2.25.0",
      "summary": "Create and read ZIP archives in the browser.",
      "files": [
        {
          "source": "docs/js/vendor/zip-2.25.0.min.js",
          "path": "js/vendor/zip-2.25.0.min.js"
        },
        {
          "source": "docs/js/vendor/zip-LICENSE.txt",
          "path": "js/vendor/zip-LICENSE.txt"
        }
      ],
      "scripts": [
        "js/vendor/zip-2.25.0.min.js"
      ],
      "styles": [],
      "url": "https://github.com/gildas-lormeau/zip.js",
      "license": "BSD-3-Clause",
      "bytes": 174040
    },
    {
      "id": "hyparquet",
      "name": "Hyparquet",
      "version": "1.32.0 / writer 0.18.0",
      "summary": "Read and write Apache Parquet data in the browser.",
      "files": [
        {
          "source": "docs/js/vendor/hyparquet-1.32.0.min.js",
          "path": "js/vendor/hyparquet-1.32.0.min.js"
        },
        {
          "source": "docs/js/vendor/hyparquet-LICENSE.txt",
          "path": "js/vendor/hyparquet-LICENSE.txt"
        }
      ],
      "scripts": [
        "js/vendor/hyparquet-1.32.0.min.js"
      ],
      "styles": [],
      "url": "https://github.com/hyparam/hyparquet",
      "license": "MIT and Apache-2.0",
      "bytes": 247043
    },
    {
      "id": "lossless-json",
      "name": "Lossless JSON",
      "version": "4.3.3",
      "summary": "Parse and write JSON while retaining numeric precision.",
      "files": [
        {
          "source": "docs/js/vendor/lossless-json-4.3.3.min.js",
          "path": "js/vendor/lossless-json-4.3.3.min.js"
        },
        {
          "source": "docs/js/vendor/lossless-json-LICENSE.txt",
          "path": "js/vendor/lossless-json-LICENSE.txt"
        }
      ],
      "scripts": [
        "js/vendor/lossless-json-4.3.3.min.js"
      ],
      "styles": [],
      "url": "https://github.com/josdejong/lossless-json",
      "license": "MIT",
      "bytes": 11134
    },
    {
      "id": "matter",
      "name": "Matter.js",
      "version": "0.20.0",
      "summary": "2D rigid-body physics with a gravity and collision sandbox.",
      "files": [
        {
          "source": "docs/jsx/matter-0.20.0.min.js",
          "path": "js/vendor/matter-0.20.0.min.js"
        },
        {
          "source": "docs/jsx/matter-LICENSE.txt",
          "path": "js/vendor/matter-LICENSE.txt"
        }
      ],
      "scripts": [
        "js/vendor/matter-0.20.0.min.js"
      ],
      "styles": [],
      "url": "https://github.com/liabru/matter-js",
      "license": "MIT",
      "bytes": 84568
    },
    {
      "id": "three",
      "name": "Three.js",
      "version": "r187",
      "summary": "Build 3D scenes, tools and games with WebGL 2.",
      "files": [
        { "source": "docs/jsx/three-r187.iife.min.js", "path": "js/vendor/three-r187.iife.min.js" },
        { "source": "docs/jsx/three-LICENSE.txt", "path": "js/vendor/three-LICENSE.txt" }
      ],
      "scripts": ["js/vendor/three-r187.iife.min.js"],
      "styles": [],
      "url": "https://github.com/mrdoob/three.js/releases/tag/r187",
      "license": "MIT",
      "bytes": 750869
    },
    {
      "id": "chat",
      "name": "Basic Chat",
      "version": "1",
      "summary": "A chat interface with streaming replies, model settings and shared VFS storage.",
      "url": "",
      "license": "MIT, LGPL-2.1-or-later, Apache-2.0, BSD-3-Clause and bundled notices",
      "files": [
        { "source": "docs/js/vfs.js", "path": "js/vfs.js", "rawScript": true },
        { "source": "docs/js/lgpl21.txt", "path": "js/lgpl21.txt" }
      ],
      "scripts": ["js/vfs.js", "js/chat.js"],
      "styles": ["css/chat.css"],
      "bytes": 118940
    },
    {
      "id": "chat-workbench",
      "name": "Workbench Chat",
      "version": "1",
      "summary": "Full Chat with project workspaces, agent tools, attachments, history and streaming replies.",
      "url": "",
      "license": "MIT, LGPL-2.1-or-later, Apache-2.0 and bundled notices",
      "files": [
        {"source": "docs/js/vfs.js", "path": "js/chat-workbench/vfs.js", "rawScript": true},
        {"source": "docs/js/workspace-runner.js", "path": "js/chat-workbench/workspace-runner.js", "rawScript": true},
        {"source": "docs/js/python-runner.js", "path": "js/chat-workbench/python-runner.js", "rawScript": true},
        {"source": "docs/js/javascript-runner.js", "path": "js/chat-workbench/javascript-runner.js", "rawScript": true},
        {"source": "docs/js/browser-client.js", "path": "js/chat-workbench/browser-client.js", "rawScript": true},
        {"source": "docs/js/workstation-state.js", "path": "js/chat-workbench/workstation-state.js", "rawScript": true},
        {"source": "docs/js/skills.js", "path": "js/chat-workbench/skills.js", "rawScript": true},
        {"source": "docs/js/library-search.js", "path": "js/chat-workbench/library-search.js", "rawScript": true},
        {"source": "docs/js/file-search.js", "path": "js/chat-workbench/file-search.js", "rawScript": true},
        {"source": "docs/js/llm.js", "path": "js/chat-workbench/llm.js", "rawScript": true},
        {"source": "docs/js/page-settings.js", "path": "js/chat-workbench/page-settings.js", "rawScript": true},
        {"source": "docs/js/mcp.js", "path": "js/chat-workbench/mcp.js", "rawScript": true},
        {"source": "docs/js/vfs-projects.js", "path": "js/chat-workbench/vfs-projects.js", "rawScript": true},
        {"source": "docs/js/document-attachments.js", "path": "js/chat-workbench/document-attachments.js", "rawScript": true},
        {"source": "docs/js/stt.js", "path": "js/chat-workbench/stt.js", "rawScript": true},
        {"source": "docs/js/tts.js", "path": "js/chat-workbench/tts.js", "rawScript": true},
        {"source": "docs/js/chat-file-review.js", "path": "js/chat-workbench/chat-file-review.js", "rawScript": true},
        {"source": "docs/js/vendor/diff-8.0.4.min.js", "path": "js/chat-workbench/diff-8.0.4.min.js", "rawScript": true},
        {"source": "docs/js/vendor/diff-LICENSE.txt", "path": "js/vendor/diff-LICENSE.txt"},
        {"source": "docs/js/chat-services.js", "path": "js/chat-workbench/chat-services.js", "rawScript": true},
        {"source": "docs/js/coding-agent-workspace.js", "path": "js/chat-workbench/coding-agent-workspace.js", "rawScript": true},
        {"source": "docs/js/chat-workbench.js", "path": "js/chat-workbench/chat-workbench.js", "rawScript": true},
        {"source": "docs/js/coding-agent-chat.js", "path": "js/chat-workbench/coding-agent-chat.js", "rawScript": true},
        {"source": "docs/js/chat-workspace.js", "path": "js/chat-workbench/chat-workspace.js", "rawScript": true},
        {"source": "docs/js/chat-app.js", "path": "js/chat-workbench/chat-app.js", "rawScript": true},
        {"source": "docs/css/chat.css", "path": "css/chat-workbench.css"},
        {"source": "docs/css/speech-dictation.css", "path": "css/speech-dictation.css"},
        {"source": "docs/js/lgpl21.txt", "path": "js/lgpl21.txt"},
        {"source": "docs/js/vendor/re2js-1.3.3.min.js", "path": "js/chat-workbench/re2js-1.3.3.min.js"},
        {"source": "docs/js/vendor/re2js-LICENSE.txt", "path": "js/vendor/re2js-LICENSE.txt"},
        {"source": "docs/js/vendor/quickjs-0.32.0.browser.js", "path": "js/vendor/quickjs-0.32.0.browser.js", "rawScript": true},
        {"source": "docs/js/vendor/quickjs-LICENSE.txt", "path": "js/vendor/quickjs-LICENSE.txt"},
        {"source": "docs/js/vendor/officeparser-8.9.0.browser.slim.iife.js", "path": "js/vendor/officeparser-8.9.0.browser.slim.iife.js"},
        {"source": "docs/js/vendor/officeparser-LICENSE.txt", "path": "js/vendor/officeparser-LICENSE.txt"},
        {"source": "docs/js/vendor/pdfjs-6.5.438.worker.js", "path": "js/vendor/pdfjs-6.5.438.worker.js"},
        {"source": "docs/js/vendor/pdfjs-LICENSE.txt", "path": "js/vendor/pdfjs-LICENSE.txt"},
        {"source": "docs/voices/kerstin.js", "path": "voices/kerstin.js"},
        {"source": "docs/voices/thorsten.js", "path": "voices/thorsten.js"},
        {"source": "docs/voices/README.md", "path": "voices/README.md"},
        {"source": "docs/icons/place-folder.svg", "path": "icons/place-folder.svg"},
        {"source": "docs/icons/status-mail-attachment.svg", "path": "icons/status-mail-attachment.svg"},
        {"source": "docs/icons/device-audio-input-microphone.svg", "path": "icons/device-audio-input-microphone.svg"},
        {"source": "docs/icons/action-media-playback-stop.svg", "path": "icons/action-media-playback-stop.svg"},
        {"source": "docs/icons/status-audio-volume-medium.svg", "path": "icons/status-audio-volume-medium.svg"},
        {"source": "docs/icons/action-edit-delete.svg", "path": "icons/action-edit-delete.svg"},
        {"source": "docs/icons/action-insert-image.svg", "path": "icons/action-insert-image.svg"},
        {"source": "docs/icons/mime-text-x-generic.svg", "path": "icons/mime-text-x-generic.svg"},
        {"source": "docs/icons/mime-audio-x-generic.svg", "path": "icons/mime-audio-x-generic.svg"},
        {"source": "docs/icons/mime-application-pdf.svg", "path": "icons/mime-application-pdf.svg"},
        {"source": "docs/icons/mime-x-office-spreadsheet.svg", "path": "icons/mime-x-office-spreadsheet.svg"},
        {"source": "docs/icons/mime-x-office-document.svg", "path": "icons/mime-x-office-document.svg"},
        {"source": "docs/icons/mime-x-office-presentation.svg", "path": "icons/mime-x-office-presentation.svg"}
      ],
      "bundle": [
        "js/chat-workbench/vfs.js",
        "js/chat-workbench/workspace-runner.js",
        "js/chat-workbench/python-runner.js",
        "js/chat-workbench/javascript-runner.js",
        "js/chat-workbench/browser-client.js",
        "js/chat-workbench/workstation-state.js",
        "js/chat-workbench/skills.js",
        "js/chat-workbench/library-search.js",
        "js/chat-workbench/re2js-1.3.3.min.js",
        "js/chat-workbench/file-search.js",
        "js/chat-workbench/llm.js",
        "js/chat-workbench/page-settings.js",
        "js/chat-workbench/mcp.js",
        "js/chat-workbench/vfs-projects.js",
        "js/chat-workbench/document-attachments.js",
        "js/chat-workbench/stt.js",
        "js/chat-workbench/tts.js",
        "js/chat-workbench/diff-8.0.4.min.js",
        "js/chat-workbench/chat-file-review.js",
        "js/chat-workbench/chat-services.js",
        "js/chat-workbench/coding-agent-workspace.js",
        "js/chat-workbench/chat-workbench.js",
        "js/chat-workbench/coding-agent-chat.js",
        "js/chat-workbench/chat-workspace.js",
        "js/chat-workbench/chat-app.js"
      ],
      "scripts": [],
      "styles": [],
      "bytes": 9929584
    }
  ],
  "purposes": [
    {
      "id": "chat",
      "name": "Chat",
      "summary": "Build a chatbot with streaming replies and a separate page for model settings.",
      "headline": "Chat with a model of your choice.",
      "chart": "none",
      "libraries": ["chat"],
      "blocks": [],
      "layout": "flow"
    },
    {
      "id": "dashboard",
      "name": "Dashboard",
      "summary": "Track key metrics, compare trends in a chart, and explore recent activity in a searchable table.",
      "headline": "A clearer view of what matters.",
      "chart": "plotly",
      "libraries": [],
      "blocks": [
        "metrics",
        "table"
      ],
      "layout": "columns"
    },
    {
      "id": "landing",
      "name": "Landing page",
      "summary": "Introduce a product, explain its value and invite people in.",
      "headline": "Give your next idea a home.",
      "chart": "none",
      "libraries": [],
      "blocks": [
        "cards",
        "form"
      ],
      "layout": "flow"
    },
    {
      "id": "portfolio",
      "name": "Portfolio",
      "summary": "Showcase selected projects and introduce yourself on a portfolio site.",
      "headline": "Good work. A point of view.",
      "chart": "none",
      "libraries": [],
      "blocks": [
        "cards",
        "form"
      ],
      "layout": "flow"
    },
    {
      "id": "knowledge",
      "name": "Knowledge base",
      "summary": "Organize notes and reference material with a sidebar, a searchable table, and a Markdown preview.",
      "headline": "Make room for useful knowledge.",
      "chart": "none",
      "libraries": [
        "markdown",
        "highlight"
      ],
      "blocks": [
        "cards",
        "table"
      ],
      "layout": "sidebar"
    },
    {
      "id": "data",
      "name": "Data workspace",
      "summary": "Inspect records, compare groups and check the quality of each column.",
      "headline": "Search records, compare groups and inspect missing values.",
      "chart": "uplot",
      "libraries": [
        "zip"
      ],
      "blocks": [
        "metrics",
        "data-grid",
        "grouped-table",
        "column-profile"
      ],
      "layout": "columns"
    },
    {
      "id": "kanban",
      "name": "Kanban board",
      "summary": "Track tasks on a Kanban board with custom columns, work-in-progress limits, checklists and due dates.",
      "headline": "Plan your work and follow each card through to completion.",
      "chart": "none",
      "libraries": [],
      "blocks": ["kanban-board"],
      "layout": "flow"
    },
    {
      "id": "notebook",
      "name": "VFS notebook",
      "summary": "Build an app that reads and writes a Markdown file in its app folder.",
      "headline": "Keep your notes beside your code.",
      "chart": "none",
      "libraries": [],
      "blocks": ["project-notebook"],
      "layout": "flow"
    },
    {
      "id": "game",
      "name": "2D game",
      "summary": "Build a tile-based game with keyboard and touch controls.",
      "headline": "Collect the crystals and reach the gate.",
      "chart": "none",
      "libraries": [],
      "blocks": [
        "playfield"
      ],
      "layout": "flow"
    },
    {
      "id": "game-design",
      "name": "Game design lab",
      "summary": "Paint levels and sprites, playtest the rules and record what to change.",
      "headline": "Design a level and try it with a player.",
      "chart": "none",
      "libraries": [],
      "blocks": [
        "playfield",
        "level-editor",
        "sprite-editor",
        "playtest"
      ],
      "layout": "flow"
    }
  ],
  "layouts": [
    {
      "id": "flow",
      "name": "Single column",
      "summary": "A focused story, section by section."
    },
    {
      "id": "columns",
      "name": "Overview grid",
      "summary": "Room for charts, cards and comparisons."
    },
    {
      "id": "sidebar",
      "name": "With sidebar",
      "summary": "A reading guide alongside the page."
    }
  ],
  "blocks": [
    {
      "id": "metrics",
      "name": "Metric cards"
    },
    {
      "id": "table",
      "name": "Searchable table"
    },
    {
      "id": "cards",
      "name": "Feature / app cards"
    },
    {
      "id": "form",
      "name": "Contact / feedback form"
    },
    {
      "id": "kanban-board",
      "name": "Kanban board",
      "summary": "Move, filter and archive task cards in a customizable workflow."
    },
    {
      "id": "project-notebook",
      "name": "App file editor",
      "summary": "Open, edit and save notes.md in the app folder."
    },
    {
      "id": "data-grid",
      "category": "data",
      "name": "Interactive data table",
      "summary": "Search and sort records, choose visible columns and page through results."
    },
    {
      "id": "grouped-table",
      "category": "data",
      "name": "Grouped summary",
      "summary": "Compare the row count and share of each value in a column."
    },
    {
      "id": "column-profile",
      "category": "data",
      "name": "Column profile",
      "summary": "Inspect types, missing values, distinct values and ranges."
    },
    {
      "id": "playfield",
      "name": "Playable tile game",
      "category": "games",
      "summary": "Movement, wall collisions, collectibles and an exit."
    },
    {
      "id": "level-editor",
      "name": "Tile map editor",
      "category": "games",
      "summary": "Paint terrain, place the player and set the goal."
    },
    {
      "id": "sprite-editor",
      "name": "Pixel sprite editor",
      "category": "games",
      "summary": "Draw the player on an 8 × 8 grid and export a PNG."
    },
    {
      "id": "playtest",
      "name": "Playtest brief",
      "category": "games",
      "summary": "Capture the core loop, observations and next experiment in Markdown."
    }
  ],
  "kanbanAssets": {
    "blocks": ["kanban-board"],
    "files": [
      { "source": "docs/js/template-kanban.js", "path": "js/kanban.js" },
      { "source": "docs/templates/kanban.css", "path": "css/kanban.css" },
      { "source": "docs/templates/kanban.json", "path": "kanban.json" }
    ],
    "scripts": ["js/kanban.js"],
    "styles": ["css/kanban.css"],
    "bytes": 23690
  },
  "notebookAssets": {
    "blocks": ["project-notebook"],
    "files": [
      { "source": "docs/js/template-notebook.js", "path": "js/notebook.js" },
      { "source": "docs/templates/notes.md", "path": "notes.md" }
    ],
    "scripts": ["js/notebook.js"],
    "styles": [],
    "bytes": 86878
  },
  "gameAssets": {
    "blocks": [
      "playfield",
      "level-editor",
      "sprite-editor"
    ],
    "files": [
      {
        "source": "docs/js/template-game.js",
        "path": "js/game.js"
      },
      {
        "source": "docs/templates/game.css",
        "path": "css/game.css"
      }
    ],
    "scripts": [
      "js/game-data.js",
      "js/game.js"
    ],
    "styles": [
      "css/game.css"
    ],
    "bytes": 12846,
    "defaults": {
      "level": [
        "############",
        "#S..*......#",
        "#.###..##..#",
        "#...#.*....#",
        "#.*...###..#",
        "#.......E..#",
        "############"
      ],
      "sprite": [
        "...11...",
        "..1221..",
        ".122221.",
        "12233221",
        "12311321",
        ".122221.",
        "..1441..",
        ".11..11."
      ]
    },
    "playtestNotes": "# Playtest brief\n\n## Core loop\nExplore the map, collect the crystals and reach the gate.\n\n## Question\nCan a new player discover how to open the gate without a hint?\n\n## Test setup\nGive the player one attempt. Watch where they pause or turn back.\n\n## Observations\n- What did the player try first?\n- Where did the rules feel unclear?\n\n## Next change\nWhat will you change and test again?\n"
  },
  "dataAssets": {
    "blocks": [
      "data-grid",
      "grouped-table",
      "column-profile"
    ],
    "files": [
      {
        "source": "docs/js/template-data.js",
        "path": "js/data-views.js"
      },
      {
        "source": "docs/templates/data.css",
        "path": "css/data.css"
      }
    ],
    "scripts": [
      "js/dataset.js",
      "js/data-views.js"
    ],
    "styles": [
      "css/data.css"
    ],
    "bytes": 15907,
    "defaults": {
      "name": "River survey",
      "columns": [
        "Station",
        "Region",
        "Survey date",
        "Samples",
        "Water (°C)",
        "Review status"
      ],
      "rows": [
        ["Willow Ford", "North", "2026-05-03", "24", "11.6", "Verified"],
        ["Alder Reach", "West", "2026-05-03", "18", "12.1", "Verified"],
        ["Reed Point", "East", "2026-05-04", "12", "13.4", "Review"],
        ["Fern Bridge", "South", "2026-05-04", "31", "14.2", "Verified"],
        ["Stone Mill", "West", "2026-05-05", "9", null, "Review"],
        ["Birch Bend", "North", "2026-05-05", "16", "11.9", "Verified"],
        ["Heron Marsh", "East", "2026-05-06", "27", "13.8", "Verified"],
        ["Cedar Weir", "South", "2026-05-06", "15", "14.6", "Pending"],
        ["Otter Creek", "West", "2026-05-07", "22", "12.8", "Verified"],
        ["Moss Bank", "North", "2026-05-07", "8", "10.9", "Review"],
        ["Willow Ford", "North", "2026-05-10", "29", "12.4", "Verified"],
        ["Alder Reach", "West", "2026-05-10", "21", "12.7", "Verified"],
        ["Reed Point", "East", "2026-05-11", "14", null, "Pending"],
        ["Fern Bridge", "South", "2026-05-11", "33", "15.2", "Verified"],
        ["Stone Mill", "West", "2026-05-12", "11", "13.1", "Verified"],
        ["Birch Bend", "North", "2026-05-12", "19", "12.3", "Verified"],
        ["Heron Marsh", "East", "2026-05-13", "30", "14.5", "Review"],
        ["Cedar Weir", "South", "2026-05-13", "17", "15.1", "Verified"]
      ]
    }
  }
};
