import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { displayName, today } from '../utils/text.js';

const DIR = path.dirname(fileURLToPath(import.meta.url));

export function loadPersonality(root) {
  const file = path.join(root, 'config', 'personality.json');
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

export class Personality {
  constructor({ config, logger }) {
    this.cfg = config;
    this.log = logger;
    this.data = loadPersonality(config.root);
    this.template = fs.readFileSync(path.join(DIR, 'prompts', 'system.md'), 'utf8');
    logger.info(`personality loaded: ${this.data.name}`);
  }

  reload() {
    this.data = loadPersonality(this.cfg.root);
    this.log.info(`personality reloaded: ${this.data.name}`);
  }

  systemPrompt({ lang = 'en', userFacts = [], groupFacts = [], participants = [], userName = 'user', groupName = '' } = {}) {
    const d = this.data;
    const facts = [];
    if (userFacts.length) facts.push(`what you remember about ${userName}:\n${userFacts.map((f) => `- ${f}`).join('\n')}`);
    if (groupFacts.length) facts.push(`what you know about the group${groupName ? ` "${groupName}"` : ''}:\n${groupFacts.map((f) => `- ${f}`).join('\n')}`);
    if (participants.length) facts.push(`recent participants in this group: ${participants.join(', ')}.`);
    const extra = (d.extra_rules || []).map((r) => `- ${r}`).join('\n');
    const vars = {
      name: d.name,
      tagline: d.tagline,
      gender: d.gender,
      traits: (d.traits || []).join(', '),
      style: (d.style || []).map((s) => `- ${s}`).join('\n'),
      extra_rules: extra ? `== extra rules ==\n${extra}` : '',
      date: today(),
      lang,
      facts: facts.length ? `== context ==\n${facts.join('\n')}` : '',
    };
    return this.template.replace(/\{\{(\w+)\}\}/g, (_, k) => vars[k] ?? '').replace(/\n{3,}/g, '\n\n').trim();
  }

  about(lang) {
    return this.data.about?.[lang] || this.data.about?.en || `i'm ${this.data.name}.`;
  }

  name() { return this.data.name; }
}

export { displayName };
