# Auto Backup Gog Skill

## Purpose
This skill automatically collects all completed project files and uploads them to your configured cloud drive using Gog CLI.

## Features
1. Scan current working directory recursively
2. Include: source code files, markdown memory files, completed outputs
3. Exclude: node_modules, .git, temp/cache files
4. Compress into timestamped archive
5. Upload via Gog CLI with versioning
6. Daily automated backup at 10:00 PM

## Commands
```bash
openclaw run auto-backup-gog  # Manual trigger
```

## Automation
CRON: `0 22 * * *` (daily at 10:00 PM)

## Requirements
- Gog CLI installed and authenticated
- File system permissions
- Cloud drive configured in Gog

## Logging
- Uploads logged to `logs/backup.log`
- Success/failure notifications
- Version tracking in archive names