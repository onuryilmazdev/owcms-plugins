#!/usr/bin/env node
/**
 * Validates the plugins repository without any dependency: the marketplace file, every plugin
 * manifest, the MCP configuration, skills and commands, the licence and that no token is
 * committed. `claude plugin validate . --strict` runs next to it in CI; this script is the part
 * that also runs anywhere Node does (a clone, a pre-commit hook, another agent's sandbox).
 * Usage: node scripts/validate-plugins.mjs [repository-root]
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(process.argv[2] ?? '.');
const SKILL_FILE = 'SKILL.md';
const MAX_SCANNED_BYTES = 1_000_000;
const NAME_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const TOKEN_PATTERN = /owc_(?:dlv|prv|mgt|mcp|mco|moa|mor)_[0-9A-Za-z]{8}_[0-9A-Za-z]{20,}/;
const SKIPPED_DIRECTORIES = new Set(['.git', 'node_modules']);
const problems = [];

function problem(message) {
  problems.push(message);
}

function readJson(path) {
  try {
    return JSON.parse(readFileSync(join(root, path), 'utf8'));
  } catch (error) {
    problem(`${path}: ${error.code === 'ENOENT' ? 'is missing' : 'is not valid JSON'}`);
    return undefined;
  }
}

function frontMatter(text) {
  const lines = text.split('\n');
  if (lines[0] !== '---') return undefined;
  const end = lines.indexOf('---', 1);
  if (end === -1) return undefined;
  const values = {};
  for (const line of lines.slice(1, end)) {
    const colon = line.indexOf(':');
    if (colon > 0) values[line.slice(0, colon).trim()] = line.slice(colon + 1).trim();
  }
  return values;
}

function files(directory) {
  const found = [];
  for (const entry of readdirSync(join(root, directory), { withFileTypes: true })) {
    if (SKIPPED_DIRECTORIES.has(entry.name)) continue;
    const path = `${directory}/${entry.name}`.replace(/^\.\//, '');
    if (entry.isDirectory()) found.push(...files(path));
    else found.push(path);
  }
  return found;
}

function checkPlugin(entry) {
  const directory = entry.source.replace(/^\.\//, '');
  const manifest = readJson(`${directory}/.claude-plugin/plugin.json`);
  if (manifest !== undefined) {
    if (manifest.name !== entry.name) {
      problem(`${directory}: plugin.json name "${manifest.name}" differs from "${entry.name}"`);
    }
    if (typeof manifest.description !== 'string' || manifest.description === '') {
      problem(`${directory}: plugin.json has no description`);
    }
  }
  if (!existsSync(join(root, directory, 'README.md')))
    problem(`${directory}: README.md is missing`);

  const mcp = readJson(`${directory}/.mcp.json`);
  for (const [name, server] of Object.entries(mcp?.mcpServers ?? {})) {
    if (typeof server.url !== 'string' || typeof server.type !== 'string') {
      problem(`${directory}/.mcp.json: server "${name}" needs type and url`);
    }
    if (server.headers !== undefined || server.env !== undefined) {
      problem(`${directory}/.mcp.json: server "${name}" must not carry headers or env values`);
    }
  }

  const skillsDir = join(root, directory, 'skills');
  const skills = existsSync(skillsDir) ? readdirSync(skillsDir) : [];
  if (skills.length === 0) problem(`${directory}: has no skills`);
  for (const skill of skills) {
    const path = `${directory}/skills/${skill}/${SKILL_FILE}`;
    if (!existsSync(join(root, path))) {
      problem(`${path}: is missing`);
      continue;
    }
    const meta = frontMatter(readFileSync(join(root, path), 'utf8'));
    if (meta === undefined) problem(`${path}: has no front matter`);
    else {
      if (meta.name !== skill)
        problem(`${path}: name "${meta.name}" must equal the folder "${skill}"`);
      if (!NAME_PATTERN.test(skill)) problem(`${path}: folder name must be lowercase kebab case`);
      if (!meta.description) problem(`${path}: has no description`);
    }
  }

  const commandsDir = join(root, directory, 'commands');
  for (const command of existsSync(commandsDir) ? readdirSync(commandsDir) : []) {
    const path = `${directory}/commands/${command}`;
    if (!frontMatter(readFileSync(join(root, path), 'utf8'))?.description) {
      problem(`${path}: has no description in its front matter`);
    }
  }
}

const marketplace = readJson('.claude-plugin/marketplace.json');
if (marketplace !== undefined) {
  if (!marketplace.name || !NAME_PATTERN.test(marketplace.name))
    problem('marketplace.json: name is missing or not kebab case');
  if (!marketplace.owner?.name) problem('marketplace.json: owner.name is missing');
  const entries = Array.isArray(marketplace.plugins) ? marketplace.plugins : [];
  if (entries.length === 0) problem('marketplace.json: plugins is empty');
  const seen = new Set();
  for (const entry of entries) {
    if (!entry.name || !NAME_PATTERN.test(entry.name))
      problem(`marketplace.json: bad plugin name "${entry.name}"`);
    if (seen.has(entry.name)) problem(`marketplace.json: "${entry.name}" is listed twice`);
    seen.add(entry.name);
    if (typeof entry.source !== 'string' || !entry.source.startsWith('./')) {
      problem(`marketplace.json: "${entry.name}" needs a relative source starting with ./`);
    } else if (!existsSync(join(root, entry.source))) {
      problem(`marketplace.json: source ${entry.source} of "${entry.name}" does not exist`);
    } else {
      checkPlugin(entry);
    }
  }
}

if (!existsSync(join(root, 'LICENSE'))) problem('LICENSE is missing');
for (const path of files('.')) {
  if (statSync(join(root, path)).size > MAX_SCANNED_BYTES) continue;
  if (TOKEN_PATTERN.test(readFileSync(join(root, path), 'utf8')))
    problem(`${path}: contains an owCms token`);
}

if (problems.length > 0) {
  console.error(`Plugin validation failed (${problems.length}):`);
  for (const message of problems) console.error(`  - ${message}`);
  process.exit(1);
}
console.log('Plugin validation passed.');
