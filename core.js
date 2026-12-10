export const MODULE_NAME = 'dream_action_options';
export const PROMPT_KEY = 'dream_action_options_prompt';

export const MODES = Object.freeze(['off', 'director', 'normal', 'nsfw']);
export const THEMES = Object.freeze(['tavern', 'light']);
export const INPUT_MODES = Object.freeze(['append-input', 'direct-send']);
export const API_MODES = Object.freeze(['reuse-st', 'custom-openai']);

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
    title: '本轮 NSFW 倾向？',
    slots: Object.freeze([
      Object.freeze({
        label: '随剧情自然发展',
        desc: '',
      }),
      Object.freeze({
        label: '纯剧情（关闭 NSFW）',
        desc: '纯剧情推进，本轮不开启 NSFW',
      }),
      Object.freeze({
        label: '暧昧升温',
        desc: '可加入暧昧拉扯与情绪升温，点到为止',
      }),
      Object.freeze({
        label: '开启 NSFW',
        desc: '本轮允许并自然推进 NSFW 内容（禁止 R18G）',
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
        // Allow empty desc explicitly (e.g. Q3 "随剧情自然发展")
        const desc = typeof item.desc === 'string' ? item.desc.trim() : fbSlot.desc;
        return { label, desc };
      }),
    };
  }
  return out;
}

export const DEFAULT_SETTINGS = Object.freeze({
  mode: 'director',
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
  return normalized
    .replace(CLOSED_BLOCK_RE, '')
    .replace(UNCLOSED_TAIL_RE, '')
    .replace(/[ \t]+\r?\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trimEnd();
}

export function buildOptionPrompt(rawSettings) {
  const settings = mergeSettings(rawSettings);
  if (settings.mode === 'off') {
    return '';
  }

  if (settings.mode === 'director') {
    const q1 = settings.directorQuestions.q1;
    const lines = [
      '# 群像流导演分镜选项生成规则',
      `在正文之后，需要在<dream_option></dream_option>中围绕「${q1.title}」生成4个下一幕的群像视角与剧情走向选项，供用户以导演视角选择。`,
      '四个槽位必须严格按用户当前的自定义偏好依次生成：',
    ];

    q1.slots.forEach((slot, idx) => {
      const ruleText = slot.desc ? `${slot.label}：${slot.desc}` : slot.label;
      lines.push(`${idx + 1}. ${ruleText}`);
    });

    lines.push('输出格式与约束：');
    lines.push('- 每条选项必须以【具体视角或人物/阵营名】开头，后接15～45字的剧情走向与核心看点（只点出往哪推进，不提前剧透结局）。');
    lines.push('- 走群像流，结合当前已出场人物、暗线或相关阵营灵活切换视角，不要4条全都围着主角转（除非上方槽位明确要求）。');
    lines.push('- 每个选项之间使用`|`分隔符隔离，不要输出槽位编号或规则名称，共输出4个选项。');

    if (settings.compatTailBlock) {
      lines.push(
        '- 仅在正常可游玩剧情回复末尾输出，放在正文标签（如</ta_zh>）及存档/状态/变量更新（如<UpdateVariable>）等尾块之外的最末位，不要包进正文标签内，也不要因此省略或打断变量更新。',
      );
      lines.push('- 选项仅作为下一步候选导演分镜，不计入正文字数；若历史中残留旧选项，均视为未发生事件。');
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
    lines.push('【主角视角】……|【配角A·暗线】……|【配角B×配角C】……|【转场/群像】……');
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

export function assembleDirectorDirective({
  questions = DEFAULT_DIRECTOR_QUESTIONS,
  q1Text = '',
  q1Custom = '',
  q2Slot = null,
  q2Custom = '',
  q3Slot = null,
  q3Custom = '',
} = {}) {
  const qs = cloneDirectorQuestions(questions);
  const parts = [];

  const q1Main = String(q1Text || '').trim();
  const q1Extra = String(q1Custom || '').trim();
  if (q1Main && q1Extra) {
    parts.push(`${qs.q1.title}：${q1Main}（补充：${q1Extra}）`);
  } else if (q1Main) {
    parts.push(`${qs.q1.title}：${q1Main}`);
  } else if (q1Extra) {
    parts.push(`${qs.q1.title}：${q1Extra}`);
  }

  const formatSlotSelection = (title, slot, custom) => {
    const label = slot && typeof slot.label === 'string' ? slot.label.trim() : '';
    const desc = slot && typeof slot.desc === 'string' ? slot.desc.trim() : '';
    const extra = String(custom || '').trim();

    if (label && desc) {
      const main = `${label}（${desc}）`;
      parts.push(extra ? `${title}：${main}；补充：${extra}` : `${title}：${main}`);
    } else if (label && extra) {
      parts.push(`${title}：${label}；补充：${extra}`);
    } else if (extra) {
      parts.push(`${title}：${extra}`);
    } else if (label && slot && slot._explicitEmit) {
      parts.push(`${title}：${label}`);
    }
  };

  formatSlotSelection(qs.q2.title, q2Slot, q2Custom);
  formatSlotSelection(qs.q3.title, q3Slot, q3Custom);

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
    '下面是我自定义的「群像导演台」Q1 / Q2 / Q3 问答规则配置：',
    '- q1 是下一轮主AI生成4条带视角剧情走向选项的槽位要求；',
    '- q2 和 q3 是我每轮在卡片上点选的侧重点与尺度/氛围选项。',
    '请完整保留我对每个问题标题和每个槽位的核心意图与风格倾向（例如激进推进、暗线潜流、特定氛围、NSFW开关等），把它们润色成更明确、干练、主叙事AI容易严格执行的中文表达。',
    '如果某个槽位的 desc 原本为空字符串（表示默认不干预），请保持为空字符串。',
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
