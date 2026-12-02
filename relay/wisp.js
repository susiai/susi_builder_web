// Local TCP-only Wisp v1 relay. Run: node relay/wisp.js --help
// Windows Script Host can also launch the adjacent PowerShell relay.
// Keep the source parseable by classic JScript as well as Node.js.
(function () {
    var defaultOrigins = "https://susi.ai, file://, null and HTTP(S) on localhost, 127.0.0.1 or [::1] (any port)";
    var usage = [
        "node relay/wisp.js [--port 6680] [--origin https://susi.ai] [--cert chain.pem --key key.pem]",
        "cscript //nologo relay\\wisp.js [--port 6680] [--origin https://susi.ai]",
        "The listener uses 127.0.0.1. Press Ctrl+C to stop. The guest name host.unkernel reaches the host.",
        "Default browser origins: " + defaultOrigins + ".",
        "Node accepts repeated --origin options. The Windows launcher uses the adjacent wisp.ps1."
    ].join("\n");

    function options(args) {
        var result = { port: 6680, origins: [] };
        for (var i = 0; i < args.length; i++) {
            var flag = args[i];
            if (flag === "-h" || flag === "--help") return { help: true };
            var value = args[++i];
            if (!value || value.substring(0, 2) === "--") throw new Error("Missing value for " + flag);
            switch (flag) {
            case "--port":
                if (!/^\d+$/.test(value) || +value < 1 || +value > 65535) throw new Error("Invalid port");
                result.port = +value;
                break;
            case "--origin": result.origins.push(value); break;
            case "--cert": result.cert = value; break;
            case "--key": result.key = value; break;
            default: throw new Error("Unknown option: " + flag);
            }
        }
        if (!!result.cert !== !!result.key) throw new Error("Use --cert and --key together");
        return result;
    }

    function launchWindows() {
        var args = [];
        for (var i = 0; i < WScript.Arguments.length; i++) args.push(WScript.Arguments.Item(i));
        var config = options(args);
        if (config.help) { WScript.Echo(usage); return 0; }
        if (config.cert || config.origins.length > 1) throw new Error("For TLS or multiple origins, run wisp.ps1 directly.");
        var origin = config.origins[0];
        // Only pass a literal browser origin to the child process.
        if (origin && origin !== "null" && origin !== "file://" && !/^https?:\/\/(?:[A-Za-z0-9.-]+|\[[0-9A-Fa-f:]+\])(?::[0-9]+)?$/.test(origin)) {
            throw new Error("Expected an exact HTTP or HTTPS browser origin, file://, or null");
        }
        var files = new ActiveXObject("Scripting.FileSystemObject");
        var shell = new ActiveXObject("WScript.Shell");
        shell.CurrentDirectory = files.GetParentFolderName(WScript.ScriptFullName);
        if (!files.FileExists("wisp.ps1")) throw new Error("Place wisp.ps1 beside wisp.js");
        var exe = shell.ExpandEnvironmentStrings("%SystemRoot%") + "\\System32\\WindowsPowerShell\\v1.0\\powershell.exe";
        return shell.Run('"' + exe + '" -NoProfile -File ".\\wisp.ps1" -Port ' +
            config.port + (origin ? ' -Origin "' + origin + '"' : ""), 1, true);
    }

    if (typeof WScript !== "undefined") {
        try { WScript.Quit(launchWindows()); }
        catch (error) { WScript.Echo(error.message); WScript.Quit(1); }
        return;
    }

    var http = require("http");
    var https = require("https");
    var net = require("net");
    var fs = require("fs");
    var crypto = require("crypto");
    var utf8 = new (require("util").TextDecoder)("utf-8", { fatal: true, ignoreBOM: true });
    var MAX_DATA = 65536, MAX_MESSAGE = MAX_DATA + 5;
    var WINDOW = 8;
    var credit = Buffer.alloc(4);
    credit.writeUInt32LE(WINDOW, 0);

    function frame(opcode, payload) {
        var length = payload.length;
        var headerLength = length < 126 ? 2 : length <= 65535 ? 4 : 10;
        var bytes = Buffer.alloc(headerLength + length);
        bytes[0] = 128 | opcode;
        if (headerLength === 2) bytes[1] = length;
        else if (headerLength === 4) { bytes[1] = 126; bytes.writeUInt16BE(length, 2); }
        else { bytes[1] = 127; bytes.writeUInt32BE(length, 6); }
        payload.copy(bytes, headerLength);
        return bytes;
    }

    function validClose(payload) {
        if (!payload.length) return 0;
        if (payload.length < 2) return 1002;
        var code = payload.readUInt16BE(0);
        if (!(code >= 3000 && code <= 4999) &&
            !(code >= 1000 && code <= 1014 && code !== 1004 && code !== 1005 && code !== 1006)) return 1002;
        try { utf8.decode(payload.subarray(2)); }
        catch (error) { return 1007; }
        return 0;
    }

    function session(socket, head) {
        var streams = new Map();
        var closed = false, blocked = false;
        var header = null, mask = null, size = 0, fragments = null, used = 0;

        function cleanup() {
            closed = true;
            streams.forEach(function (stream) {
                clearTimeout(stream.timer);
                stream.peer.destroy();
            });
            streams.clear();
        }
        function close(payload) {
            cleanup();
            socket.end(frame(8, payload));
            socket.setTimeout(5000, function () { socket.destroy(); });
        }
        function fail(code) {
            var payload = Buffer.alloc(2);
            payload.writeUInt16BE(code, 0);
            close(payload);
        }
        function send(opcode, payload) {
            if (!socket.write(frame(opcode, payload)) && !blocked) {
                blocked = true;
                streams.forEach(function (stream) { stream.peer.pause(); });
            }
        }
        function packet(kind, id, payload) {
            var message = Buffer.allocUnsafe(5 + payload.length);
            message[0] = kind;
            message.writeUInt32LE(id, 1);
            payload.copy(message, 5);
            send(2, message);
        }
        function finish(id, stream, reason) {
            if (streams.get(id) !== stream) return;
            streams["delete"](id);
            clearTimeout(stream.timer);
            stream.peer.destroy();
            if (reason) packet(4, id, Buffer.from([reason]));
        }
        function connect(id, payload) {
            if (streams.has(id)) return fail(1002);
            var host = "", port = 0;
            if (payload.length >= 4 && payload.length <= 1015 && payload[0] === 1) {
                port = payload.readUInt16LE(1);
                try { host = utf8.decode(payload.subarray(3)); } catch (error) { host = ""; }
            }
            if (!host || host.length > 253 || /[\s\x00-\x1f\x7f-\x9f]/.test(host) || !port) {
                return packet(4, id, Buffer.from([0x41]));
            }
            if (streams.size >= 64) return packet(4, id, Buffer.from([0x49]));
            if (host.toLowerCase() === "host.unkernel") host = "127.0.0.1";
            console.error("Connecting to TCP host %s on port %d", JSON.stringify(host), port);
            var peer = net.createConnection({ host: host, port: port });
            var stream = { peer: peer, remaining: WINDOW, drained: 0 };
            streams.set(id, stream);
            stream.timer = setTimeout(function () { finish(id, stream, 0x43); }, 15000);
            peer.once("connect", function () { clearTimeout(stream.timer); });
            peer.on("data", function (data) {
                for (var offset = 0; offset < data.length; offset += MAX_DATA) {
                    packet(2, id, data.subarray(offset, offset + MAX_DATA));
                }
            });
            if (blocked) peer.pause();
            peer.on("error", function (error) {
                var reasons = { ECONNREFUSED: 0x44, ETIMEDOUT: 0x43, ENOTFOUND: 0x42,
                    EAI_AGAIN: 0x42, EHOSTUNREACH: 0x42, ENETUNREACH: 0x42 };
                finish(id, stream, reasons[error.code] || 3);
            });
            peer.once("close", function () { finish(id, stream, 2); });
        }
        function receive(message) {
            if (message.length < 5) return fail(1002);
            var id = message.readUInt32LE(1);
            if (!id) return fail(1002);
            var stream = streams.get(id);
            switch (message[0]) {
            case 1: connect(id, message.subarray(5)); break;
            case 2:
                if (!stream) break; // Raced a CLOSE from the destination.
                if (!stream.remaining) return fail(1008);
                stream.remaining--;
                // net.Socket queues early DATA until the outbound connect completes.
                stream.peer.write(message.subarray(5), function (error) {
                    if (error || streams.get(id) !== stream) return;
                    if (++stream.drained === WINDOW) {
                        stream.drained = 0;
                        stream.remaining = WINDOW;
                        packet(3, id, credit);
                    }
                });
                break;
            case 4:
                if (message.length !== 6) return fail(1002);
                if (stream) finish(id, stream, 0);
                break;
            default: fail(1002);
            }
        }
        function onFrame(opcode, final, bytes) {
            if (opcode === 8) {
                var status = validClose(bytes);
                return status ? fail(status) : close(bytes);
            }
            if (opcode === 9) return send(10, bytes);
            if (opcode === 10) return;
            if (opcode === 1) return fail(1003);
            if (opcode === 2 && !fragments) {
                if (final) return receive(bytes);
                fragments = Buffer.allocUnsafe(MAX_MESSAGE);
                used = 0;
            } else if (opcode !== 0 || !fragments) return fail(1002);
            if (used + bytes.length > MAX_MESSAGE) return fail(1009);
            bytes.copy(fragments, used);
            used += bytes.length;
            if (final) {
                var message = fragments.subarray(0, used);
                fragments = null;
                receive(message);
            }
        }
        function readFrames() {
            while (!closed && !blocked) {
                if (!header) {
                    header = socket.read(2);
                    if (!header) return;
                    if (header.length !== 2) return fail(1002);
                    size = header[1] & 127;
                    if ((header[0] & 112) || !(header[1] & 128) ||
                        ((header[0] & 8) && (!(header[0] & 128) || size > 125))) return fail(1002);
                }
                if (!mask) {
                    var extra = size < 126 ? 0 : size === 126 ? 2 : 8;
                    var info = socket.read(extra + 4);
                    if (!info) return;
                    if (info.length !== extra + 4) return fail(1002);
                    if (extra === 2) {
                        size = info.readUInt16BE(0);
                        if (size < 126) return fail(1002);
                    } else if (extra === 8) {
                        if (info[0] & 128) return fail(1002);
                        if (info.readUInt32BE(0)) return fail(1009);
                        size = info.readUInt32BE(4);
                        if (size < 65536) return fail(1002);
                    }
                    if (size > MAX_MESSAGE) return fail(1009);
                    mask = info.subarray(extra);
                }
                var bytes = size ? socket.read(size) : Buffer.alloc(0);
                if (!bytes) return;
                if (bytes.length !== size) return fail(1002);
                for (var i = 0; i < bytes.length; i++) bytes[i] ^= mask[i % 4];
                var flags = header[0];
                header = mask = null;
                onFrame(flags & 15, !!(flags & 128), bytes);
            }
        }
        socket.on("error", function () { cleanup(); socket.destroy(); });
        socket.once("close", cleanup);
        socket.once("end", function () { cleanup(); socket.end(); });
        socket.on("drain", function () {
            if (closed) return;
            blocked = false;
            streams.forEach(function (stream) { stream.peer.resume(); });
            readFrames();
        });
        if (head.length) socket.unshift(head);
        socket.on("readable", readFrames);
        packet(3, 0, credit);
    }

    function allowsOrigin(origin, origins) {
        if (origins.length) return origins.indexOf(origin) >= 0;
        if (origin === "https://susi.ai" || origin === "file://" || origin === "null") return true;
        var local = /^https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::([0-9]{1,5}))?$/.exec(origin);
        return local !== null && (!local[1] || Number(local[1]) <= 65535);
    }

    function upgrade(origins, req, socket, head) {
        var headers = req.headers, key = headers["sec-websocket-key"];
        var seen = Object.create(null), duplicate = false;
        for (var i = 0; i < req.rawHeaders.length; i += 2) {
            var name = req.rawHeaders[i].toLowerCase();
            if (seen[name]) duplicate = true;
            seen[name] = true;
        }
        var status = "";
        if (duplicate || req.method !== "GET" || req.url !== "/" || req.httpVersion !== "1.1" ||
            !headers.host || (headers.upgrade || "").toLowerCase() !== "websocket" ||
            (headers.connection || "").toLowerCase().split(/\s*,\s*/).indexOf("upgrade") < 0 ||
            headers["sec-websocket-version"] !== "13" || !/^[A-Za-z0-9+/]{22}==$/.test(key || "")) {
            status = "400 Bad Request";
        } else if (headers.origin !== undefined && !allowsOrigin(headers.origin, origins)) {
            status = "403 Forbidden";
        }
        socket.on("error", function () { socket.destroy(); });
        if (status) {
            socket.end("HTTP/1.1 " + status + "\r\nConnection: close\r\nContent-Length: 0\r\n\r\n");
            return;
        }
        var accept = crypto.createHash("sha1").update(key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").digest("base64");
        socket.write("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n" +
                     "Sec-WebSocket-Accept: " + accept + "\r\n\r\n");
        session(socket, head);
    }

    function run(config) {
        function ordinaryRequest(req, res) {
            res.writeHead(400, { Connection: "close" });
            res.end("Expected a Wisp WebSocket connection at /\n");
        }
        var opts = { maxHeaderSize: 16384 };
        var server;
        if (config.cert) {
            opts.cert = fs.readFileSync(config.cert);
            opts.key = fs.readFileSync(config.key);
            server = https.createServer(opts, ordinaryRequest);
        } else server = http.createServer(opts, ordinaryRequest);
        server.headersTimeout = 10000;
        server.maxConnections = 64;
        server.on("upgrade", function (req, socket, head) { upgrade(config.origins, req, socket, head); });
        server.on("error", function (error) { console.error(error.message); process.exitCode = 1; });
        server.listen(config.port, "127.0.0.1", function () {
            console.log("Unkernel Wisp relay listening on %s://127.0.0.1:%d/", config.cert ? "wss" : "ws", config.port);
            console.log("Allowed browser origins: " + (config.origins.join(", ") || defaultOrigins));
            console.log("Press Ctrl+C to stop.");
        });
    }

    try {
        var config = options(process.argv.slice(2));
        if (config.help) console.log(usage);
        else run(config);
    } catch (error) {
        console.error(error.message);
        process.exitCode = 1;
    }
}());
