@echo off
setlocal EnableExtensions DisableDelayedExpansion
pushd "%~dp0" || exit /b 1
set "engine=hafize-runtime-b12855"
set "model=Qwen3-8B-Q4_K_M.gguf"
set "release=https://github.com/ggml-org/llama.cpp/releases/download/b12855"
if not exist "%engine%\ready.txt" (
  call :package llama-b12855-bin-win-cuda-12.4-x64.zip 09a3ed946303398a8b7d37833012d2df374d6284693b2f580dc02b00e3dd16a0 || goto failed
  call :package cudart-llama-bin-win-cuda-12.4-x64.zip 8c79a9b226de4b3cacfd1f83d24f962d0773be79f1e7b75c6af4ded7e32ae1d6 || goto failed
  echo b12855>"%engine%\ready.txt"
)
if not exist "%model%" (
  call :download "https://huggingface.co/Qwen/Qwen3-8B-GGUF/resolve/main/%model%" "%model%.part" d98cdcbd03e17ce47681435b5150e34c1417f50b5c0019dd560e4882c5745785 || goto failed
  move /y "%model%.part" "%model%" >nul || goto failed
)
set "server="
for /r "%engine%" %%F in (llama-server.exe) do if exist "%%F" set "server=%%F"
if not defined server goto failed
set "browser=https://hafize-free.onrender.com/"
if /i "%~1"=="offline" set "browser=http://127.0.0.1:8080/"
echo Hafize: %browser%
echo Model hazir olana kadar bekleyin; pencereyi kapatmayin.
start "" powershell.exe -NoProfile -WindowStyle Hidden -Command "$url=$env:browser; for ($i=0; $i -lt 180; $i++) { try { $r=Invoke-WebRequest -UseBasicParsing -Uri http://127.0.0.1:8080/health -TimeoutSec 2; if ($r.StatusCode -eq 200) { Start-Process $url; exit 0 } } catch {} Start-Sleep -Seconds 1 }"
"%server%" --host 127.0.0.1 --port 8080 --cors-origins https://hafize-free.onrender.com,http://127.0.0.1:8080 --no-cors-credentials --alias Hafize-Qwen3 -m "%model%" -c 4096 -ngl 99
if errorlevel 1 goto failed
popd
exit /b 0

:package
call :download "%release%/%~1" "%~1.part" "%~2" || exit /b 1
if not exist "%engine%" mkdir "%engine%"
tar -xf "%~1.part" -C "%engine%" || exit /b 1
del "%~1.part"
exit /b 0

:download
curl.exe --fail --location --retry 3 --output "%~2" "%~1" || exit /b 1
set "verifyFile=%~2"
set "verifySha=%~3"
powershell -NoProfile -Command "if ((Get-FileHash -LiteralPath $env:verifyFile -Algorithm SHA256).Hash -ne $env:verifySha) { exit 1 }"
exit /b %errorlevel%

:failed
echo USB model baslatilamadi. Yukaridaki hata mesajini kontrol edin.
pause
popd
exit /b 1
