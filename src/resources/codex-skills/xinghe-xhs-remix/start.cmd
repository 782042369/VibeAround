@echo off
cd /d "%~dp0"
python scripts\server.py
if errorlevel 1 pause
