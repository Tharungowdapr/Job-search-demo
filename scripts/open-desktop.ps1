param([switch]$InstallShortcut, [switch]$StartAtSignIn, [switch]$Background, [switch]$DisableStartup)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $root
if ($DisableStartup) {
    $startupLink = Join-Path ([Environment]::GetFolderPath('Startup')) 'Northstar.lnk'
    if (Test-Path -LiteralPath $startupLink) { Remove-Item -LiteralPath $startupLink }
    return
}
$node = (Get-Command node.exe).Source
$port = & $node --input-type=module -e "import {loadEnv} from './config/load-env.mjs'; loadEnv(); console.log(process.env.PORT || '8765')"
if ($LASTEXITCODE -ne 0 -or "$port" -notmatch '^\d+$' -or [int]$port -notin 1..65535) {
    throw 'Northstar could not read a valid port.'
}
$url = "http://127.0.0.1:$port"

if ($InstallShortcut -or $StartAtSignIn) {
    $shell = New-Object -ComObject WScript.Shell
    $folder = if ($StartAtSignIn) { 'Startup' } else { 'Desktop' }
    $shortcut = $shell.CreateShortcut((Join-Path ([Environment]::GetFolderPath($folder)) 'Northstar.lnk'))
    $shortcut.TargetPath = (Get-Command powershell.exe).Source
    $option = if ($StartAtSignIn) { '-Background' } else { '' }
    $shortcut.Arguments = "-NoProfile -STA -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$PSCommandPath`" $option"
    $shortcut.WorkingDirectory = $root
    $shortcut.Save()
    return
}

function Test-NorthstarReady {
    try {
        $health = Invoke-RestMethod -Uri "$url/healthz" -TimeoutSec 2 -ErrorAction Stop
        return ($health.ok -eq $true -and $health.app -eq 'Northstar')
    } catch { return $false }
}

function Start-NorthstarServer {
    if (Test-NorthstarReady) { return }
    if ($script:server -and -not $script:server.HasExited) { return }
    $logDir = Join-Path $root 'data'
    New-Item -ItemType Directory -Path $logDir -Force | Out-Null
    $env:NORTHSTAR_HOST = '127.0.0.1'
    $stamp = "$PID-$([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds())"
    $stderr = Join-Path $logDir "desktop-$stamp.stderr.log"
    $script:server = Start-Process -FilePath $node -ArgumentList 'server.mjs' -WorkingDirectory $root -WindowStyle Hidden -RedirectStandardError $stderr -RedirectStandardOutput (Join-Path $logDir "desktop-$stamp.stdout.log") -PassThru
    $deadline = (Get-Date).AddSeconds(30)
    do {
        Start-Sleep -Milliseconds 400
        $ready = Test-NorthstarReady
    } until ($ready -or (Get-Date) -ge $deadline -or $server.HasExited)
    if (-not $ready) {
        if (-not (Test-NorthstarReady)) { throw "Northstar did not start. Check $stderr." }
    }
}

function Open-NorthstarWindow {
$browser = @(
    "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe"
    "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe"
    "$env:LOCALAPPDATA\Microsoft\Edge\Application\msedge.exe"
    "$env:ProgramFiles\Google\Chrome\Application\chrome.exe"
    "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe"
    "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe"
) | Where-Object { Test-Path -LiteralPath $_ -PathType Leaf } | Select-Object -First 1
if (-not $browser) { throw 'Northstar needs Microsoft Edge or Google Chrome to open its desktop window.' }
Start-Process -FilePath $browser -ArgumentList "--app=$url/" -WindowStyle Normal
}

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
$created = $false
$signal = [System.Threading.EventWaitHandle]::new(
    $false, [System.Threading.EventResetMode]::AutoReset, "Local\NorthstarDesktop-$port", [ref]$created
)
if (-not $created) {
    if (-not $Background) { $signal.Set() | Out-Null }
    $signal.Dispose()
    return
}

$tray = [System.Windows.Forms.NotifyIcon]::new()
$tray.Icon = [System.Drawing.SystemIcons]::Application
$tray.Text = 'Northstar'
$tray.ContextMenuStrip = [System.Windows.Forms.ContextMenuStrip]::new()
$status = $tray.ContextMenuStrip.Items.Add('Checking local server…')
$status.Enabled = $false
function Invoke-NorthstarTrayAction([scriptblock]$Action) {
    try { & $Action }
    catch {
        $status.Text = 'Northstar needs attention'
        [System.Windows.Forms.MessageBox]::Show($_.Exception.Message, 'Northstar') | Out-Null
    }
}
$open = $tray.ContextMenuStrip.Items.Add('Open Northstar')
$open.add_Click({ Invoke-NorthstarTrayAction { Start-NorthstarServer; Open-NorthstarWindow } })
$tray.add_DoubleClick({ $open.PerformClick() })
$repair = $tray.ContextMenuStrip.Items.Add('Start local server')
$repair.add_Click({ Invoke-NorthstarTrayAction { Start-NorthstarServer } })
$logs = $tray.ContextMenuStrip.Items.Add('Open logs folder')
$logs.add_Click({ Invoke-NorthstarTrayAction { Invoke-Item -LiteralPath (Join-Path $root 'data') } })
$quit = $tray.ContextMenuStrip.Items.Add('Quit Northstar')
$quit.add_Click({ [System.Windows.Forms.Application]::ExitThread() })
$timer = [System.Windows.Forms.Timer]::new()
$timer.Interval = 500
$script:nextHealthCheck = [DateTime]::MinValue
$timer.add_Tick({
    if ($signal.WaitOne(0)) { $open.PerformClick() }
    if ([DateTime]::UtcNow -ge $script:nextHealthCheck) {
        $status.Text = if (Test-NorthstarReady) { 'Local server running' } else { 'Local server unavailable' }
        $script:nextHealthCheck = [DateTime]::UtcNow.AddSeconds(10)
    }
})
try {
    $tray.Visible = $true
    Invoke-NorthstarTrayAction {
        Start-NorthstarServer
        if (-not $Background) { Open-NorthstarWindow }
    }
    $timer.Start()
    [System.Windows.Forms.Application]::Run()
} finally {
    $timer.Dispose()
    $tray.Visible = $false
    $tray.ContextMenuStrip.Dispose()
    $tray.Dispose()
    $signal.Dispose()
    if ($script:server -and -not $script:server.HasExited) { $script:server.Kill() }
}
