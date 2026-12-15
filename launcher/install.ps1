# Cài đặt phần mềm Vẽ điện: build bản chạy và tạo biểu tượng ngoài Desktop + Start Menu.
$ErrorActionPreference = 'Stop'
trap {
  Write-Host ''
  Write-Host "LỖI: $_" -ForegroundColor Red
  Read-Host 'Cài đặt chưa xong. Nhấn Enter để đóng'
  exit 1
}
$AppName = 'Vẽ điện'
$Root = Split-Path -Parent $PSScriptRoot
$Launcher = $PSScriptRoot
Set-Location $Root

function Stop-WithMessage([string]$msg) {
  Write-Host ''
  Write-Host $msg -ForegroundColor Red
  Read-Host 'Nhấn Enter để đóng'
  exit 1
}

Write-Host "=== CÀI ĐẶT $AppName ===" -ForegroundColor Cyan

# 1. Node.js
$node = Get-Command node -ErrorAction SilentlyContinue
if (-not $node) {
  Stop-WithMessage 'Máy chưa có Node.js. Hãy cài Node.js bản LTS (https://nodejs.org) rồi chạy lại CAI DAT.bat.'
}
$NodeExe = $node.Source
Write-Host "Node.js: $(& $NodeExe -v)"

# 2. Thư viện
if (-not (Test-Path (Join-Path $Root 'node_modules'))) {
  Write-Host 'Đang tải thư viện (npm install), lần đầu mất vài phút...'
  & npm.cmd install
  if ($LASTEXITCODE -ne 0) { Stop-WithMessage 'npm install bị lỗi.' }
}

# 3. Build
Write-Host 'Đang build phần mềm...'
& npm.cmd run build
if ($LASTEXITCODE -ne 0) { Stop-WithMessage 'Build bị lỗi, xem thông báo phía trên.' }

# 4. File chạy ẩn (không hiện cửa sổ đen)
$Vbs = Join-Path $Launcher 'run.vbs'
$Server = Join-Path $Launcher 'server.mjs'
$vbsText = @"
Set sh = CreateObject("WScript.Shell")
sh.CurrentDirectory = "$Root"
sh.Run """$NodeExe"" ""$Server""", 0, False
"@
Set-Content -Path $Vbs -Value $vbsText -Encoding Unicode

# 5. Biểu tượng
$Icon = Join-Path $Launcher 'app.ico'
$wsh = New-Object -ComObject WScript.Shell
$places = @(
  [Environment]::GetFolderPath('Desktop'),
  (Join-Path ([Environment]::GetFolderPath('Programs')) '')
)
foreach ($dir in $places) {
  # WScript.Shell không lưu được tên có dấu: tạo bằng tên tạm không dấu rồi đổi tên.
  $tmp = Join-Path $dir 'VeDien_tmp.lnk'
  $final = Join-Path $dir "$AppName.lnk"
  $lnk = $wsh.CreateShortcut($tmp)
  $lnk.TargetPath = Join-Path $env:WINDIR 'System32\wscript.exe'
  $lnk.Arguments = "`"$Vbs`""
  $lnk.WorkingDirectory = $Root
  $lnk.IconLocation = "$Icon,0"
  $lnk.Description = 'Ve so do dau noi & layout tu dien'
  $lnk.Save()
  Move-Item -LiteralPath $tmp -Destination $final -Force
  Write-Host "  + $final"
}

Write-Host ''
Write-Host "Xong! Đã tạo biểu tượng '$AppName' ngoài Desktop và trong Start Menu." -ForegroundColor Green
Write-Host 'Đang mở phần mềm...'
Start-Process -FilePath (Join-Path $env:WINDIR 'System32\wscript.exe') -ArgumentList "`"$Vbs`""
Read-Host 'Nhấn Enter để đóng cửa sổ này'
