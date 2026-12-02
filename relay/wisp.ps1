#requires -Version 5.1
<#
.SYNOPSIS
    Run a local TCP-only Unkernel Wisp v1 relay in the foreground.
.DESCRIPTION
    Windows PowerShell 5.1 and PowerShell 7 use their bundled .NET libraries.
    Run as a regular user. The endpoint is ws://127.0.0.1:6680/ by default.
    Each allowed browser origin can connect to TCP services reachable by this
    machine. Defaults allow https://susi.ai, file://, null and local HTTP(S) sites on any port.
    Use -Origin to supply a replacement list of exact origins. Native local clients may omit Origin. In the guest, host.unkernel
    resolves through the relay to the host's IPv4 loopback. Press Ctrl+C to stop.
.EXAMPLE
    .\relay\wisp.ps1
.EXAMPLE
    ./relay/wisp.ps1 -Port 6681 -Origin 'http://localhost:8000','https://susi.ai'
.EXAMPLE
    .\relay\wisp.ps1 -Certificate (Get-Item Cert:\CurrentUser\My\YOUR_THUMBPRINT)
    Serve wss:// using a certificate with a private key, trusted by the browser
    for the endpoint hostname. On other platforms pass an X509Certificate2.
#>
[CmdletBinding()]
param(
    [ValidateRange(1, 65535)][int]$Port = 6680,
    [ValidateNotNullOrEmpty()][string[]]$Origin,
    [System.Security.Cryptography.X509Certificates.X509Certificate2]$Certificate
)

$ErrorActionPreference = 'Stop'

# Each browser connection has its own PowerShell runspace. Within it, one
# event loop owns all Wisp streams and serializes writes to the WebSocket.
$serveClient = {
    param($Client, [string[]]$Origins, $Certificate)
    $ErrorActionPreference = 'Stop'
    $maxMessage = 65536 + 5  # Unkernel's largest DATA payload plus Wisp header.
    $window = 8
    $credit = [BitConverter]::GetBytes([uint32]$window)
    $streams = @{}
    $utf8 = [Text.UTF8Encoding]::new($false, $true)

    function Send-HttpText([string]$Text) {
        $bytes = [Text.Encoding]::ASCII.GetBytes($Text)
        $wire.Write($bytes, 0, $bytes.Length)
    }

    function Test-BrowserOrigin([string]$Value) {
        if ($Origins.Count) { return $Origins -ccontains $Value }
        if ($Value -ceq 'https://susi.ai' -or $Value -ceq 'file://' -or $Value -ceq 'null') { return $true }
        if ($Value -cnotmatch '\Ahttps?://(?:localhost|127\.0\.0\.1|\[::1\])(?::([0-9]{1,5}))?\z') { return $false }
        return !$Matches[1] -or [int]$Matches[1] -le 65535
    }

    function Open-WebSocket {
        # Buffer reads to avoid a socket read per byte. Stop exactly at the
        # empty line, retaining pipelined WebSocket bytes in the same buffer.
        $head = [Text.StringBuilder]::new()
        $tail = 0
        $clock = [Diagnostics.Stopwatch]::StartNew()
        while ($head.Length -lt 16384 -and $clock.Elapsed.TotalSeconds -lt 10) {
            $value = $incoming.ReadByte()
            if ($value -lt 0) { return $false }
            [void]$head.Append([char]$value)
            $tail = (($tail -band 0xffffff) -shl 8) -bor $value
            if ($tail -eq 0x0d0a0d0a) { break }
        }
        $status = '400 Bad Request'
        try {
            $lines = $head.ToString() -split "`r`n"
            if ($tail -ne 0x0d0a0d0a -or $lines[0] -cne 'GET / HTTP/1.1') {
                throw 'Invalid request'
            }
            $headers = @{}
            for ($i = 1; $i -lt $lines.Length - 2; $i++) {
                $line = $lines[$i]
                $colon = $line.IndexOf(':')
                if ($colon -lt 1) { throw 'Invalid header' }
                $name = $line.Substring(0, $colon)
                if ($headers.ContainsKey($name)) { throw 'Duplicate header' }
                $headers[$name] = $line.Substring($colon + 1).Trim()
            }
            $key = $headers['Sec-WebSocket-Key']
            if (!$headers['Host'] -or $headers['Upgrade'] -ne 'websocket' -or
                ($headers['Connection'] -split '\s*,\s*') -notcontains 'upgrade' -or
                $headers['Sec-WebSocket-Version'] -ne '13' -or
                !$key -or [Convert]::FromBase64String($key).Length -ne 16) {
                throw 'Invalid WebSocket upgrade'
            }
            if ($headers.ContainsKey('Origin') -and !(Test-BrowserOrigin $headers['Origin'])) {
                $status = '403 Forbidden'
                throw 'Browser origin denied'
            }
        } catch {
            Send-HttpText "HTTP/1.1 $status`r`nConnection: close`r`nContent-Length: 0`r`n`r`n"
            return $false
        }
        $sha = [Security.Cryptography.SHA1]::Create()
        try {
            $challenge = [Text.Encoding]::ASCII.GetBytes($key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11')
            $accept = [Convert]::ToBase64String($sha.ComputeHash($challenge))
        } finally { $sha.Dispose() }
        Send-HttpText ("HTTP/1.1 101 Switching Protocols`r`nUpgrade: websocket`r`n" +
                       "Connection: Upgrade`r`nSec-WebSocket-Accept: $accept`r`n`r`n")
        return $true
    }

    function Send-Frame([int]$Opcode, [byte[]]$Payload) {
        $length = $Payload.Length
        if ($length -lt 126) {
            $header = [byte[]]@(128 + $Opcode; $length)
        } elseif ($length -le 65535) {
            $header = [byte[]]@(128 + $Opcode; 126; $length -shr 8; $length -band 255)
        } else {
            $header = [byte[]]@(128 + $Opcode; 127; 0; 0; 0; 0; 0; $length -shr 16;
                                ($length -shr 8) -band 255; $length -band 255)
        }
        $wire.Write($header, 0, $header.Length)
        if ($length) { $wire.Write($Payload, 0, $length) }
    }

    function Send-Packet([int]$Kind, [uint32]$Id, [byte[]]$Data, [int]$Count) {
        $packet = [byte[]]::new(5 + $Count)
        $packet[0] = $Kind
        [BitConverter]::GetBytes($Id).CopyTo($packet, 1)
        [Array]::Copy($Data, 0, $packet, 5, $Count)
        Send-Frame 2 $packet
    }

    function Stop-Protocol([int]$Code) {
        Send-Frame 8 ([byte[]]@($Code -shr 8; $Code -band 255))
        throw "WebSocket closed ($Code)"
    }

    function Read-Bytes([int]$Count) {
        $bytes = [byte[]]::new($Count)
        $offset = 0
        while ($offset -lt $Count) {
            $n = $incoming.Read($bytes, $offset, $Count - $offset)
            if (!$n) { throw 'WebSocket disconnected' }
            $offset += $n
        }
        return ,$bytes
    }

    function Read-Frame([int]$First) {
        $opcode = $First -band 15
        $final = [bool]($First -band 128)
        $second = $incoming.ReadByte()
        if ($second -lt 0) { throw 'WebSocket disconnected' }
        $size = $second -band 127
        if (($First -band 112) -or !($second -band 128) -or
            ($opcode -ge 8 -and (!$final -or $size -gt 125))) { Stop-Protocol 1002 }
        if ($size -ge 126) {
            $width = if ($size -eq 126) { 2 } else { 8 }
            $size = 0
            foreach ($b in (Read-Bytes $width)) {
                $size = $size * 256 + $b
                if ($size -gt $maxMessage) { Stop-Protocol 1009 }
            }
            if ($size -lt 126 -or ($width -eq 8 -and $size -lt 65536)) { Stop-Protocol 1002 }
        }
        $mask = Read-Bytes 4
        $bytes = Read-Bytes $size
        if ($size) {
            # Expand the four-byte mask and XOR in .NET, including binary zeros.
            $pad = [byte[]]::new($size)
            [Array]::Copy($mask, $pad, [Math]::Min(4, $size))
            for ($n = 4; $n -lt $size; $n *= 2) {
                [Array]::Copy($pad, 0, $pad, $n, [Math]::Min($n, $size - $n))
            }
            $bits = [Collections.BitArray]::new($bytes)
            $bits.Xor([Collections.BitArray]::new($pad)).CopyTo($bytes, 0)
        }
        return @{ Opcode = $opcode; Final = $final; Bytes = $bytes }
    }

    function Remove-Stream([uint32]$Id) {
        if ($streams.ContainsKey($Id)) {
            $streams[$Id].Client.Close()
            $streams.Remove($Id)
        }
    }

    function Open-Stream([uint32]$Id, [byte[]]$Packet) {
        if ($streams.ContainsKey($Id)) { Stop-Protocol 1002 }
        if ($Packet.Length -lt 9 -or $Packet.Length -gt 1020 -or $Packet[5] -ne 1) {
            Send-Packet 4 $Id ([byte[]]@(0x41)) 1
            return
        }
        $remotePort = [BitConverter]::ToUInt16($Packet, 6)
        try { $name = $utf8.GetString($Packet, 8, $Packet.Length - 8) }
        catch { $name = '' }
        if (!$name -or $name.Length -gt 253 -or $name -match '[\p{C}\s]' -or !$remotePort) {
            Send-Packet 4 $Id ([byte[]]@(0x41)) 1
            return
        }
        if ($streams.Count -ge 64) {
            Send-Packet 4 $Id ([byte[]]@(0x49)) 1
            return
        }
        if ($name -eq 'host.unkernel') { $name = '127.0.0.1' }
        [Console]::Error.WriteLine("Connecting to TCP host '$name' on port $remotePort")
        $peer = $null
        try {
            $address = $null
            if ([Net.IPAddress]::TryParse($name, [ref]$address)) {
                $peer = [Net.Sockets.TcpClient]::new($address.AddressFamily)
                $connect = $peer.ConnectAsync($address, [int]$remotePort)
            } else {
                $peer = [Net.Sockets.TcpClient]::new()
                $connect = $peer.ConnectAsync($name, [int]$remotePort)
            }
            $streams[$Id] = @{
                Client = $peer; Connect = $connect; Clock = [Diagnostics.Stopwatch]::StartNew()
                Net = $null; Read = $null; Write = $null; Drained = 0
                Queue = [Collections.Generic.Queue[byte[]]]::new()
                Buffer = [byte[]]::new(65536)
            }
        } catch {
            if ($peer) { $peer.Close() }
            Send-Packet 4 $Id ([byte[]]@(0x42)) 1
        }
    }

    function Receive-Packet([byte[]]$Packet) {
        if ($Packet.Length -lt 5) { Stop-Protocol 1002 }
        $id = [BitConverter]::ToUInt32($Packet, 1)
        if (!$id) { Stop-Protocol 1002 }
        switch ($Packet[0]) {
            1 { Open-Stream $id $Packet }
            2 {
                $s = $streams[$id]
                if ($s) {
                    if ($s.Queue.Count -ge $window) { Stop-Protocol 1008 }
                    $s.Queue.Enqueue($Packet)
                }
            }
            4 {
                if ($Packet.Length -ne 6) { Stop-Protocol 1002 }
                Remove-Stream $id
            }
            default { Stop-Protocol 1002 }
        }
    }

    function Update-Stream([uint32]$Id, $State, $Pending) {
        $reason = 0
        try {
            if ($State.Connect) {
                if (!$State.Connect.IsCompleted) {
                    if ($State.Clock.Elapsed.TotalSeconds -ge 15) { throw [TimeoutException]::new() }
                    $Pending.Add($State.Connect)
                    return
                }
                [void]$State.Connect.GetAwaiter().GetResult()
                $State.Connect = $null
                $State.Net = $State.Client.GetStream()
            }
            if ($State.Write -and $State.Write.IsCompleted) {
                [void]$State.Write.GetAwaiter().GetResult()
                $State.Write = $null
                $State.Drained++
                if ($State.Drained -eq $window) {
                    Send-Packet 3 $Id $credit $credit.Length
                    $State.Drained = 0
                }
            }
            if (!$State.Write -and $State.Queue.Count) {
                $data = $State.Queue.Dequeue()
                $State.Write = $State.Net.WriteAsync($data, 5, $data.Length - 5)
            }
            if ($State.Write) { $Pending.Add($State.Write) }
            if ($State.Read -and $State.Read.IsCompleted) {
                $count = $State.Read.GetAwaiter().GetResult()
                $State.Read = $null
                if ($count) { Send-Packet 2 $Id $State.Buffer $count }
                else { $reason = 2 }
            }
            if (!$reason) {
                if (!$State.Read) {
                    $State.Read = $State.Net.ReadAsync($State.Buffer, 0, $State.Buffer.Length)
                }
                $Pending.Add($State.Read)
            }
        } catch {
            $cause = $_.Exception.GetBaseException()
            $reason = 3
            if ($cause -is [TimeoutException]) { $reason = 0x43 }
            if ($cause -is [Net.Sockets.SocketException]) {
                switch ($cause.SocketErrorCode) {
                    'ConnectionRefused' { $reason = 0x44 }
                    'TimedOut'          { $reason = 0x43 }
                    'HostNotFound'      { $reason = 0x42 }
                    'HostUnreachable'   { $reason = 0x42 }
                }
            }
        }
        if ($reason) {
            Remove-Stream $Id
            Send-Packet 4 $Id ([byte[]]@($reason)) 1
        }
    }

    $wire = $incoming = $partial = $null
    try {
        $Client.NoDelay = $true
        $Client.ReceiveTimeout = 10000
        $Client.SendTimeout = 10000
        $wire = $Client.GetStream()
        if ($Certificate) {
            $wire = [Net.Security.SslStream]::new($wire, $false)
            $wire.AuthenticateAsServer($Certificate, $false, [Security.Authentication.SslProtocols]::Tls12, $false)
        }
        $incoming = [IO.BufferedStream]::new($wire, 8192)
        if (!(Open-WebSocket)) { return }
        Send-Packet 3 0 $credit $credit.Length
        $first = [byte[]]::new(1)
        $next = $incoming.ReadAsync($first, 0, 1)
        while ($true) {
            if ($next.IsCompleted) {
                if (!$next.GetAwaiter().GetResult()) { return }
                $frame = Read-Frame $first[0]
                switch ($frame.Opcode) {
                    8 {
                        $body = $frame.Bytes
                        if ($body.Length -eq 1) { Stop-Protocol 1002 }
                        if ($body.Length -ge 2) {
                            $code = 256 * $body[0] + $body[1]
                            if (($code -lt 3000 -or $code -gt 4999) -and
                                $code -notin (1000,1001,1002,1003,1007,1008,1009,1010,1011,1012,1013,1014)) {
                                Stop-Protocol 1002
                            }
                            try { [void]$utf8.GetString($body, 2, $body.Length - 2) }
                            catch { Stop-Protocol 1007 }
                        }
                        Send-Frame 8 $body
                        return
                    }
                    9 { Send-Frame 10 $frame.Bytes }
                    10 { } # Pong
                    1 { Stop-Protocol 1003 }
                    default {
                        if ($frame.Opcode -eq 2 -and !$partial) { $partial = [IO.MemoryStream]::new() }
                        elseif ($frame.Opcode -ne 0 -or !$partial) { Stop-Protocol 1002 }
                        if ($partial.Length + $frame.Bytes.Length -gt $maxMessage) { Stop-Protocol 1009 }
                        $partial.Write($frame.Bytes, 0, $frame.Bytes.Length)
                        if ($frame.Final) {
                            Receive-Packet $partial.ToArray()
                            $partial.Dispose()
                            $partial = $null
                        }
                    }
                }
                $next = $incoming.ReadAsync($first, 0, 1)
            }
            $pending = [Collections.Generic.List[Threading.Tasks.Task]]::new()
            $pending.Add($next)
            foreach ($id in @($streams.Keys)) { Update-Stream $id $streams[$id] $pending }
            [void][Threading.Tasks.Task]::WaitAny($pending.ToArray(), 1000)
        }
    } finally {
        foreach ($s in $streams.Values) { $s.Client.Close() }
        $Client.Close()
        if ($partial) { $partial.Dispose() }
        if ($incoming) { $incoming.Dispose() }
        if ($wire) { $wire.Dispose() }
    }
}

if ($Certificate -and !$Certificate.HasPrivateKey) { throw 'The WSS certificate needs a private key.' }
$listener = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, $Port)
$sessions = [Collections.ArrayList]::new()
try {
    $listener.Start()
    $scheme = if ($Certificate) { 'wss' } else { 'ws' }
    Write-Host "Unkernel Wisp relay listening on ${scheme}://127.0.0.1:$Port/"
    $allowed = if ($Origin) { $Origin -join ', ' } else { 'https://susi.ai, file://, null and HTTP(S) on localhost, 127.0.0.1 or [::1] (any port)' }
    Write-Host "Allowed browser origins: $allowed"
    Write-Host 'Press Ctrl+C to stop.'
    $accept = $listener.AcceptTcpClientAsync()
    while ($true) {
        for ($i = $sessions.Count - 1; $i -ge 0; $i--) {
            $entry = $sessions[$i]
            if ($entry.Handle.IsCompleted) {
                try { [void]$entry.Worker.EndInvoke($entry.Handle) }
                catch { Write-Verbose ($_.Exception.GetBaseException().Message) }
                $entry.Worker.Dispose()
                $sessions.RemoveAt($i)
            }
        }
        if (!$accept.Wait(200)) { continue }
        $client = $accept.GetAwaiter().GetResult()
        $accept = $listener.AcceptTcpClientAsync()
        if ($sessions.Count -ge 16) { $client.Close(); continue }
        $worker = [PowerShell]::Create()
        try {
            [void]$worker.AddScript($serveClient.ToString()).AddArgument($client).AddArgument($Origin).AddArgument($Certificate)
            $handle = $worker.BeginInvoke()
            [void]$sessions.Add(@{ Client = $client; Worker = $worker; Handle = $handle })
        } catch {
            $client.Close()
            $worker.Dispose()
            throw
        }
    }
} finally {
    $listener.Stop()
    foreach ($entry in $sessions) { $entry.Client.Close() }
    foreach ($entry in $sessions) { $entry.Worker.Dispose() }
}
