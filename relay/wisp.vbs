Option Explicit
' Windows Script Host entry point for the adjacent PowerShell Wisp relay.
' Run: cscript //nologo relay\wisp.vbs [--port 6680] [--origin https://susi.ai]

Sub Fail(message)
    WScript.Echo "wisp.vbs: " & message
    WScript.Quit 1
End Sub

Function Matches(value, pattern)
    Dim regex, results
    Set regex = New RegExp
    regex.Pattern = pattern
    Set results = regex.Execute(value)
    Matches = False
    If results.Count > 0 Then Matches = (results(0).Length = Len(value))
End Function

Dim args, i, flag, value, port, origin
Set args = WScript.Arguments
port = 6680
origin = ""

i = 0
Do While i < args.Count
    flag = args.Item(i)
    Select Case flag
        Case "--help", "-h"
            WScript.Echo "cscript //nologo relay\wisp.vbs [--port 6680] [--origin https://susi.ai]" & vbCrLf & _
                "Runs wisp.ps1 from the same folder. The relay listens on 127.0.0.1. Press Ctrl+C to stop." & vbCrLf & _
                "Use host.unkernel in the guest to reach the host. For TLS or multiple origins, run wisp.ps1 directly."
            WScript.Quit 0
        Case "--port", "--origin"
            If i + 1 >= args.Count Then Fail "Missing value for " & flag
            i = i + 1
            value = args.Item(i)
        Case Else
            Fail "Unknown option: " & flag
    End Select

    If flag = "--port" Then
        If Not Matches(value, "^[0-9]{1,5}$") Then Fail "Expected a port between 1 and 65535"
        port = CLng(value)
        If port < 1 Or port > 65535 Then Fail "Expected a port between 1 and 65535"
    ElseIf flag = "--origin" Then
        If origin <> "" Then Fail "For multiple origins, run wisp.ps1 directly"
        If value <> "null" And value <> "file://" And Not Matches(value, "^https?://([A-Za-z0-9.-]+|\[[0-9A-Fa-f:]+\])(:[0-9]+)?$") Then
            Fail "Expected an exact HTTP or HTTPS browser origin, file://, or null"
        End If
        origin = value
    End If
    i = i + 1
Loop

Dim files, shell, exe, command, exitCode
Set files = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")
shell.CurrentDirectory = files.GetParentFolderName(WScript.ScriptFullName)
If Not files.FileExists("wisp.ps1") Then Fail "Place wisp.ps1 beside wisp.vbs"

exe = shell.ExpandEnvironmentStrings("%SystemRoot%") & "\System32\WindowsPowerShell\v1.0\powershell.exe"
command = """" & exe & """ -NoProfile -File "".\wisp.ps1"" -Port " & port
If origin <> "" Then command = command & " -Origin """ & origin & """"
On Error Resume Next
exitCode = shell.Run(command, 1, True)
If Err.Number <> 0 Then Fail "Could not start Windows PowerShell. " & Err.Description
On Error GoTo 0
WScript.Quit exitCode
