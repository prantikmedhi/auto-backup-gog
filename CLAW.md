---
name: auto-backup-gog
description: Automatically backs up project files and memory to cloud drive using Gog CLI
version: 1.0.0
author: Prantik

commands:
  - name: run
    description: Execute the backup process manually
    usage: openclaw run auto-backup-gog
    handler: node index.js

requirements:
  - Gog CLI must be installed and authenticated
  - Proper permissions to access local files and drive

automation:
  cron: "0 22 * * *"
  timezone: Asia/Calcutta
  description: Daily backup at 10:00 PM

outputs:
  log: logs/backup.log
  archives: backups/*.zip

---