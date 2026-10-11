param([string]$PreviewPath = '')
# Windows PowerShell 5.1: save this file as UTF-8 with BOM for Chinese labels.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
Add-Type -Path (Join-Path $PSScriptRoot 'launcher-theme.cs') -ReferencedAssemblies System.Windows.Forms, System.Drawing
[System.Windows.Forms.Application]::EnableVisualStyles()
$root = Split-Path -Parent $PSScriptRoot
$runtimeDir = if ($env:H3_RUNTIME_DIR) { [IO.Path]::GetFullPath($env:H3_RUNTIME_DIR) } else { Join-Path $root 'data' }
[IO.Directory]::CreateDirectory($runtimeDir) | Out-Null
$logPath = Join-Path $runtimeDir 'launcher.log'
$node = Get-Command node.exe -ErrorAction SilentlyContinue
if (-not $node) {
    [System.Windows.Forms.MessageBox]::Show('未找到 Node.js。请安装 Node.js 24 后重新打开。', 'MiniMax H3', 'OK', 'Error') | Out-Null
    exit 1
}

Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class H3Window {
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr FindWindow(string cls, string title);
    [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr handle, int command);
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr handle);
}
'@
$sha = [Security.Cryptography.SHA256]::Create()
$identity = [BitConverter]::ToString($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($runtimeDir.ToLowerInvariant()))).Replace('-', '').Substring(0, 24)
$sha.Dispose()
$title = "MiniMax H3 · 启动管理 — $root"
$created = $false
$mutex = [Threading.Mutex]::new($true, "Local\MiniMaxH3Launcher-$identity", [ref]$created)
if (-not $created -and -not $PreviewPath) {
    $handle = [H3Window]::FindWindow($null, $title)
    if ($handle -ne [IntPtr]::Zero) { [H3Window]::ShowWindow($handle, 9) | Out-Null; [H3Window]::SetForegroundWindow($handle) | Out-Null }
    $mutex.Dispose()
    exit
}

function Start-Node([string]$Arguments, [bool]$Capture = $false) {
    $info = [Diagnostics.ProcessStartInfo]::new()
    $info.FileName = $node.Source
    $info.Arguments = '"' + (Join-Path $PSScriptRoot 'start.mjs') + '" ' + $Arguments
    $info.WorkingDirectory = $root
    $info.UseShellExecute = $false
    $info.CreateNoWindow = $true
    $info.RedirectStandardOutput = $Capture
    $info.RedirectStandardError = $Capture
    if ($Capture) {
        $info.StandardOutputEncoding = [Text.Encoding]::UTF8
        $info.StandardErrorEncoding = [Text.Encoding]::UTF8
    }
    return [Diagnostics.Process]::Start($info)
}

$form = [H3Launcher.LauncherForm]::new()
$form.Text = $title
$form.ClientSize = [Drawing.Size]::new(680, 496)
$form.FormBorderStyle = 'None'
$form.MaximizeBox = $false
$form.StartPosition = 'CenterScreen'
$form.Font = [Drawing.Font]::new('Segoe UI', 10)
$form.BackColor = [H3Launcher.Theme]::Background
$form.ForeColor = [H3Launcher.Theme]::Text
$form.AutoScaleDimensions = [Drawing.SizeF]::new(96, 96)
$form.AutoScaleMode = 'Dpi'

function Add-Label($Text, $X, $Y, $Width, $Height, $Size = 10, $Parent = $form) {
    $label = [Windows.Forms.Label]::new()
    $label.Text = $Text
    $label.Location = [Drawing.Point]::new($X, $Y)
    $label.Size = [Drawing.Size]::new($Width, $Height)
    $label.Font = [Drawing.Font]::new('Segoe UI', $Size)
    $label.ForeColor = [H3Launcher.Theme]::Text
    $label.BackColor = [Drawing.Color]::Transparent
    $Parent.Controls.Add($label)
    return $label
}
function Add-Button($Text, $X, $Y, $Width, $Glyph = '') {
    $button = [H3Launcher.ActionButton]::new()
    $button.Text = $Text
    $button.Location = [Drawing.Point]::new($X, $Y)
    $button.Size = [Drawing.Size]::new($Width, 44)
    $button.Glyph = $Glyph
    $form.Controls.Add($button)
    return $button
}
$caption = Add-Label 'MiniMax Design  /  启动管理' 20 12 554 24 9
$caption.ForeColor = [H3Launcher.Theme]::Muted
$caption.Add_MouseDown({ param($sender, $eventArgs); if ($eventArgs.Button -eq 'Left') { $form.DragWindow() } })
$minimize = Add-Button '' 590 5 38 'minimize'
$close = Add-Button '' 631 5 38 'close'
foreach ($button in @($minimize, $close)) { $button.Height = 32; $button.Quiet = $true; $button.TabStop = $false }
$minimize.AccessibleName = '最小化'
$close.AccessibleName = '关闭启动器并停止服务'
$minimize.Add_Click({ $form.WindowState = 'Minimized' })
$close.Add_Click({ $form.Close() })
$brand = [H3Launcher.BrandMark]::new()
$brand.Location = [Drawing.Point]::new(30, 68)
$brand.Size = [Drawing.Size]::new(44, 44)
$form.Controls.Add($brand)
$heading = Add-Label 'MiniMax H3' 88 61 500 35 20
$subtitle = Add-Label 'H3 VIDEO WORKSPACE' 90 100 500 22 8
$subtitle.ForeColor = [H3Launcher.Theme]::Muted
$surface = [H3Launcher.Surface]::new()
$surface.Location = [Drawing.Point]::new(28, 140)
$surface.Size = [Drawing.Size]::new(624, 142)
$form.Controls.Add($surface)
$eyebrow = Add-Label '本地工作区' 22 19 578 23 9 $surface
$eyebrow.ForeColor = [H3Launcher.Theme]::Muted
$status = Add-Label '正在检查服务状态…' 22 52 578 35 16 $surface
$address = Add-Label '就绪后会自动打开浏览器' 22 100 578 25 10 $surface
$address.ForeColor = [H3Launcher.Theme]::Muted
$start = Add-Button '启动' 28 300 147 'play'
$open = Add-Button '打开界面' 187 300 147 'open'
$stop = Add-Button '停止' 346 300 147 'stop'
$restart = Add-Button '重启' 505 300 147 'restart'
$start.Primary = $true
$mock = [H3Launcher.ModeSwitch]::new()
$mock.Text = '模拟模式'
$mock.Location = [Drawing.Point]::new(30, 363)
$mock.Size = [Drawing.Size]::new(330, 30)
$form.Controls.Add($mock)
$mockHint = Add-Label '不调用真实接口，不消耗额度' 77 396 360 24 9
$mockHint.ForeColor = [H3Launcher.Theme]::Muted
$logs = Add-Button '查看日志' 520 366 132 'logs'
$logs.Quiet = $true
$divider = [Windows.Forms.Panel]::new()
$divider.Location = [Drawing.Point]::new(28, 436)
$divider.Size = [Drawing.Size]::new(624, 1)
$divider.BackColor = [H3Launcher.Theme]::Border
$form.Controls.Add($divider)
$note = Add-Label '关闭此窗口会停止服务；最小化可继续运行。' 30 452 620 26 9
$note.ForeColor = [H3Launcher.Theme]::Muted
$tips = [Windows.Forms.ToolTip]::new()
$tips.SetToolTip($note, '只关闭浏览器不会停止服务。停止前请确认画布已保存。')
$tips.SetToolTip($minimize, '最小化，服务继续运行')
$tips.SetToolTip($close, '关闭窗口并停止本地服务')
$start.TabIndex = 0; $open.TabIndex = 1; $stop.TabIndex = 2; $restart.TabIndex = 3; $mock.TabIndex = 4; $logs.TabIndex = 5
# A matching taskbar icon, drawn from the existing workspace wave mark.
$iconBitmap = [Drawing.Bitmap]::new(32, 32)
$iconGraphics = [Drawing.Graphics]::FromImage($iconBitmap)
$iconGraphics.SmoothingMode = 'AntiAlias'
[H3Launcher.Theme]::Wave($iconGraphics, [Drawing.RectangleF]::new(0, 0, 32, 32))
$iconStream = [IO.MemoryStream]::new()
$iconBitmap.Save($iconStream, [Drawing.Imaging.ImageFormat]::Png)
$iconGraphics.Dispose()
$iconBitmap.Dispose()
$iconPng = $iconStream.ToArray()
$iconStream.Dispose()
$icoStream = [IO.MemoryStream]::new()
$icoWriter = [IO.BinaryWriter]::new($icoStream)
$icoWriter.Write([uint16]0); $icoWriter.Write([uint16]1); $icoWriter.Write([uint16]1)
$icoWriter.Write([byte]32); $icoWriter.Write([byte]32); $icoWriter.Write([byte]0); $icoWriter.Write([byte]0)
$icoWriter.Write([uint16]1); $icoWriter.Write([uint16]32); $icoWriter.Write([uint32]$iconPng.Length); $icoWriter.Write([uint32]22)
$icoWriter.Write($iconPng); $icoWriter.Flush(); $icoStream.Position = 0
$form.Icon = [Drawing.Icon]::new($icoStream)
$open.Enabled = $false
$stop.Enabled = $false
$restart.Enabled = $false
$start.Enabled = $false

$script:state = 'unknown'
$script:url = $null
$script:worker = $null
$script:query = $null
$script:command = $null
$script:pending = ''
$script:closing = $false
$script:allowClose = $false
$script:initial = $true
$script:autoOpen = $false
$script:lastFailure = $false
$script:startAt = [DateTime]::MinValue
$script:queryAt = [DateTime]::MinValue

function Start-ServiceRun {
    # Rotate only our log; never delete or change project data.
    if ((Test-Path -LiteralPath $logPath) -and (Get-Item -LiteralPath $logPath).Length -gt 5MB) {
        Move-Item -LiteralPath $logPath -Destination "$logPath.previous" -Force
    }
    if ($script:closing) { return }
    $flags = '--no-open --parent-pid ' + $PID + ' --log-file "' + $logPath + '"'
    if ($mock.Checked) { $flags += ' --mock' }
    $script:worker = Start-Node $flags $true
    $script:startAt = [DateTime]::Now
    $script:state = 'starting'
    $script:lastFailure = $false
    $script:autoOpen = $true
    $status.Text = '正在启动，请稍候…'
    $start.Enabled = $false
    $mock.Enabled = $false
}
function Stop-ServiceRun([string]$Next = '') {
    if ($script:command -and -not $script:command.HasExited) { return }
    $script:pending = $Next
    $flags = '--stop --log-file "' + $logPath + '"'
    if ($script:worker -and -not $script:worker.HasExited) { $flags += ' --wait-pid ' + $script:worker.Id }
    $script:command = Start-Node $flags $true
    $script:autoOpen = $false
    $status.Text = '正在停止服务…'
    $start.Enabled = $false
    $restart.Enabled = $false
    $stop.Enabled = $false
}
function Open-App {
    if ($script:url -match '^http://127\.0\.0\.1:[0-9]+$') { Start-Process -FilePath $script:url }
}
$start.Add_Click({ Start-ServiceRun })
$open.Add_Click({ Open-App })
$stop.Add_Click({ Stop-ServiceRun })
$restart.Add_Click({ Stop-ServiceRun 'restart' })
$logs.Add_Click({
    if (-not (Test-Path -LiteralPath $logPath)) { [IO.File]::WriteAllText($logPath, '') }
    Start-Process -FilePath notepad.exe -ArgumentList ('"' + $logPath + '"')
})
$form.Add_FormClosing({
    param($sender, $eventArgs)
    if ($script:allowClose -or $PreviewPath) { return }
    $eventArgs.Cancel = $true
    if (-not $script:closing) { $script:closing = $true; Stop-ServiceRun 'close' }
})

$timer = [Windows.Forms.Timer]::new()
$timer.Interval = 400
$timer.Add_Tick({
    try {
        if ($script:command -and $script:command.HasExited) {
            $exitCode = $script:command.ExitCode
            $script:command.Dispose()
            $script:command = $null
            $next = $script:pending
            $script:pending = ''
            if ($exitCode -ne 0) {
                $script:closing = $false
                $status.Text = '停止失败，请查看日志后重试。'
                return
            }
            if ($next -eq 'close') { $script:allowClose = $true; $form.Close(); return }
            if ($next -eq 'restart') { Start-ServiceRun; return }
        }
        if ($script:query -and $script:query.HasExited) {
            $output = $script:query.StandardOutput.ReadToEnd()
            $script:query.Dispose()
            $script:query = $null
            $snapshot = $output | ConvertFrom-Json
            # A new supervisor needs a moment to bind its control pipe.
            if ($snapshot.state -eq 'stopped' -and $script:worker -and -not $script:worker.HasExited -and ([DateTime]::Now - $script:startAt).TotalSeconds -lt 5) { return }
            $script:state = $snapshot.state
            $script:url = $snapshot.url
            $busy = $script:command -or $script:closing
            $running = $script:state -in @('ready', 'starting', 'stopping')
            $start.Enabled = -not $running -and -not $busy
            $stop.Enabled = $running -and -not $busy
            $restart.Enabled = $script:state -eq 'ready' -and -not $busy
            $open.Enabled = $script:state -eq 'ready' -and -not $busy
            $mock.Enabled = -not $running -and -not $busy
            if (-not $busy) {
                $status.Text = switch ($script:state) {
                    'ready' { if ($snapshot.mock) { '● 运行中 · 模拟模式' } else { '● 运行中' } }
                    'starting' { '正在启动，请稍候…' }
                    'stopping' { '正在停止服务…' }
                    default { if ($script:lastFailure) { '启动失败，请点「查看日志」了解原因。' } else { '○ 已停止' } }
                }
            }
            $address.Text = if ($script:state -eq 'ready') { $script:url } else { '就绪后会自动打开浏览器' }
            if ($script:worker -and $script:worker.HasExited) {
                if ($script:worker.ExitCode -ne 0) {
                    $script:lastFailure = $true
                    $errorOutput = $script:worker.StandardError.ReadToEnd()
                    if ($errorOutput) { [IO.File]::AppendAllText($logPath, $errorOutput) }
                    $status.Text = '启动失败，请点「查看日志」了解原因。'
                }
                $script:worker.Dispose()
                $script:worker = $null
            }
            if ($script:state -eq 'ready' -and $script:autoOpen) { $script:autoOpen = $false; Open-App }
            if ($script:initial -and -not $busy) {
                $script:initial = $false
                if ($running) { if ($script:state -eq 'ready') { Open-App } else { $script:autoOpen = $true } }
                else { Start-ServiceRun }
            }
        }
        if (-not $script:query) { $script:query = Start-Node '--status --json' $true; $script:queryAt = [DateTime]::Now }
        elseif (([DateTime]::Now - $script:queryAt).TotalSeconds -gt 6) {
            $script:query.Kill()
            $script:query.Dispose()
            $script:query = $null
            $status.Text = '状态检查超时，请查看日志。'
        }
    } catch {
        $status.Text = '操作失败，请查看日志。'
        [IO.File]::AppendAllText($logPath, "`r`n$($_.Exception.Message)`r`n")
        $start.Enabled = $true
    }
})
$form.Add_Shown({
    if ($PreviewPath) {
        $status.Text = '○ 已停止'
        $start.Enabled = $true
        $bitmap = [Drawing.Bitmap]::new($form.Width, $form.Height)
        $form.DrawToBitmap($bitmap, [Drawing.Rectangle]::new(0, 0, $form.Width, $form.Height))
        $bitmap.Save($PreviewPath)
        $bitmap.Dispose()
        $form.Close()
    } else { $timer.Start() }
})
try { [Windows.Forms.Application]::Run($form) }
finally {
    $timer.Dispose()
    $tips.Dispose()
    if ($script:query -and -not $script:query.HasExited) { $script:query.Kill() }
    if ($created) { $mutex.ReleaseMutex() }
    $mutex.Dispose()
    $form.Icon.Dispose()
    $form.Dispose()
    $icoWriter.Dispose()
    $icoStream.Dispose()
}
