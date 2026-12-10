export const MODULE_NAME = 'dream_action_options';
export const PROMPT_KEY = 'dream_action_options_prompt';

export const MODES = Object.freeze(['off', 'normal', 'nsfw']);
export const THEMES = Object.freeze(['tavern', 'light']);
export const INPUT_MODES = Object.freeze(['append-input', 'direct-send']);

export const DEFAULT_SETTINGS = Object.freeze({
  mode: 'nsfw',
  optionCount: 6,
  compatTailBlock: true,
  stripHistoryFromPrompt: true,
  onlyShowLatest: true,
  theme: 'tavern',
  inputMode: 'append-input',
  collapsed: false,
  customRules: '',
});

const MALFORMED_OPEN_RE = /(?:&(?:amp;)*lt;|&#0*60;|&#x0*3c;|＜|<)\s*(dream_option\b[^<>＜＞]*?)\s*(?:&(?:amp;)*gt;|&#0*62;|&#x0*3e;|＞|>)/gi;
const MALFORMED_CLOSE_RE = /(?:&(?:amp;)*lt;|&#0*60;|&#x0*3c;|＜|<)\s*\/\s*dream_option\s*(?:&(?:amp;)*gt;|&#0*62;|&#x0*3e;|＞|>)/gi;
const CLOSED_BLOCK_RE = /(?:```[a-zA-Z]*[ \t]*\r?\n)?[ \t]*<dream_option\b[^>]*>([\s\S]*?)<\/dream_option\s*>[ \t]*(?:\r?\n```)?/gi;
const UNCLOSED_TAIL_RE = /(?:```[a-zA-Z]*[ \t]*\r?\n)?[ \t]*<dream_option\b[^>]*>([\s\S]*)$/i;
const LEGACY_OPTION_RE = /<option\b[^>]*>([\s\S]*?)<\/option\s*>/gi;

export function clampOptionCount(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return DEFAULT_SETTINGS.optionCount;
  return Math.max(2, Math.min(10, Math.round(num)));
}

export function mergeSettings(saved) {
  const base = saved && typeof saved === 'object' && !Array.isArray(saved) ? { ...saved } : {};
  return {
    ...base,
    mode: MODES.includes(base.mode) ? base.mode : DEFAULT_SETTINGS.mode,
    optionCount: clampOptionCount(base.optionCount),
    compatTailBlock: typeof base.compatTailBlock === 'boolean' ? base.compatTailBlock : DEFAULT_SETTINGS.compatTailBlock,
    stripHistoryFromPrompt:
      typeof base.stripHistoryFromPrompt === 'boolean'
        ? base.stripHistoryFromPrompt
        : DEFAULT_SETTINGS.stripHistoryFromPrompt,
    onlyShowLatest: typeof base.onlyShowLatest === 'boolean' ? base.onlyShowLatest : DEFAULT_SETTINGS.onlyShowLatest,
    theme: THEMES.includes(base.theme) ? base.theme : DEFAULT_SETTINGS.theme,
    inputMode: INPUT_MODES.includes(base.inputMode) ? base.inputMode : DEFAULT_SETTINGS.inputMode,
    collapsed: typeof base.collapsed === 'boolean' ? base.collapsed : DEFAULT_SETTINGS.collapsed,
    customRules: typeof base.customRules === 'string' ? base.customRules : DEFAULT_SETTINGS.customRules,
  };
}

export function normalizeDreamOptionTags(text) {
  if (typeof text !== 'string' || !text) return '';
  if (!/dream_option/i.test(text)) return text;
  return text
    .replace(MALFORMED_OPEN_RE, '<$1>')
    .replace(MALFORMED_CLOSE_RE, '</dream_option>');
}

export function hasDreamOptionTag(text) {
  if (typeof text !== 'string' || !text) return false;
  return /(?:&(?:amp;)*lt;|&#0*60;|&#x0*3c;|＜|<)\s*dream_option\b/i.test(text);
}

export function parseOptionItems(rawInner) {
  if (typeof rawInner !== 'string') return [];
  const trimmed = rawInner.trim();
  if (!trimmed) return [];

  const legacyMatches = [];
  let m;
  LEGACY_OPTION_RE.lastIndex = 0;
  while ((m = LEGACY_OPTION_RE.exec(trimmed)) !== null) {
    const item = String(m[1] || '').trim();
    if (item) legacyMatches.push(item);
  }
  if (legacyMatches.length > 0) {
    return legacyMatches;
  }

  // Standard pipe-delimited format (supports both ASCII '|' and fullwidth '｜')
  if (/[|｜]/.test(trimmed)) {
    return trimmed
      .split(/[|｜]/)
      .map(item => item.replace(/\s*\r?\n\s*/g, ' ').trim())
      .filter(Boolean);
  }

  // Fallback: multi-line list without pipes
  const lines = trimmed
    .split(/\r?\n/)
    .map(line => line.replace(/^\s*(?:[-*•]|\d+[.、)])\s*/, '').trim())
    .filter(Boolean);
  return lines;
}

export function extractDreamOptionBlock(text) {
  if (typeof text !== 'string' || !hasDreamOptionTag(text)) {
    return { found: false, options: [], rawInner: '', normalizedRaw: '' };
  }
  const normalized = normalizeDreamOptionTags(text);
  let lastInner = null;
  let match;
  CLOSED_BLOCK_RE.lastIndex = 0;
  while ((match = CLOSED_BLOCK_RE.exec(normalized)) !== null) {
    lastInner = match[1];
  }

  if (lastInner === null) {
    const tailMatch = UNCLOSED_TAIL_RE.exec(normalized);
    if (tailMatch && tailMatch[1] && /[|｜\n]/.test(tailMatch[1])) {
      lastInner = tailMatch[1];
    }
  }

  if (lastInner === null) {
    return { found: false, options: [], rawInner: '', normalizedRaw: normalized };
  }

  const options = parseOptionItems(lastInner);
  return {
    found: true,
    options,
    rawInner: lastInner.trim(),
    normalizedRaw: normalized,
  };
}

export function stripDreamOptionsForPrompt(text) {
  if (typeof text !== 'string' || !hasDreamOptionTag(text)) {
    return typeof text === 'string' ? text : '';
  }
  const normalized = normalizeDreamOptionTags(text);
  const stripped = normalized
    .replace(CLOSED_BLOCK_RE, '')
    .replace(UNCLOSED_TAIL_RE, '')
    .replace(/[ \t]+\r?\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trimEnd();
  return stripped;
}

export function buildOptionPrompt(rawSettings) {
  const settings = mergeSettings(rawSettings);
  if (settings.mode === 'off') {
    return '';
  }

  const count = clampOptionCount(settings.optionCount);
  const isNsfw = settings.mode === 'nsfw';

  const lines = [
    '# 剧情推进选项生成规则',
    '在正文之后，需要在<dream_option></dream_option>中生成选项。',
    '选项格式生成规则：',
    '- 选项为下一步的角色行动。',
    '- 选项需要符合当前场景，以及用户扮演角色的人设，避免人设崩坏。',
    '- 选项类型有：顺延当前场景、剧情小幅度推进、时间推进、剧情新奇变化。',
  ];

  if (isNsfw) {
    lines.push('- 若当前剧情为NSFW剧情，则选项类型改为：转换姿势、角色对白、扩展玩法、剧情小幅度推进。');
    lines.push('- 除非用户提及，否则禁止生成R18G向的选项。');
  }

  lines.push('- 每个选项之间使用`|`分隔符隔离，不包含选项类型名称。');
  lines.push(`- 选项数量为${count}个。`);

  if (settings.compatTailBlock) {
    lines.push('- 仅在正常可游玩剧情回复末尾输出，放在正文标签（如</ta_zh>）及存档/状态/变量更新（如<UpdateVariable>）等尾块之外的最末位，不要包进正文标签内，也不要因此省略或打断变量更新。');
    lines.push('- 选项仅作为下一步候选行动，不计入正文字数；若历史中残留旧选项，均视为未发生事件。');
  }

  const custom = settings.customRules.trim();
  if (custom) {
    lines.push('- 附加自定义要求：');
    lines.push(custom);
  }

  lines.push('- 输出示例：');
  lines.push('```');
  lines.push('<dream_option>');
  lines.push('选项1|选项2|选项3|选项4|……');
  lines.push('</dream_option>');
  lines.push('```');

  return lines.join('\n');
}

export function cleanChatForGeneration(chat, stripEnabled) {
  if (!stripEnabled || !Array.isArray(chat)) {
    return 0;
  }
  let cleanedCount = 0;
  for (let i = 0; i < chat.length; i += 1) {
    const item = chat[i];
    if (!item || typeof item.mes !== 'string') continue;
    if (!hasDreamOptionTag(item.mes)) continue;
    const nextMes = stripDreamOptionsForPrompt(item.mes);
    if (nextMes !== item.mes) {
      // Shallow clone item so we never mutate SillyTavern's live chat array entries.
      chat[i] = { ...item, mes: nextMes };
      cleanedCount += 1;
    }
  }
  return cleanedCount;
}
