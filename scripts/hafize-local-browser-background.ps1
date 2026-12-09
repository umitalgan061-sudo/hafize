[CmdletBinding()]
param(
    [ValidateSet('Install','Run','Status','Code','Start','Stop','Uninstall')]
    [string]$Action = 'Status',
    [string]$ApprovedMapIp = ''
)
$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot
$Identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$Sid = $Identity.User
$TaskName = 'Hafize-LocalBrowser-' + $Sid.Value
$StateDir = Join-Path $env:LOCALAPPDATA 'HafizeLocalBrowser'
$CodeFile = Join-Path $StateDir 'pairing.dpapi'
$Self = $PSCommandPath

function Assert-Pin {
    if (!$ApprovedMapIp) { return }
    $parts = $ApprovedMapIp.Split('.')
    if ($parts.Count -ne 4 -or @($parts | Where-Object { $_ -notmatch '^(0|[1-9][0-9]{0,2})$' -or [int]$_ -gt 255 }).Count) { throw 'Onayli IPv4 adresi gecersiz.' }
    $a = [int]$parts[0]; $b = [int]$parts[1]
    if (!($a -eq 10 -or ($a -eq 172 -and $b -ge 16 -and $b -le 31) -or ($a -eq 192 -and $b -eq 168))) { throw 'Yalnizca kurum BT onayli RFC1918 IPv4 kullanilabilir.' }
}
function Get-Node {
    $node = Get-Command node.exe -CommandType Application -ErrorAction Stop | Select-Object -First 1
    $version = & $node.Source --version
    if ($LASTEXITCODE -ne 0 -or $version -notmatch '^v(\d+)\.' -or [int]$Matches[1] -lt 24) { throw 'Node.js 24+ gerekli.' }
    return $node.Source
}
function Protect-State {
    if (!(Test-Path -LiteralPath $StateDir)) { New-Item -ItemType Directory -Path $StateDir | Out-Null }
    $item = Get-Item -LiteralPath $StateDir -Force
    if (!$item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Guvenli durum dizini bulunamadi.' }
    $acl = New-Object Security.AccessControl.DirectorySecurity
    $acl.SetOwner($Sid)
    $acl.SetAccessRuleProtection($true,$false)
    foreach ($id in @($Sid,(New-Object Security.Principal.SecurityIdentifier('S-1-5-18')))) {
        $rule = New-Object Security.AccessControl.FileSystemAccessRule($id,'FullControl','ContainerInherit,ObjectInherit','None','Allow')
        $acl.AddAccessRule($rule)
    }
    Set-Acl -LiteralPath $StateDir -AclObject $acl
}
function Clear-Code {
    if (Test-Path -LiteralPath $CodeFile) {
        $item = Get-Item -LiteralPath $CodeFile -Force
        if ($item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Guvensiz eslesme dosyasi.' }
        Remove-Item -LiteralPath $CodeFile -Force
    }
}
function Get-OwnedTask {
    $task = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
    if ($task -and (@($task.Actions).Count -ne 1 -or $task.Actions[0].Arguments -notlike ('* -File "' + $Self + '" -Action Run*'))) {
        throw 'Ayni isimli gorev baska bir kurulum tarafindan kullaniliyor; degistirilmedi.'
    }
    return $task
}
function Assert-PortFree {
    $listener = Get-NetTCPConnection -LocalAddress '127.0.0.1' -LocalPort 18787 -State Listen -ErrorAction SilentlyContinue
    if ($listener) { throw '18787 portu kullanimda. Eski yerel motoru Ctrl+C ile kapatin; baska islemler zorla durdurulmaz.' }
}
Assert-Pin
switch ($Action) {
    'Install' {
        $node = Get-Node
        $task = Get-OwnedTask
        if ($task -and $task.State -eq 'Running') { throw 'Mevcut arka plan motorunu once -Action Stop ile durdurun.' }
        Assert-PortFree
        Protect-State
        Clear-Code
        # Verify the same code and browser before registering a persistent task.
        & $node (Join-Path $Root 'browser-worker\local-companion.mjs') --self-test
        if ($LASTEXITCODE -ne 0) { throw 'Chromium testi basarisiz; gorev kurulmamadi.' }
        $args = '-NoProfile -NonInteractive -WindowStyle Hidden -File "' + $Self + '" -Action Run'
        if ($ApprovedMapIp) { $args += ' -ApprovedMapIp ' + $ApprovedMapIp }
        $exe = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
        $taskAction = New-ScheduledTaskAction -Execute $exe -Argument $args -WorkingDirectory $Root
        $principal = New-ScheduledTaskPrincipal -UserId $Sid.Value -LogonType Interactive -RunLevel Limited
        $logon = New-ScheduledTaskTrigger -AtLogOn -User $Identity.Name
        $retry = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(5) -RepetitionInterval (New-TimeSpan -Minutes 5)
        $settings = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1) -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
        Register-ScheduledTask -TaskName $TaskName -Action $taskAction -Trigger @($logon,$retry) -Principal $principal -Settings $settings -Description 'Hafize local browser; current user only; no elevation; loopback only' -Force | Out-Null
        Start-ScheduledTask -TaskName $TaskName
        Write-Host 'Kuruldu. Gorev acik oldugu surece Windows oturumunda otomatik baslar. -Action Status ve -Action Code kullanin.'
    }
    'Run' {
        $node = Get-Node
        Protect-State
        # Exclusive OS file lock protects pairing state if a duplicate runner is launched.
        $lockPath = Join-Path $StateDir 'runner.lock'
        if (Test-Path -LiteralPath $lockPath) {
            if ((Get-Item -LiteralPath $lockPath -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Guvensiz kilit dosyasi.' }
        }
        $lock = [IO.File]::Open($lockPath,[IO.FileMode]::OpenOrCreate,[IO.FileAccess]::ReadWrite,[IO.FileShare]::None)
        $exitCode = 1
        try {
            Clear-Code
            Assert-PortFree
            $nodeArgs = @((Join-Path $Root 'browser-worker\local-companion.mjs'),'--quiet')
            if ($ApprovedMapIp) { $nodeArgs += "--approved-map-ip=$ApprovedMapIp" }
            # Do not save a transcript or print the secret. DPAPI is bound to
            # this Windows user; the browser still requires explicit pairing.
            & $node @nodeArgs 2>&1 | ForEach-Object {
                $line = [string]$_
                if ($line -cmatch '^[a-f0-9]{64}$') {
                    $secure = ConvertTo-SecureString -String $line -AsPlainText -Force
                    $encrypted = ConvertFrom-SecureString -SecureString $secure
                    [IO.File]::WriteAllText($CodeFile,$encrypted)
                    $secure.Dispose()
                }
            }
            $exitCode = $LASTEXITCODE
        } finally {
            try { Clear-Code } finally { $lock.Dispose() }
        }
        # An unexpected clean exit is also restarted by the scheduler.
        if ($exitCode -eq 0) { $exitCode = 1 }
        exit $exitCode
    }
    'Status' {
        $task = Get-OwnedTask
        if (!$task) { Write-Host 'Kurulu degil.'; return }
        $info = Get-ScheduledTaskInfo -TaskName $TaskName
        [pscustomobject]@{Task=$TaskName; State=$task.State; LastRun=$info.LastRunTime; LastResult=$info.LastTaskResult; PairingReady=($task.State -eq 'Running' -and (Test-Path -LiteralPath $CodeFile)); Listening=[bool](Get-NetTCPConnection -LocalAddress '127.0.0.1' -LocalPort 18787 -State Listen -ErrorAction SilentlyContinue)}
    }
    'Code' {
        $task = Get-OwnedTask
        if (!$task -or $task.State -ne 'Running' -or !(Test-Path -LiteralPath $CodeFile)) { throw 'Motor henuz hazir degil. -Action Status kullanin.' }
        Protect-State
        $item = Get-Item -LiteralPath $CodeFile -Force
        if ($item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -or $item.Length -gt 16384) { throw 'Guvenli eslesme dosyasi bulunamadi.' }
        $secure = ConvertTo-SecureString -String ([IO.File]::ReadAllText($CodeFile))
        $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
        try {
            $code = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr)
            if ($code -cnotmatch '^[a-f0-9]{64}$') { throw 'Eslesme kodu gecersiz.' }
            Set-Clipboard -Value $code
            Write-Host 'Eslesme kodu panoya kopyalandi. Yalnizca Hafize paneline yapistirin; sonra panoyu temizleyin.'
        } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr); $secure.Dispose() }
    }
    'Start' {
        if (!(Get-OwnedTask)) { throw 'Once -Action Install kullanin.' }
        Enable-ScheduledTask -TaskName $TaskName | Out-Null
        Start-ScheduledTask -TaskName $TaskName
    }
    'Stop' {
        if (!(Get-OwnedTask)) { return }
        Disable-ScheduledTask -TaskName $TaskName | Out-Null
        Stop-ScheduledTask -TaskName $TaskName
        Clear-Code
        Write-Host 'Otomatik baslatma durduruldu. Yeniden acmak icin -Action Start.'
    }
    'Uninstall' {
        if (!(Get-OwnedTask)) { return }
        Disable-ScheduledTask -TaskName $TaskName | Out-Null
        Stop-ScheduledTask -TaskName $TaskName
        Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
        Clear-Code
        Write-Host 'Hafize yerel motor gorevi kaldirildi.'
    }
}
