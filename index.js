#!/usr/bin/env node

/**
 * auto-backup-gog skill
 * Backs up project files and memory to cloud drive via Gog CLI
 */

const { execSync, spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { promisify } = require('util');
const exec = promisify(execSync);

// Configuration
const CONFIG = {
  workspaceDir: process.env.OPENCLAW_WORKSPACE || process.cwd(),
  logsDir: path.join(process.env.OPENCLAW_WORKSPACE || process.cwd(), 'logs'),
  excludePatterns: [
    'node_modules',
    '.git',
    '.cache',
    'tmp',
    'temp',
    '.DS_Store',
    'Thumbs.db',
    '*.log'
  ],
  includeExtensions: [
    // Code files
    '.js', '.ts', '.jsx', '.tsx', '.py', '.c', '.cpp', '.h', '.hpp',
    '.java', '.go', '.rs', '.rb', '.php', '.swift', '.kt', '.scala',
    '.cs', '.m', '.sh', '.bash', '.zsh', '.fish',
    // Web/Markup
    '.html', '.css', '.scss', '.sass', '.less', '.json', '.yaml', '.yml',
    '.xml', '.svg', '.md', '.markdown', '.txt', '.rst',
    // Config
    '.env', '.env.local', '.env.development', '.env.production',
    'dockerfile', 'docker-compose.yml', 'package.json', 'requirements.txt',
    'Gemfile', 'Cargo.toml', 'pom.xml', 'build.gradle',
    // Project files
    '.gitignore', 'README', 'LICENSE', 'Makefile'
  ],
  completedFolders: ['dist', 'build', 'output', 'release', 'deploy', 'public/build'],
  maxRetries: 3,
  retryDelayMs: 5000
};

// Setup logging
function setupLogging() {
  if (!fs.existsSync(CONFIG.logsDir)) {
    fs.mkdirSync(CONFIG.logsDir, { recursive: true });
  }
  const logFile = path.join(CONFIG.logsDir, `backup-${new Date().toISOString().slice(0, 19).replace(/:/g, '-')}.log`);
  return {
    info: (msg) => log(logFile, 'INFO', msg),
    warn: (msg) => log(logFile, 'WARN', msg),
    error: (msg) => log(logFile, 'ERROR', msg),
    success: (msg) => log(logFile, 'SUCCESS', msg)
  };
}

function log(file, level, message) {
  const timestamp = new Date().toISOString();
  const logEntry = `[${timestamp}] [${level}] ${message}\n`;
  fs.appendFileSync(file, logEntry);
  console.log(logEntry.trim());
}

// Generate archive name with timestamp
function generateArchiveName() {
  const now = new Date();
  const timestamp = now.toISOString().slice(0, 19).replace(/[:T]/g, '-');
  return `backup-${timestamp}.zip`;
}

// Check if file should be included
function shouldIncludeFile(filePath, stats) {
  // Skip directories
  if (stats.isDirectory()) return false;

  const ext = path.extname(filePath).toLowerCase();
  const fileName = path.basename(filePath);

  // Check exclude patterns
  for (const pattern of CONFIG.excludePatterns) {
    if (pattern.startsWith('*') && fileName.endsWith(pattern.slice(1))) {
      return false;
    }
    if (filePath.includes(pattern)) {
      return false;
    }
  }

  // Include by extension
  if (CONFIG.includeExtensions.includes(ext)) {
    return true;
  }

  // Include memory/context files
  const dirName = path.dirname(filePath).toLowerCase();
  if (dirName.includes('memory') || dirName.includes('note') || dirName.includes('doc')) {
    if (ext === '.md' || ext === '.txt' || ext === '') {
      return true;
    }
  }

  // Check if file is in a completed folder
  for (const folder of CONFIG.completedFolders) {
    if (dirName.includes(folder)) {
      return true;
    }
  }

  return false;
}

// Collect files recursively
function collectFiles(startDir) {
  const files = [];
  const visited = new Set();

  function scan(dir) {
    const normalizedDir = path.resolve(dir);
    if (visited.has(normalizedDir)) return;
    visited.add(normalizedDir);

    try {
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      for (const entry of entries) {
        const fullPath = path.join(dir, entry.name);

        // Skip symlinks that might cause cycles
        if (entry.isSymbolicLink()) continue;

        if (entry.isDirectory()) {
          // Skip excluded directories early
          if (CONFIG.excludePatterns.some(pattern => fullPath.includes(pattern))) {
            continue;
          }
          scan(fullPath);
        } else if (entry.isFile()) {
          if (shouldIncludeFile(fullPath, entry)) {
            files.push(fullPath);
          }
        }
      }
    } catch (err) {
      // Silently skip unreadable directories
    }
  }

  scan(startDir);
  return files;
}

// Create ZIP archive
function createArchive(files, outputPath) {
  // Use zip command for efficiency
  const archivePath = outputPath;

  // Ensure output directory exists
  fs.mkdirSync(path.dirname(archivePath), { recursive: true });

  // Create zip archive using system zip
  try {
    exec('which zip', { stdio: 'pipe' });
    // zip -r archive.zip files...
    const fileList = files.map(f => `"${f}"`).join(' ');
    const cmd = `zip -rq "${archivePath}" ${fileList}`;
    exec(cmd, { cwd: CONFIG.workspaceDir });
    return archivePath;
  } catch (err) {
    throw new Error(`Failed to create archive: ${err.message}`);
  }
}

// Upload to Gog Drive
async function uploadToDrive(archivePath, logger) {
  return new Promise((resolve, reject) => {
    let retries = 0;

    function attemptUpload() {
      logger.info(`Uploading ${archivePath} (attempt ${retries + 1}/${CONFIG.maxRetries})...`);

      const process = spawn('gog', ['upload', archivePath], {
        cwd: CONFIG.workspaceDir,
        stdio: 'pipe'
      });

      let output = '';
      let errorOutput = '';

      process.stdout.on('data', (data) => {
        output += data.toString();
        logger.info(`Gog: ${data.toString().trim()}`);
      });

      process.stderr.on('data', (data) => {
        errorOutput += data.toString();
      });

      process.on('close', (code) => {
        if (code === 0) {
          logger.success(`Upload completed successfully: ${archivePath}`);
          resolve(output);
        } else {
          const error = new Error(`Upload failed with code ${code}: ${errorOutput}`);
          logger.error(error.message);

          retries++;
          if (retries < CONFIG.maxRetries) {
            setTimeout(attemptUpload, CONFIG.retryDelayMs);
          } else {
            reject(error);
          }
        }
      });

      process.on('error', (err) => {
        logger.error(`Upload process error: ${err.message}`);
        retries++;
        if (retries < CONFIG.maxRetries) {
          setTimeout(attemptUpload, CONFIG.retryDelayMs);
        } else {
          reject(err);
        }
      });
    }

    attemptUpload();
  });
}

// Verify Gog CLI is available
function verifyGogCLI() {
  try {
    exec('which gog', { stdio: 'pipe' });
    return true;
  } catch {
    return false;
  }
}

// Main function
async function runBackup() {
  const logger = setupLogging();
  logger.info('Starting auto-backup-gog skill');

  try {
    // Check Gog CLI
    if (!verifyGogCLI()) {
      throw new Error('Gog CLI not installed or not in PATH. Install and authenticate first.');
    }

    // Collect files
    logger.info(`Scanning workspace: ${CONFIG.workspaceDir}`);
    const files = collectFiles(CONFIG.workspaceDir);
    logger.info(`Found ${files.length} files to backup`);

    if (files.length === 0) {
      logger.warn('No files found to backup. Check include/exclude patterns.');
      return { success: true, message: 'No files to backup' };
    }

    // Create archive
    const archiveName = generateArchiveName();
    const archivePath = path.join(CONFIG.workspaceDir, 'backups', archiveName);
    logger.info(`Creating archive: ${archiveName}`);

    const createdPath = createArchive(files, archivePath);
    const archiveSize = fs.statSync(createdPath).size / (1024 * 1024); // MB
    logger.info(`Archive created: ${createdPath} (${archiveSize.toFixed(2)} MB)`);

    // Upload
    const uploadResult = await uploadToDrive(createdPath, logger);

    // Cleanup local archive after successful upload (optional)
    // fs.unlinkSync(createdPath);
    // logger.info(`Cleaned up local archive: ${archiveName}`);

    logger.success('Backup completed successfully!');

    return {
      success: true,
      archive: archiveName,
      fileCount: files.length,
      size: `${archiveSize.toFixed(2)} MB`,
      uploadOutput: uploadResult,
      logFile: path.join(CONFIG.logsDir, `backup-${new Date().toISOString().slice(0, 19).replace(/:/g, '-')}.log`)
    };

  } catch (error) {
    logger.error(`Backup failed: ${error.message}`);
    return {
      success: false,
      error: error.message
    };
  }
}

// Export for OpenClaw skill system
module.exports = { runBackup };

// Allow direct execution
if (require.main === module) {
  runBackup().then(result => {
    process.exit(result.success ? 0 : 1);
  }).catch(err => {
    console.error('Fatal error:', err);
    process.exit(1);
  });
}