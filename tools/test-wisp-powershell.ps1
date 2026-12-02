#requires -Version 5.1
# Run this script in Windows PowerShell 5.1 or pwsh 7. All traffic stays local.
$ErrorActionPreference = 'Stop'
$relayScript = Join-Path (Split-Path $PSScriptRoot) 'relay/wisp.ps1'
$origin = 'http://localhost:8000'
$cancel = [Threading.CancellationTokenSource]::new(30000)

function Assert-True([bool]$Condition, [string]$Message) {
    if (!$Condition) { throw $Message }
}

function Send-Packet([byte]$Type, [uint32]$Id, [byte[]]$Bytes, [bool]$Fragment = $false) {
    $packet = [byte[]]::new(5 + $Bytes.Length)
    $packet[0] = $Type
    [BitConverter]::GetBytes($Id).CopyTo($packet, 1)
    $Bytes.CopyTo($packet, 5)
    $start = 0
    if ($Fragment) {
        $first = [ArraySegment[byte]]::new($packet, 0, 3)
        [void]$ws.SendAsync($first, 'Binary', $false, $cancel.Token).GetAwaiter().GetResult()
        $start = 3
    }
    $rest = [ArraySegment[byte]]::new($packet, $start, $packet.Length - $start)
    [void]$ws.SendAsync($rest, 'Binary', $true, $cancel.Token).GetAwaiter().GetResult()
}

function Read-Packet {
    $buffer = [byte[]]::new(65541)
    $offset = 0
    do {
        $slice = [ArraySegment[byte]]::new($buffer, $offset, $buffer.Length - $offset)
        $part = $ws.ReceiveAsync($slice, $cancel.Token).GetAwaiter().GetResult()
        Assert-True ($part.MessageType -eq 'Binary') 'Expected a binary response'
        $offset += $part.Count
    } until ($part.EndOfMessage)
    Assert-True ($offset -ge 5) 'Truncated Wisp packet'
    return @{ Type = $buffer[0]; Id = [BitConverter]::ToUInt32($buffer, 1)
              Count = $offset - 5; Buffer = $buffer }
}

function Expect-Control([int]$Type, [uint32]$Id, [int]$Value) {
    $packet = Read-Packet
    Assert-True ($packet.Type -eq $Type -and $packet.Id -eq $Id) 'Unexpected Wisp control packet'
    if ($Type -eq 3) {
        Assert-True ($packet.Count -eq 4 -and [BitConverter]::ToUInt32($packet.Buffer, 5) -eq $Value) 'Wrong credit'
    } else {
        Assert-True ($packet.Count -eq 1 -and $packet.Buffer[5] -eq $Value) 'Wrong close reason'
    }
}

$service = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, 0)
$portProbe = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, 0)
$relay = [PowerShell]::Create()
$ws = $peer = $null
try {
    $service.Start()
    $portProbe.Start()
    $port = $portProbe.LocalEndpoint.Port
    $portProbe.Stop()
    $endpoint = [uri]"ws://127.0.0.1:$port/"
    [void]$relay.AddCommand($relayScript).AddParameter('Port', $port)
    $run = $relay.BeginInvoke()
    # A successful upgrade also confirms the default user can bind the port.
    do {
        $cancel.Token.ThrowIfCancellationRequested()
        if ($run.IsCompleted) { [void]$relay.EndInvoke($run); throw 'Relay exited at startup' }
        $ws = [Net.WebSockets.ClientWebSocket]::new()
        $ws.Options.SetRequestHeader('Origin', $origin)
        try { [void]$ws.ConnectAsync($endpoint, $cancel.Token).GetAwaiter().GetResult(); break }
        catch { $ws.Dispose(); Start-Sleep -Milliseconds 100 }
    } while ($true)
    Expect-Control 3 0 8

    $denied = [Net.WebSockets.ClientWebSocket]::new()
    try {
        $denied.Options.SetRequestHeader('Origin', 'https://untrusted.invalid')
        $rejected = $false
        try { [void]$denied.ConnectAsync($endpoint, $cancel.Token).GetAwaiter().GetResult() }
        catch { $rejected = $true }
        Assert-True $rejected 'Unexpected upgrade for a disallowed origin'
    } finally { $denied.Dispose() }

    $destination = [byte[]](@(1) + [BitConverter]::GetBytes([uint16]$service.LocalEndpoint.Port) +
                            [Text.Encoding]::UTF8.GetBytes('host.unkernel'))
    Send-Packet 1 7 $destination
    $pattern = [byte[]]::new(65536)
    [Random]::new(42).NextBytes($pattern)
    Send-Packet 2 7 $pattern $true
    $accept = $service.AcceptTcpClientAsync()
    Assert-True ($accept.Wait(5000)) 'Relay failed to reach host.unkernel'
    $peer = $accept.GetAwaiter().GetResult()
    $peer.ReceiveTimeout = 5000
    $net = $peer.GetStream()
    $received = [byte[]]::new($pattern.Length)
    $offset = 0
    while ($offset -lt $received.Length) {
        $count = $net.Read($received, $offset, $received.Length - $offset)
        Assert-True ($count -gt 0) 'Early TCP EOF'
        $offset += $count
    }
    Assert-True ([Convert]::ToBase64String($received) -ceq [Convert]::ToBase64String($pattern)) 'Changed TCP payload'
    for ($i = 1; $i -lt 8; $i++) { Send-Packet 2 7 ([byte[]]@($i)) }
    Expect-Control 3 7 8
    Send-Packet 2 7 ([byte[]]@(8))
    foreach ($i in 1..8) { Assert-True ($net.ReadByte() -eq $i) 'TCP upload order or credit failure' }

    # The first stream stays open while a second TCP stream carries a reply.
    Send-Packet 1 9 $destination
    $accept = $service.AcceptTcpClientAsync()
    Assert-True ($accept.Wait(5000)) 'Relay failed to open a concurrent stream'
    $second = $accept.GetAwaiter().GetResult()
    try {
        $second.GetStream().WriteByte(73)
        $reply = Read-Packet
        Assert-True ($reply.Type -eq 2 -and $reply.Id -eq 9 -and
                     $reply.Count -eq 1 -and $reply.Buffer[5] -eq 73) 'Crossed TCP streams'
        Send-Packet 4 9 ([byte[]]@(2))
        $second.ReceiveTimeout = 5000
        Assert-True ($second.GetStream().ReadByte() -eq -1) 'Guest CLOSE left the TCP stream open'
    } finally { $second.Close() }

    # A refused UDP stream must leave the active TCP stream usable.
    $destination[0] = 2
    Send-Packet 1 8 $destination
    Expect-Control 4 8 0x41
    $net.WriteByte(231)
    $reply = Read-Packet
    Assert-True ($reply.Type -eq 2 -and $reply.Id -eq 7 -and $reply.Count -eq 1 -and
                 $reply.Buffer[5] -eq 231) 'Wrong forwarded TCP reply'
    $peer.Close()
    Expect-Control 4 7 2
    [void]$ws.CloseAsync('NormalClosure', 'done', $cancel.Token).GetAwaiter().GetResult()
    Write-Output "Passed Wisp loopback tests on PowerShell $($PSVersionTable.PSVersion)"
} finally {
    if ($peer) { $peer.Close() }
    if ($ws) { $ws.Dispose() }
    $relay.Stop()
    $relay.Dispose()
    $portProbe.Stop()
    $service.Stop()
    $cancel.Dispose()
}
