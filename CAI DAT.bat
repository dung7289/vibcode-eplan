@echo off
rem Cai dat phan mem Ve dien: build va tao bieu tuong ngoai Desktop.
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0launcher\install.ps1"
