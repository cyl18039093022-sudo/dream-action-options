export const MODULE_NAME = 'dream_action_options';
export const PROMPT_KEY = 'dream_action_options_prompt';

export const MODES = Object.freeze(['off', 'director', 'normal', 'nsfw']);
export const THEMES = Object.freeze(['tavern', 'light']);
export const INPUT_MODES = Object.freeze(['append-input', 'direct-send']);
export const API_MODES = Object.freeze(['reuse-st', 'custom-openai']);
export const DIRECTOR_GEN_SOURCES = Object.freeze(['main-model', 'aux-api']);

export const DEFAULT_DIRECTOR_QUESTIONS = Object.freeze({
  q1: Object.freeze({
    title: '下一幕切哪条线？（视角与走向）',
    slots: Object.freeze([
      Object.freeze({
        label: '明线深化',
        desc: '【主角视角】继续眼前的正面事件或冲突，把当前局面推进到下一个关键节点',
      }),
      Object.freeze({
        label: '暗线潜流',
        desc: '【配角·暗线】切到另一名不在场或幕后角色的视角，展示隐情、信息差或暗中谋划',
      }),
      Object.freeze({
        label: '配角火花',
        desc: '【配角互动】聚焦两名及以上配角在主角不在场时的独立交锋、私下摊牌或立场变化',
      }),
      Object.freeze({
        label: '破局变数',
        desc: '【转场/群像】推进时间或切换新场景，引入意外变故或新人物入局打破当前僵局',
      }),
    ]),
  }),
  q2: Object.freeze({
    title: '这一幕你想怎么拍？（侧重点与节奏）',
    slots: Object.freeze([
      Object.freeze({
        label: '推进事件 / 强冲突博弈',
        desc: '干货拉满，围绕核心矛盾快速推进并给出阶段结果',
      }),
      Object.freeze({
        label: '细腻拉扯 / 情绪与关系张力',
        desc: '放慢节奏，侧重眼神、心理、试探与人物关系化学反应',
      }),
      Object.freeze({
        label: '埋伏笔 / 悬念与信息差',
        desc: '表面平静暗流涌动，重点铺垫线索、隐情与视角差',
      }),
      Object.freeze({
        label: '日常喘息 / 轻松互动',
        desc: '在紧张剧情间隙放缓气氛，通过轻松互动立住群像性格',
      }),
    ]),
  }),
  q3: Object.freeze({
    title: '本轮 NSFW 与氛围倾向？',
    slots: Object.freeze([
      Object.freeze({
        label: '纯剧情推进',
        desc: '专注剧情、调查与群像张力，本轮保持克制不开启 NSFW',
      }),
      Object.freeze({
        label: '微甜 / 暧昧拉扯',
        desc: '结合当前人物关系加入微妙情绪、近距离接触或暧昧试探，点到为止',
      }),
      Object.freeze({
        label: '氛围升温 / 界限试探',
        desc: '顺势把人物间独处张力与情感/身体试探推高一步，制造擦枪走火契机',
      }),
      Object.freeze({
        label: '开启 NSFW',
        desc: '自然切入亲密互动或 NSFW 戏份推进关系（默认禁止 R18G）',
      }),
    ]),
  }),
});

export const DEFAULT_POLISH_PROMPT =
  '你是群像小说互动导演助手。请把用户提供的粗糙想法、Q1/Q2/Q3槽位规则或推进草稿润色得更清晰、具体、有画面感且便于主叙事AI准确执行。保持用户的核心意图与风格偏好（如激进、慢热、暗线、整活等）不变，不擅自剧透结局，不添加多余寒暄或解释，只输出润色后的结果。';

export function cloneDirectorQuestions(source = DEFAULT_DIRECTOR_QUESTIONS) {
  const out = {};
  for (const key of ['q1', 'q2', 'q3']) {
    const fb = DEFAULT_DIRECTOR_QUESTIONS[key];
    const src = source && typeof source[key] === 'object' && source[key] ? source[key] : fb;
    const rawSlots = Array.isArray(src.slots) ? src.slots : fb.slots;
    out[key] = {
      title: typeof src.title === 'string' && src.title.trim() ? src.title.trim() : fb.title,
      slots: fb.slots.map((fbSlot, idx) => {
        const item = rawSlots[idx];
        if (!item || typeof item !== 'object') {
          return { label: fbSlot.label, desc: fbSlot.desc };
        }
        const label = typeof item.label === 'string' && item.label.trim() ? item.label.trim() : fbSlot.label;
        const desc = typeof item.desc === 'string' ? item.desc.trim() : fbSlot.desc;
        return { label, desc };
      }),
    };
  }
  return out;
}

export const DEFAULT_SETTINGS = Object.freeze({
  mode: 'director',
  directorGenSource: 'main-model',
  optionCount: 6,
  compatTailBlock: true,
  stripHistoryFromPrompt: true,
  onlyShowLatest: true,
  theme: 'tavern',
  inputMode: 'append-input',
  collapsed: false,
  customRules: '',
  directorQuestions: cloneDirectorQuestions(DEFAULT_DIRECTOR_QUESTIONS),
  apiMode: 'reuse-st',
  apiBaseUrl: '',
  apiKey: '',
  apiModel: '',
  polishPrompt: DEFAULT_POLISH_PROMPT,
  polishIncludeContext: true,
});

const MALFORMED_OPEN_RE =
  /(?:&(?:amp;)*lt;|&#0*60;|&#x0*3c;|＜|<)\s*(dream_option\b[^<>＜＞]*?)\s*(?:&(?:amp;)*gt;|&#0*62;|&#x0*3e;|＞|>)/gi;
const MALFORMED_CLOSE_RE =
  /(?:&(?:amp;)*lt;|&#0*60;|&#x0*3c;|＜|<)\s*\/\s*dream_option\s*(?:&(?:amp;)*gt;|&#0*62;|&#x0*3e;|＞|>)/gi;
const CLOSED_BLOCK_RE =
  /(?:```[a-zA-Z]*[ \t]*\r?\n)?[ \t]*<dream_option\b[^>]*>([\s\S]*?)<\/dream_option\s*>[ \t]*(?:\r?\n```)?/gi;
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
    directorGenSource: DIRECTOR_GEN_SOURCES.includes(base.directorGenSource)
      ? base.directorGenSource
      : DEFAULT_SETTINGS.directorGenSource,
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
    directorQuestions: cloneDirectorQuestions(base.directorQuestions),
    apiMode: API_MODES.includes(base.apiMode) ? base.apiMode : DEFAULT_SETTINGS.apiMode,
    apiBaseUrl: typeof base.apiBaseUrl === 'string' ? base.apiBaseUrl.trim() : DEFAULT_SETTINGS.apiBaseUrl,
    apiKey: typeof base.apiKey === 'string' ? base.apiKey : DEFAULT_SETTINGS.apiKey,
    apiModel: typeof base.apiModel === 'string' ? base.apiModel.trim() : DEFAULT_SETTINGS.apiModel,
    polishPrompt:
      typeof base.polishPrompt === 'string' && base.polishPrompt.trim()
        ? base.polishPrompt
        : DEFAULT_POLISH_PROMPT,
    polishIncludeContext:
      typeof base.polishIncludeContext === 'boolean'
        ? base.polishIncludeContext
        : DEFAULT_SETTINGS.polishIncludeContext,
  };
}

export function normalizeDreamOptionTags(text) {
  if (typeof text !== 'string' || !text) return '';
  if (!/dream_option/i.test(text)) return text;
  return text.replace(MALFORMED_OPEN_RE, '<$1>').replace(MALFORMED_CLOSE_RE, '</dream_option>');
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

  if (/[|｜]/.test(trimmed)) {
    return trimmed
      .split(/[|｜]/)
      .map(item => item.replace(/\s*\r?\n\s*/g, ' ').trim())
      .filter(Boolean);
  }

  return trimmed
    .split(/\r?\n/)
    .map(line => line.replace(/^\s*(?:[-*•]|\d+[.、)])\s*/, '').trim())
    .filter(Boolean);
}

export function parseStructuredDirectorInner(rawInner) {
  if (typeof rawInner !== 'string' || !rawInner.trim()) {
    return { isStructured: false, q1: [], q2: [], q3: [] };
  }

  const sectionRe = /(?:^|\r?\n)[ \t]*(?:\[|【)?\s*Q([123])\s*(?:\]|】)?[ \t]*[:：]?[ \t]*/gi;
  const markers = [];
  let match;
  while ((match = sectionRe.exec(rawInner)) !== null) {
    markers.push({
      qNum: Number(match[1]),
      start: match.index,
      bodyStart: match.index + match[0].length,
    });
  }

  if (markers.length === 0) {
    return { isStructured: false, q1: parseOptionItems(rawInner), q2: [], q3: [] };
  }

  const sections = { q1: [], q2: [], q3: [] };
  for (let i = 0; i < markers.length; i += 1) {
    const cur = markers[i];
    const nextStart = i + 1 < markers.length ? markers[i + 1].start : rawInner.length;
    const chunk = rawInner.slice(cur.bodyStart, nextStart).trim();
    const items = parseOptionItems(chunk);
    const key = `q${cur.qNum}`;
    if (items.length > 0) {
      sections[key] = items;
    }
  }

  return {
    isStructured: sections.q1.length > 0 || sections.q2.length > 0 || sections.q3.length > 0,
    q1: sections.q1,
    q2: sections.q2,
    q3: sections.q3,
  };
}

export function extractDreamOptionBlock(text) {
  if (typeof text !== 'string' || !hasDreamOptionTag(text)) {
    return {
      found: false,
      isStructured: false,
      options: [],
      sections: { q1: [], q2: [], q3: [] },
      rawInner: '',
      normalizedRaw: '',
    };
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
    return {
      found: false,
      isStructured: false,
      options: [],
      sections: { q1: [], q2: [], q3: [] },
      rawInner: '',
      normalizedRaw: normalized,
    };
  }

  const parsed = parseStructuredDirectorInner(lastInner);
  const flatOptions = parsed.isStructured ? parsed.q1 : parseOptionItems(lastInner);
  return {
    found: true,
    isStructured: parsed.isStructured,
    options: flatOptions,
    sections: {
      q1: parsed.q1,
      q2: parsed.q2,
      q3: parsed.q3,
    },
    rawInner: lastInner.trim(),
    normalizedRaw: normalized,
  };
}

export function stripDreamOptionsForPrompt(text) {
  if (typeof text !== 'string' || !hasDreamOptionTag(text)) {
    return typeof text === 'string' ? text : '';
  }
  const normalized = normalizeDreamOptionTags(text);
  return normalized
    .replace(CLOSED_BLOCK_RE, '')
    .replace(UNCLOSED_TAIL_RE, '')
    .replace(/[ \t]+\r?\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trimEnd();
}

function appendSlotRules(lines, heading, qObj) {
  lines.push(`${heading}（${qObj.title}）：`);
  qObj.slots.forEach((slot, idx) => {
    const ruleText = slot.desc ? `${slot.label}：${slot.desc}` : slot.label;
    lines.push(`  ${idx + 1}. ${ruleText}`);
  });
}

export function buildOptionPrompt(rawSettings) {
  const settings = mergeSettings(rawSettings);
  if (settings.mode === 'off') {
    return '';
  }

  if (settings.mode === 'director') {
    // When user switches default generation to aux-api, main model does not need to emit <dream_option>.
    if (settings.directorGenSource === 'aux-api') {
      return '';
    }

    const qs = settings.directorQuestions;
    const lines = [
      '# 群像流导演问答台生成规则',
      '在正文之后，需要在<dream_option></dream_option>中按[Q1]、[Q2]、[Q3]三段，结合当前剧情与已出场人物动态生成完整的互动问答选项。',
      '三道题的各4个槽位必须严格按用户当前偏好依次生成：',
    ];

    appendSlotRules(lines, '[Q1] 视角与剧情走向（4条）', qs.q1);
    appendSlotRules(lines, '[Q2] 拍法与叙事侧重点（4条）', qs.q2);
    appendSlotRules(lines, '[Q3] 本轮 NSFW 与氛围倾向（4条）', qs.q3);

    lines.push('输出格式与约束：');
    lines.push('- [Q1]每条必须以【具体视角或人物/阵营名】开头，后接15～45字的剧情走向与核心看点（走群像流，避免4条全都围着主角转，除非上方槽位明确要求）。');
    lines.push('- [Q2]每条结合当前剧情写一句15～38字的叙事拍法/切入焦点（保持视角适配，与任意Q1视角搭配都不矛盾）。');
    lines.push('- [Q3]每条结合当前人物与气氛写一句15～38字的氛围/尺度选项（禁止R18G，除非用户提及）。');
    lines.push('- 每段内4个选项用`|`分隔，不要输出槽位编号或规则标题，只保留简洁自然的选项正文，不要提前剧透结局。');

    if (settings.compatTailBlock) {
      lines.push(
        '- 仅在正常可游玩剧情回复末尾输出，放在正文标签（如</ta_zh>）及存档/状态/变量更新（如<UpdateVariable>）等尾块之外的最末位，不要包进正文标签内，也不要因此省略或打断变量更新。',
      );
      lines.push('- 选项仅作为下一步候选导演指引，不计入正文字数；若历史中残留旧选项，均视为未发生事件。');
      lines.push('- 当用户输入包含【下轮导演指引】时，优先按其指定的视角、拍法与尺度倾向推进下一幕（允许切到配角视角独立叙事）。');
    }

    const custom = settings.customRules.trim();
    if (custom) {
      lines.push('- 附加自定义要求：');
      lines.push(custom);
    }

    lines.push('- 输出示例：');
    lines.push('```');
    lines.push('<dream_option>');
    lines.push('[Q1]');
    lines.push('【主角视角】……|【配角A·暗线】……|【配角B×配角C】……|【转场/群像】……');
    lines.push('[Q2]');
    lines.push('拍法选项1……|拍法选项2……|拍法选项3……|拍法选项4……');
    lines.push('[Q3]');
    lines.push('氛围选项1……|氛围选项2……|氛围选项3……|氛围选项4……');
    lines.push('</dream_option>');
    lines.push('```');
    return lines.join('\n');
  }

  // Classic 梦鲸思客 mode ('normal' | 'nsfw')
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
    lines.push(
      '- 仅在正常可游玩剧情回复末尾输出，放在正文标签（如</ta_zh>）及存档/状态/变量更新（如<UpdateVariable>）等尾块之外的最末位，不要包进正文标签内，也不要因此省略或打断变量更新。',
    );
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

export function buildAuxDirectorGenerateMessages(rawSettings, recentContextSnippet) {
  const settings = mergeSettings(rawSettings);
  const qs = settings.directorQuestions;

  const sys =
    '你是群像互动小说的专属导演选项生成器。请严格根据提供的最近剧情片段和用户的 Q1/Q2/Q3 槽位偏好，为下一幕生成贴合当前人物、地点、伏笔与气氛的动态选项。只输出严格符合要求的 <dream_option> 块，不要输出任何前言、解释或额外正文。';

  const lines = [];
  if (typeof recentContextSnippet === 'string' && recentContextSnippet.trim()) {
    lines.push(`【最近剧情片段】\n${recentContextSnippet.trim()}`);
  }
  lines.push('【用户当前的 Q1 / Q2 / Q3 槽位偏好】');
  appendSlotRules(lines, '[Q1] 视角与剧情走向（4条）', qs.q1);
  appendSlotRules(lines, '[Q2] 拍法与叙事侧重点（4条）', qs.q2);
  appendSlotRules(lines, '[Q3] 本轮 NSFW 与氛围倾向（4条）', qs.q3);

  const custom = settings.customRules.trim();
  if (custom) {
    lines.push(`【附加全局要求】\n${custom}`);
  }

  lines.push(
    [
      '【严格输出要求】',
      '- [Q1]每条以【具体视角/人物名】开头，15～45字，贴合当前已出场角色与暗线；',
      '- [Q2]每条15～38字，结合当前剧情写拍法/切入重心，且不与任意 Q1 视角矛盾；',
      '- [Q3]每条15～38字，结合当前人物与气氛写尺度/氛围走向（禁止 R18G）；',
      '- 每段内 4 条用 `|` 分隔，严格按以下格式输出（不要加 Markdown 代码块）：',
      '<dream_option>',
      '[Q1]',
      '选项1|选项2|选项3|选项4',
      '[Q2]',
      '选项1|选项2|选项3|选项4',
      '[Q3]',
      '选项1|选项2|选项3|选项4',
      '</dream_option>',
    ].join('\n'),
  );

  return {
    systemPrompt: sys,
    userPrompt: lines.join('\n\n'),
  };
}

export function parseAuxDirectorResponse(rawText) {
  const cleaned = stripReasoningOutput(rawText);
  if (!cleaned) {
    throw new Error('额外模型返回内容为空');
  }

  // 1. Try <dream_option> wrapper
  if (hasDreamOptionTag(cleaned)) {
    const ext = extractDreamOptionBlock(cleaned);
    if (ext.found && (ext.sections.q1.length > 0 || ext.sections.q2.length > 0 || ext.sections.q3.length > 0)) {
      return ext.sections;
    }
  }

  // 2. Try raw [Q1] / [Q2] / [Q3] without outer tag
  const unwrapped = cleaned.replace(/^```[a-zA-Z]*\s*/i, '').replace(/\s*```$/i, '').trim();
  const parsedSections = parseStructuredDirectorInner(unwrapped);
  if (parsedSections.isStructured && parsedSections.q1.length > 0) {
    return {
      q1: parsedSections.q1,
      q2: parsedSections.q2,
      q3: parsedSections.q3,
    };
  }

  // 3. Fallback JSON { q1: [...], q2: [...], q3: [...] }
  const firstBrace = unwrapped.indexOf('{');
  const lastBrace = unwrapped.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    try {
      const obj = JSON.parse(unwrapped.slice(firstBrace, lastBrace + 1));
      const toArr = v => (Array.isArray(v) ? v.map(x => String(x || '').trim()).filter(Boolean) : []);
      const q1 = toArr(obj.q1 || obj.Q1);
      const q2 = toArr(obj.q2 || obj.Q2);
      const q3 = toArr(obj.q3 || obj.Q3);
      if (q1.length > 0 || q2.length > 0 || q3.length > 0) {
        return { q1, q2, q3 };
      }
    } catch (_err) {
      // fall through
    }
  }

  throw new Error('未能从额外模型返回中解析出 Q1 / Q2 / Q3 选项，请重试或更换模型');
}

export function assembleDirectorDirective({
  questions = DEFAULT_DIRECTOR_QUESTIONS,
  q1Text = '',
  q1Custom = '',
  q2Text = '',
  q2Custom = '',
  q3Text = '',
  q3Custom = '',
} = {}) {
  const qs = cloneDirectorQuestions(questions);
  const parts = [];

  const pushAnswer = (title, mainText, customText) => {
    const main = String(mainText || '').trim();
    const extra = String(customText || '').trim();
    if (main && extra) {
      parts.push(`${title}：${main}（补充：${extra}）`);
    } else if (main) {
      parts.push(`${title}：${main}`);
    } else if (extra) {
      parts.push(`${title}：${extra}`);
    }
  };

  pushAnswer(qs.q1.title, q1Text, q1Custom);
  pushAnswer(qs.q2.title, q2Text, q2Custom);
  pushAnswer(qs.q3.title, q3Text, q3Custom);

  if (parts.length === 0) return '';
  return `【下轮导演指引】\n${parts.join('\n')}`;
}

export function buildOpenAIChatUrl(baseUrl) {
  const raw = String(baseUrl || '').trim();
  if (!raw) return '';
  const clean = raw.replace(/\/+$/, '');
  if (/\/chat\/completions$/i.test(clean)) return clean;
  if (/\/v\d+$/i.test(clean)) return `${clean}/chat/completions`;
  return `${clean}/v1/chat/completions`;
}

export function buildOpenAIModelsUrl(baseUrl) {
  const raw = String(baseUrl || '').trim();
  if (!raw) return '';
  const clean = raw.replace(/\/+$/, '').replace(/\/chat\/completions$/i, '');
  if (/\/models$/i.test(clean)) return clean;
  if (/\/v\d+$/i.test(clean)) return `${clean}/models`;
  return `${clean}/v1/models`;
}

export function parseModelListResponse(payload) {
  if (!payload || typeof payload !== 'object') return [];
  const rawList = Array.isArray(payload.data)
    ? payload.data
    : Array.isArray(payload.models)
      ? payload.models
      : Array.isArray(payload)
        ? payload
        : [];

  const seen = new Set();
  const ids = [];
  for (const item of rawList) {
    let id = '';
    if (typeof item === 'string') {
      id = item.trim();
    } else if (item && typeof item === 'object') {
      id = String(item.id || item.name || item.model || '').trim();
      if (id.startsWith('models/')) {
        id = id.slice('models/'.length);
      }
    }
    if (id && !seen.has(id)) {
      seen.add(id);
      ids.push(id);
    }
  }
  return ids.sort((a, b) => a.localeCompare(b));
}

export function stripReasoningOutput(text) {
  if (typeof text !== 'string') return '';
  return text
    .replace(/<(think|thinking|thought|cot|[a-zA-Z0-9_]+_cot)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '')
    .trim();
}

export function buildDraftPolishMessages(draftText, contextSnippet, customPolishPrompt) {
  const sys =
    typeof customPolishPrompt === 'string' && customPolishPrompt.trim()
      ? customPolishPrompt.trim()
      : DEFAULT_POLISH_PROMPT;

  const userParts = [];
  if (typeof contextSnippet === 'string' && contextSnippet.trim()) {
    userParts.push(`【最近剧情参考（仅用于保持人名与上下文一致）】\n${contextSnippet.trim()}`);
  }
  userParts.push(`【待润色的下轮推进草稿】\n${String(draftText || '').trim()}`);
  userParts.push(
    '请直接输出润色后的【下轮导演指引】纯文本（简练清晰、可直接发给主叙事AI执行），不要加引号、不要加Markdown代码块、不要写解释说明。',
  );

  return {
    systemPrompt: sys,
    userPrompt: userParts.join('\n\n'),
  };
}

export function buildQuestionPolishMessages(directorQuestions, customPolishPrompt) {
  const sys =
    typeof customPolishPrompt === 'string' && customPolishPrompt.trim()
      ? customPolishPrompt.trim()
      : DEFAULT_POLISH_PROMPT;

  const payload = cloneDirectorQuestions(directorQuestions);

  const userPrompt = [
    '下面是我自定义的「群像导演台」Q1 / Q2 / Q3 问答规则配置（主AI和额外模型每轮都会按这三组槽位偏好动态生成具体剧情选项）：',
    '请完整保留我对每个问题标题和每个槽位的核心意图与风格倾向（例如激进推进、暗线潜流、特定氛围、NSFW开关等），把它们润色成更明确、干练、AI容易严格执行的中文描述。',
    '必须严格返回合法 JSON，结构与输入完全一致（包含 q1、q2、q3，每个含 title 和长度4的 slots 数组，每项仅含 label 和 desc 字符串），不要输出任何额外文字或注释：',
    JSON.stringify(payload, null, 2),
  ].join('\n\n');

  return {
    systemPrompt: sys,
    userPrompt,
  };
}

export function parsePolishedQuestionsJson(rawText, fallback = DEFAULT_DIRECTOR_QUESTIONS) {
  const cleaned = stripReasoningOutput(rawText)
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace === -1 || lastBrace <= firstBrace) {
    throw new Error('润色返回内容中未找到有效 JSON 对象');
  }
  const parsed = JSON.parse(cleaned.slice(firstBrace, lastBrace + 1));
  if (!parsed || typeof parsed !== 'object' || !parsed.q1 || !parsed.q2 || !parsed.q3) {
    throw new Error('润色返回的 JSON 缺少 q1 / q2 / q3 结构');
  }
  return cloneDirectorQuestions({
    q1: parsed.q1 || fallback.q1,
    q2: parsed.q2 || fallback.q2,
    q3: parsed.q3 || fallback.q3,
  });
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
      chat[i] = { ...item, mes: nextMes };
      cleanedCount += 1;
    }
  }
  return cleanedCount;
}
