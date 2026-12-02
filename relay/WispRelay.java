// Local TCP-only Wisp v1 relay. JDK 11+: java relay/WispRelay.java --help
// Java 8+: javac relay/WispRelay.java && java -cp relay WispRelay
import java.io.*;
import java.net.*;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.CharacterCodingException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Paths;
import java.security.GeneralSecurityException;
import java.security.KeyStore;
import java.security.MessageDigest;
import java.util.*;
import java.util.concurrent.*;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import javax.net.ServerSocketFactory;
import javax.net.SocketFactory;
import javax.net.ssl.*;

public final class WispRelay {
    private static final int MAX_DATA = 65536, MAX_MESSAGE = MAX_DATA + 5, WINDOW = 8;
    private static final byte[] CREDIT = {WINDOW, 0, 0, 0};
    private static final byte[] STOP = new byte[0];
    private static final String GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";

    private static final String DEFAULT_ORIGINS = "https://susi.ai, file://, null and HTTP(S) on localhost, 127.0.0.1 or [::1] (any port)";
    private static final Pattern LOCAL_ORIGIN = Pattern.compile("https?://(?:localhost|127\\.0\\.0\\.1|\\[::1\\])(?::([0-9]{1,5}))?");

    private static boolean allowsOrigin(String origin, Set<String> origins) {
        if (!origins.isEmpty()) return origins.contains(origin);
        if ("https://susi.ai".equals(origin) || "file://".equals(origin) || "null".equals(origin)) return true;
        Matcher local = LOCAL_ORIGIN.matcher(origin);
        return local.matches() && (local.group(1) == null || Integer.parseInt(local.group(1)) <= 65535);
    }

    // Cap pending DNS/connects and blocked socket operations across all clients.
    private static ThreadPoolExecutor workers(int limit) {
        return new ThreadPoolExecutor(0, limit, 30, TimeUnit.SECONDS, new SynchronousQueue<Runnable>());
    }

    private static final class ProtocolError extends IOException {
        private static final long serialVersionUID = 1L;
        final int code;
        ProtocolError(int code) { this.code = code; }
    }

    private static String utf8(byte[] bytes, int start) throws CharacterCodingException {
        return StandardCharsets.UTF_8.newDecoder()
            .decode(ByteBuffer.wrap(bytes, start, bytes.length - start)).toString();
    }

    private static void closeSocket(Socket socket) {
        try { socket.close(); } catch (IOException ignored) { }
    }

    static final class Session {
        final Socket client;
        final Set<String> origins;
        final SocketFactory sockets;
        final ExecutorService workers;
        final Map<Integer, Pipe> streams = new HashMap<>();
        final DataInputStream in;
        final DataOutputStream out;
        boolean closing;

        Session(Socket client, Set<String> origins, SocketFactory sockets, ExecutorService workers) throws IOException {
            this.client = client;
            this.origins = origins;
            this.sockets = sockets;
            this.workers = workers;
            in = new DataInputStream(new BufferedInputStream(client.getInputStream()));
            out = new DataOutputStream(new BufferedOutputStream(client.getOutputStream()));
        }

        void run() throws IOException {
            try {
                client.setSoTimeout(10000);
                if (!upgrade()) return;
                client.setSoTimeout(0);
                packet(3, 0, CREDIT, CREDIT.length);
                readFrames();
            } catch (ProtocolError e) {
                closeFrame(new byte[] {(byte)(e.code >>> 8), (byte)e.code});
            } finally {
                // Unblock any downstream writer before taking its session lock.
                closeSocket(client);
                synchronized (this) {
                    closing = true;
                    for (Pipe pipe : streams.values()) pipe.stop();
                    streams.clear();
                }
            }
        }

        private boolean upgrade() throws IOException {
            ByteArrayOutputStream request = new ByteArrayOutputStream();
            int tail = 0;
            long started = System.nanoTime();
            while (request.size() < 16384 && System.nanoTime() - started < TimeUnit.SECONDS.toNanos(10)) {
                int b = in.readUnsignedByte();
                request.write(b);
                tail = (tail << 8) | b;
                if (tail == 0x0d0a0d0a) break;
            }
            String[] lines = request.toString("ISO-8859-1").split("\r\n");
            Map<String, String> headers = new TreeMap<>(String.CASE_INSENSITIVE_ORDER);
            boolean valid = tail == 0x0d0a0d0a && lines.length > 0 && lines[0].equals("GET / HTTP/1.1");
            for (int i = 1; valid && i < lines.length; i++) {
                int colon = lines[i].indexOf(':');
                valid = colon > 0 && headers.put(lines[i].substring(0, colon), lines[i].substring(colon + 1).trim()) == null;
            }
            String key = headers.getOrDefault("Sec-WebSocket-Key", "");
            String origin = headers.get("Origin");
            String status = null;
            if (!valid || headers.getOrDefault("Host", "").isEmpty() || !key.matches("[A-Za-z0-9+/]{22}==") ||
                !"websocket".equalsIgnoreCase(headers.get("Upgrade")) || !"13".equals(headers.get("Sec-WebSocket-Version")) ||
                !Arrays.asList(headers.getOrDefault("Connection", "").toLowerCase(Locale.ROOT).split("\\s*,\\s*")).contains("upgrade")) {
                status = "400 Bad Request";
            } else if (origin != null && !allowsOrigin(origin, origins)) {
                status = "403 Forbidden";
            }
            if (status != null) {
                out.writeBytes("HTTP/1.1 " + status + "\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
                out.flush();
                return false;
            }
            try {
                byte[] hash = MessageDigest.getInstance("SHA-1").digest((key + GUID).getBytes(StandardCharsets.US_ASCII));
                out.writeBytes("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n" +
                               "Sec-WebSocket-Accept: " + Base64.getEncoder().encodeToString(hash) + "\r\n\r\n");
                out.flush();
                return true;
            } catch (GeneralSecurityException e) {
                throw new IOException(e);
            }
        }

        private synchronized void frame(int opcode, byte[] payload) throws IOException {
            if (closing) return;
            try {
                out.writeByte(128 | opcode);
                if (payload.length < 126) out.writeByte(payload.length);
                else if (payload.length <= 65535) { out.writeByte(126); out.writeShort(payload.length); }
                else { out.writeByte(127); out.writeLong(payload.length); }
                out.write(payload);
                out.flush();
            } catch (IOException e) {
                closeSocket(client);
                throw e;
            }
        }

        private void packet(int kind, int id, byte[] payload, int count) throws IOException {
            ByteBuffer message = ByteBuffer.allocate(5 + count).order(ByteOrder.LITTLE_ENDIAN);
            message.put((byte)kind).putInt(id).put(payload, 0, count);
            frame(2, message.array());
        }

        private synchronized void closeFrame(byte[] payload) throws IOException {
            frame(8, payload);
            closing = true;
        }

        private void readFrames() throws IOException {
            ByteArrayOutputStream partial = null;
            while (true) {
                int flags = in.readUnsignedByte(), second = in.readUnsignedByte();
                int opcode = flags & 15, size = second & 127;
                boolean last = (flags & 128) != 0;
                if ((flags & 112) != 0 || (second & 128) == 0 || (opcode >= 8 && (!last || size > 125)))
                    throw new ProtocolError(1002);
                if (size == 126) {
                    size = in.readUnsignedShort();
                    if (size < 126) throw new ProtocolError(1002);
                } else if (size == 127) {
                    long length = in.readLong();
                    if (length < 65536) throw new ProtocolError(1002);
                    if (length > MAX_MESSAGE) throw new ProtocolError(1009);
                    size = (int)length;
                }
                byte[] mask = new byte[4], payload = new byte[size];
                in.readFully(mask);
                in.readFully(payload);
                for (int i = 0; i < size; i++) payload[i] ^= mask[i % 4];
                switch (opcode) {
                case 8:
                    if (size == 1) throw new ProtocolError(1002);
                    if (size >= 2) {
                        int code = Short.toUnsignedInt(ByteBuffer.wrap(payload).getShort());
                        if ((code < 3000 || code > 4999) &&
                            (code < 1000 || code > 1014 || code == 1004 || code == 1005 || code == 1006))
                            throw new ProtocolError(1002);
                        try { utf8(payload, 2); }
                        catch (CharacterCodingException e) { throw new ProtocolError(1007); }
                    }
                    closeFrame(payload);
                    return;
                case 9: frame(10, payload); continue;
                case 10: continue;
                case 1: throw new ProtocolError(1003);
                case 2:
                    if (partial != null) throw new ProtocolError(1002);
                    if (last) { receive(payload); continue; }
                    partial = new ByteArrayOutputStream();
                    break;
                case 0:
                    if (partial == null) throw new ProtocolError(1002);
                    break;
                default: throw new ProtocolError(1002);
                }
                if (partial.size() + size > MAX_MESSAGE) throw new ProtocolError(1009);
                partial.write(payload);
                if (last) {
                    receive(partial.toByteArray());
                    partial = null;
                }
            }
        }

        private synchronized void receive(byte[] message) throws IOException {
            if (message.length < 5) throw new ProtocolError(1002);
            ByteBuffer header = ByteBuffer.wrap(message).order(ByteOrder.LITTLE_ENDIAN);
            int kind = header.get(), id = header.getInt();
            if (id == 0) throw new ProtocolError(1002);
            Pipe pipe = streams.get(id);
            switch (kind) {
            case 1:
                if (pipe != null) throw new ProtocolError(1002);
                open(id, message);
                break;
            case 2:
                if (pipe != null && (pipe.remaining-- <= 0 || !pipe.queue.offer(message))) throw new ProtocolError(1008);
                break;
            case 4:
                if (message.length != 6) throw new ProtocolError(1002);
                if (pipe != null) finish(pipe, 0);
                break;
            default: throw new ProtocolError(1002);
            }
        }

        private void open(int id, byte[] message) throws IOException {
            String host = "";
            int port = 0;
            if (message.length >= 9 && message.length <= 1020 && message[5] == 1) {
                port = (message[6] & 255) | ((message[7] & 255) << 8);
                try { host = utf8(message, 8); } catch (CharacterCodingException ignored) { }
            }
            if (host.isEmpty() || host.length() > 253 || port == 0 ||
                host.codePoints().anyMatch(c -> Character.isISOControl(c) || Character.isWhitespace(c) || Character.getType(c) == Character.FORMAT)) {
                packet(4, id, new byte[] {0x41}, 1);
                return;
            }
            if (streams.size() >= 64) { packet(4, id, new byte[] {0x49}, 1); return; }
            if ("host.unkernel".equalsIgnoreCase(host)) host = "127.0.0.1";
            System.err.printf("Connecting to TCP host '%s' on port %d%n", host, port);
            Pipe pipe = new Pipe(id, host, port);
            streams.put(id, pipe);
            try { workers.execute(pipe::connectAndRead); }
            catch (RejectedExecutionException e) { finish(pipe, 0x49); }
        }

        private synchronized void finish(Pipe pipe, int reason) {
            if (!streams.remove(pipe.id, pipe)) return;
            pipe.stop();
            if (reason != 0) {
                try { packet(4, pipe.id, new byte[] {(byte)reason}, 1); }
                catch (IOException e) { closeSocket(client); }
            }
        }

        private final class Pipe {
            final int id, port;
            final String host;
            final Socket peer;
            final BlockingQueue<byte[]> queue = new ArrayBlockingQueue<>(WINDOW);
            int remaining = WINDOW;

            Pipe(int id, String host, int port) throws IOException {
                this.id = id;
                this.host = host;
                this.port = port;
                this.peer = sockets.createSocket();
            }

            void stop() {
                closeSocket(peer);
                queue.clear();
                queue.offer(STOP);
            }

            void connectAndRead() {
                int reason = 2;
                try {
                    peer.connect(new InetSocketAddress(host, port), 15000);
                    workers.execute(this::upload);
                    InputStream input = peer.getInputStream();
                    byte[] buf = new byte[MAX_DATA];
                    int n;
                    while ((n = input.read(buf)) >= 0) {
                        synchronized (Session.this) {
                            if (streams.get(id) != this) return;
                            packet(2, id, buf, n);
                        }
                    }
                } catch (SocketTimeoutException e) { reason = 0x43; }
                catch (ConnectException e) { reason = 0x44; }
                catch (UnknownHostException | NoRouteToHostException e) { reason = 0x42; }
                catch (RejectedExecutionException e) { reason = 0x49; }
                catch (IOException e) { reason = 3; }
                finally { finish(this, reason); }
            }

            void upload() {
                try {
                    OutputStream output = peer.getOutputStream();
                    int written = 0;
                    while (true) {
                        byte[] message = queue.take();
                        if (message == STOP) return;
                        output.write(message, 5, message.length - 5);
                        if (++written == WINDOW) {
                            synchronized (Session.this) {
                                if (streams.get(id) != this) return;
                                remaining = WINDOW;
                                packet(3, id, CREDIT, CREDIT.length);
                            }
                            written = 0;
                        }
                    }
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                } catch (IOException e) {
                    finish(this, 3);
                }
            }
        }
    }

    static SSLContext tlsContext(String path) throws IOException, GeneralSecurityException {
        String env = System.getenv("WISP_KEYSTORE_PASSWORD");
        char[] password = env != null ? env.toCharArray() :
            System.console() == null ? null : System.console().readPassword("PKCS#12 password: ");
        if (password == null) throw new IllegalArgumentException("Set WISP_KEYSTORE_PASSWORD or run from a terminal");
        try (InputStream file = Files.newInputStream(Paths.get(path))) {
            KeyStore store = KeyStore.getInstance("PKCS12");
            store.load(file, password);
            KeyManagerFactory keys = KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm());
            keys.init(store, password);
            SSLContext tls = SSLContext.getInstance("TLS");
            tls.init(keys.getKeyManagers(), null, null);
            return tls;
        } finally { Arrays.fill(password, '\0'); }
    }

    public static void main(String[] args) {
        int port = 6680;
        Set<String> origins = new LinkedHashSet<>();
        String keystore = null;
        try {
            for (int i = 0; i < args.length; i++) {
                String flag = args[i];
                if (flag.equals("--help") || flag.equals("-h")) {
                    System.out.println("java relay/WispRelay.java [--port 6680] [--origin https://susi.ai] [--keystore file.p12]\n" +
                        "Listens on IPv4 loopback. Use host.unkernel in the guest to reach host services.\n" +
                        "Default browser origins: " + DEFAULT_ORIGINS + ".\n" +
                        "Use --origin to replace the defaults. Repeat for each exact origin. Native clients may omit Origin.\n" +
                        "For WSS, supply a PKCS#12 private key and certificate chain. Enter the password\n" +
                        "at the prompt or set WISP_KEYSTORE_PASSWORD. Press Ctrl+C to stop.");
                    return;
                }
                if (++i == args.length || args[i].isEmpty() || args[i].startsWith("--"))
                    throw new IllegalArgumentException("Missing value for " + flag);
                switch (flag) {
                case "--port": port = Integer.parseInt(args[i]); break;
                case "--origin": origins.add(args[i]); break;
                case "--keystore": keystore = args[i]; break;
                default: throw new IllegalArgumentException("Unknown option: " + flag);
                }
            }
            if (port < 1 || port > 65535) throw new IllegalArgumentException("Port must be between 1 and 65535");
            ServerSocketFactory factory = keystore == null ? ServerSocketFactory.getDefault() : tlsContext(keystore).getServerSocketFactory();
            try (ServerSocket server = factory.createServerSocket(port, 16, InetAddress.getByName("127.0.0.1"))) {
                ExecutorService clients = workers(16), streams = workers(128);
                System.out.printf("Unkernel Wisp relay listening on %s://127.0.0.1:%d/%n", keystore == null ? "ws" : "wss", port);
                System.out.println("Allowed browser origins: " + (origins.isEmpty() ? DEFAULT_ORIGINS : String.join(", ", origins)));
                System.out.println("Press Ctrl+C to stop.");
                try {
                    while (true) {
                        Socket client = server.accept();
                        try {
                            clients.execute(() -> {
                                try { new Session(client, origins, SocketFactory.getDefault(), streams).run(); }
                                catch (IOException e) { closeSocket(client); }
                            });
                        } catch (RejectedExecutionException e) { closeSocket(client); }
                    }
                } finally { clients.shutdownNow(); streams.shutdownNow(); }
            }
        } catch (IOException | GeneralSecurityException | IllegalArgumentException e) {
            System.err.println("WispRelay: " + e.getMessage());
            System.exit(1);
        }
    }
}
