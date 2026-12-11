// The timeline opens the same source modules as chat.html. Settings pages only need the workspace adapter.
const templateChatWorkspaceScripts = ["vfs", "llm", "chat-workspace", "chat-app"].map(name => "js/" + name + ".js");
const templateTimelineScripts = [...templateChatWorkspaceScripts,
  ...["page-settings", "skills", "library-search", "document-attachments", "stt", "tts", "mcp",
    "chat-services", "chat-workbench", "chat-timeline"].map(name => "js/" + name + ".js")];

globalThis.templateCatalog = {
  "version": 2,
  "chatSupportLibraries": ["zip"],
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
      { "source": "docs/js/agent-defaults.js", "path": "js/agent-defaults.js", "rawScript": true },
      { "source": "docs/js/agent-definitions.js", "path": "js/agent-definitions.js", "rawScript": true },
      { "source": "docs/js/agent-definition-form.js", "path": "js/agent-definition-form.js", "rawScript": true },
      { "source": "docs/js/model-progress.js", "path": "js/model-progress.js", "rawScript": true },
      { "source": "docs/js/transformer-model-assets.js", "path": "js/transformer-model-assets.js", "rawScript": true },
      { "source": "docs/js/lfm3-webgl2.js", "path": "js/lfm3-webgl2.js", "rawScript": true },
      { "source": "docs/js/llm-local.js", "path": "js/llm-local.js", "rawScript": true },
      { "source": "docs/js/chat-thinking.js", "path": "js/chat-thinking.js", "rawScript": true },
      { "source": "docs/css/chat-thinking.css", "path": "css/chat-thinking.css" },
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
    "scripts": ["js/chat-thinking.js", "js/context-help.js", "js/workspace-config-store.js", "js/agent-defaults.js", "js/agent-definitions.js", "js/llm-client.js", "js/model-progress.js", "js/transformer-model-assets.js", "js/lfm3-webgl2.js", "js/llm-local.js"],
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
    "styles": ["css/chat-thinking.css", "css/chat-renderer.css"],
    "bytes": 6028465
  },
  "chatToolAssets": {
    "files": [
      {"source": "docs/js/tool-registry.js", "path": "js/tool-registry.js", "rawScript": true},
      {"source": "docs/js/sensor-definitions.js", "path": "js/sensor-definitions.js", "rawScript": true},
      {"source": "docs/js/workstation-tools.js", "path": "js/workstation-tools.js", "rawScript": true},
      {"source": "docs/js/agent-settings.js", "path": "js/agent-settings.js", "rawScript": true},
      {"source": "docs/js/agent-runtime.js", "path": "js/agent-runtime.js", "rawScript": true},
      {"source": "docs/js/webfetch.js", "path": "js/webfetch.js", "rawScript": true},
      {"source": "docs/js/tool-settings.js", "path": "js/tool-settings.js", "rawScript": true},
      {"source": "docs/css/tools.css", "path": "css/tools.css"}
    ],
    "scripts": ["js/tool-registry.js", "js/sensor-definitions.js", "js/workstation-tools.js", "js/agent-settings.js", "js/agent-runtime.js",
      "js/webfetch.js", "js/chat-tool-defaults.js"],
    "bytes": 101898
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
        { "source": "docs/js/vfs-s3.js", "path": "js/vfs-s3.js", "rawScript": true },
        { "source": "docs/js/lgpl21.txt", "path": "js/lgpl21.txt" }
      ],
      "scripts": ["js/vfs.js", "js/chat.js"],
      "styles": ["css/chat.css"],
      "bytes": 182814
    },
    {
      "id": "chat-workbench",
      "name": "Workbench Chat",
      "version": "2",
      "summary": "Conversational Chat with a searchable timeline, saved messages, attachments and streaming replies.",
      "url": "",
      "license": "MIT, LGPL-2.1-or-later, Apache-2.0 and bundled notices",
      "files": [
        ...templateTimelineScripts.map(path => ({source: "docs/" + path, path, rawScript: true})),
        {"source": "docs/css/chat.css", "path": "css/chat-workbench.css"},
        {"source": "docs/css/speech-dictation.css", "path": "css/speech-dictation.css"},
        {"source": "docs/js/lgpl21.txt", "path": "js/lgpl21.txt"},
        {"source": "docs/js/vendor/officeparser-8.9.0.browser.slim.iife.js", "path": "js/vendor/officeparser-8.9.0.browser.slim.iife.js"},
        {"source": "docs/js/vendor/officeparser-LICENSE.txt", "path": "js/vendor/officeparser-LICENSE.txt"},
        {"source": "docs/js/vendor/pdfjs-6.5.438.worker.js", "path": "js/vendor/pdfjs-6.5.438.worker.js"},
        {"source": "docs/js/vendor/pdfjs-LICENSE.txt", "path": "js/vendor/pdfjs-LICENSE.txt"},
        {"source": "docs/voices/kerstin.js", "path": "voices/kerstin.js"},
        {"source": "docs/voices/thorsten.js", "path": "voices/thorsten.js"},
        {"source": "docs/voices/README.md", "path": "voices/README.md"},
        ...["action-edit-clear", "action-edit-find", "action-edit-pencil", "action-document-save", "action-window-close"]
          .map(name => ({source: "docs/icons/" + name + ".svg", path: "icons/" + name + ".svg"})),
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
      "workspaceScripts": templateChatWorkspaceScripts,
      "scripts": templateTimelineScripts,
      "styles": [],
      "bytes": 8811955
    }
  ],
  "purposes": [
    {
      "id": "landing",
      "name": "Landing page",
      "summary": "Introduce a product, explain its value and invite people in.",
      "example": "Turn an idea into a page people can visit, with a headline, feature cards, and a sample contact form.",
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
      "id": "chat",
      "name": "Basic Chat",
      "summary": "Build a chatbot with streaming replies and a separate page for model settings.",
      "example": "Connect a model and watch your own chatbot’s first answer arrive word by word.",
      "headline": "Chat with a model of your choice.",
      "chart": "none",
      "libraries": ["chat"],
      "blocks": [],
      "layout": "flow"
    },
    {
      "id": "chat-workbench",
      "name": "Workbench Chat",
      "summary": "Build a chat app with a searchable timeline, saved conversations, file attachments and model settings.",
      "example": "Ask about a document today, then find the conversation in your timeline and pick it up tomorrow.",
      "headline": "Find a past conversation and pick up where you left off.",
      "chart": "none",
      "libraries": ["chat-workbench"],
      "blocks": [],
      "layout": "flow"
    },
    {
      "id": "dashboard",
      "name": "Dashboard",
      "summary": "Track key metrics, compare trends in a chart, and explore recent activity in a searchable table.",
      "example": "Spot the busiest day on an interactive chart and find your strongest channel in the searchable table.",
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
      "id": "portfolio",
      "name": "Portfolio",
      "summary": "Showcase selected projects and introduce yourself on a portfolio site.",
      "example": "Put your best work on one page that you can send to a client, a collaborator, or a hiring manager.",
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
      "example": "Give scattered notes a home with a sidebar, a searchable index, and a live Markdown preview.",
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
      "example": "Bring a spreadsheet export and see which groups stand out, where data is missing, and what the numbers look like.",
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
      "id": "beepbox",
      "name": "BeepBox – Music sequencer",
      "summary": "Compose music on a note grid with multiple instrument tracks and reusable patterns.",
      "example": "Place notes and chords on a grid, adjust their length and volume, and repeat patterns across instrument tracks. Share the entire song in the URL fragment.",
      "headline": "Arrange your patterns into a song.",
      "chart": "none",
      "libraries": [],
      "blocks": ["music-sequencer"],
      "layout": "flow"
    },
    {
      "id": "kanban",
      "name": "Kanban board",
      "summary": "Track tasks on a Kanban board with custom columns, work-in-progress limits, checklists and due dates.",
      "example": "Drag a task from Backlog to Done, then reopen the board and find it right where you left it.",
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
      "example": "Write an idea in the browser, save it as Markdown, and pick up right where you left off.",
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
      "example": "Play a tiny treasure hunt right away. Dodge walls, collect crystals, and unlock the exit.",
      "headline": "Collect the crystals and reach the gate.",
      "chart": "none",
      "libraries": [],
      "blocks": [
        "playfield"
      ],
      "layout": "flow"
    },
    {
      "id": "glitchrail",
      "name": "GLITCHRAY – Tower defense",
      "appName": "GLITCHRAY",
      "summary": "Defend a data core across ten circuits with maze-like lanes, armored convoys, Jammers, and five towers.",
      "example": "Place Pulse inside a bend. Use Arc from sector 4 to chain hits across lanes, then unlock Lance in sector 7 to pick off Jammers at long range.",
      "headline": "Hold the line against the Overclock.",
      "chart": "none",
      "libraries": [],
      "blocks": ["tower-defense"],
      "layout": "flow"
    },
    {
      "id": "game-design",
      "name": "Game design lab",
      "summary": "Paint levels and sprites, playtest the rules and record what to change.",
      "example": "Paint a dungeon, draw your character pixel by pixel, then play the level you just made.",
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
      "id": "music-sequencer",
      "name": "BeepBox 3.0.13",
      "summary": "Compose, play and share a multi-track song."
    },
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
      "name": "Notes editor",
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
      "id": "tower-defense",
      "name": "Neon tower defense",
      "category": "games",
      "summary": "Ten sectors, five towers with later unlocks, multiple attack lanes and a final boss."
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
  "towerDefenseAssets": {
    "blocks": ["tower-defense"],
    "files": [
      { "source": "docs/js/template-glitchray-audio.js", "path": "js/glitchray-audio.js" },
      { "source": "docs/js/template-glitchray.js", "path": "js/glitchray.js" },
      { "source": "docs/templates/glitchray.css", "path": "css/glitchray.css" }
    ],
    "scripts": ["js/glitchray-audio.js", "js/glitchray.js"],
    "styles": ["css/glitchray.css"],
    "bytes": 46861
  },
  "sequencerAssets": {
    "blocks": ["music-sequencer"],
    "files": [
      { "source": "docs/templates/beepbox.css", "path": "css/beepbox.css" },
      { "source": "docs/jsx/beepbox-editor-3.0.13.js", "path": "js/beepbox-editor.js" },
      { "source": "docs/jsx/beepbox-player-3.0.13.min.js", "path": "js/beepbox-player.js" }
    ],
    "scripts": ["js/beepbox-editor.js"],
    "styles": ["css/beepbox.css"],
    "bytes": 1060617
  },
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
