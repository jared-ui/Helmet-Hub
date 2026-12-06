@echo off
title HelmetHub - Motorcycle Helmet Rental System (React + PHP + MySQL)
echo =====================================================================
echo Starting HelmetHub Motorcycle Helmet Rental System...
echo - XAMPP MySQL:         127.0.0.1:3306  (database: helmet_rental)
echo - PHP 8 Backend API:   http://127.0.0.1:8000/api.php
echo - React Frontend App:  http://localhost:5173
echo =====================================================================

rem Start XAMPP MySQL if it is not already running
tasklist /FI "IMAGENAME eq mysqld.exe" | find /I "mysqld.exe" >nul
if errorlevel 1 (
  echo Starting XAMPP MySQL...
  start "HelmetHub MySQL" /MIN cmd /c "cd /d C:\xampp && mysql\bin\mysqld --defaults-file=mysql\bin\my.ini --standalone"
  timeout /t 4 /nobreak >nul
) else (
  echo XAMPP MySQL is already running.
)

start "HelmetHub PHP Backend" cmd /k "C:\xampp\php\php.exe -S 127.0.0.1:8000 -t "%~dp0backend" "%~dp0backend\index.php""
cd /d "%~dp0frontend"
npm run dev
