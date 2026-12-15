# Windows: arka ucu ve arayüzü iki ayrı PowerShell penceresinde başlatır.
# İlk kurulum için README'deki "Windows" bölümüne bak.
$root = $PSScriptRoot
$backend = @"
cd '$root\backend'
`$env:DEMO_MODE='true'
`$env:COMMISSION_EMAILS='hoca@balikesir.edu.tr'
`$env:SECRET_KEY='yerel-gelistirme-anahtari-en-az-otuz-iki-karakter'
`$env:PUBLIC_URL='http://localhost:5173'
..\.venv\Scripts\python -m uvicorn app.main:app --port 8000
"@
Start-Process powershell -ArgumentList '-NoExit', '-Command', $backend
Start-Process powershell -ArgumentList '-NoExit', '-Command', "cd '$root\frontend'; npx vite --port 5173"
Start-Sleep -Seconds 4
Start-Process 'http://localhost:5173'
