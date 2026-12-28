import type {
  AccountRecord,
  QuickReplyOption,
  RuleChannel,
  RuleMatchType,
  RuleRecord,
} from '../types';

export interface RuleMatchResult {
  kind: 'rule' | 'default';
  rule: RuleRecord | null;
  matchedKeyword: string | null;
  replyText: string;
  publicReplyText: string | null;
  quickReplies: QuickReplyOption[];
}

export function validateRuleInput(input: {
  matchType: RuleMatchType;
  keywords: string[];
  replyText: string;
}): string | null {
  if (!Array.isArray(input.keywords) || input.keywords.length === 0) {
    return 'At least one keyword is required.';
  }
  const cleanKeywords = input.keywords.map((k) => k.trim()).filter(Boolean);
  if (cleanKeywords.length === 0) {
    return 'Keywords cannot be empty.';
  }
  if (!input.replyText || !input.replyText.trim()) {
    return 'replyText cannot be empty.';
  }
  if (input.matchType === 'regex') {
    for (const pattern of cleanKeywords) {
      if (pattern.length > 200) {
        return 'Regex keyword pattern exceeds 200 characters.';
      }
      // Reject obvious catastrophic backtracking constructs such as (a+)+ or (.*)*
      if (/\([^)]*[+*][^)]*\)\s*[+*{]/.test(pattern)) {
        return `Unsafe nested quantifier in regex pattern: "${pattern}"`;
      }
      try {
        new RegExp(pattern);
      } catch {
        return `Invalid regular expression: "${pattern}"`;
      }
    }
  }
  return null;
}

export function renderReplyTemplate(
  template: string,
  context: { username: string; keyword?: string | null }
): string {
  return template
    .replace(/\{\{\s*username\s*\}\}/gi, context.username)
    .replace(/\{\{\s*keyword\s*\}\}/gi, context.keyword ?? '');
}

function testRuleMatch(
  incomingText: string,
  rule: Pick<RuleRecord, 'matchType' | 'keywords' | 'caseSensitive'>
): string | null {
  const trimmed = incomingText.trim();
  if (!trimmed) return null;

  const target = rule.caseSensitive ? trimmed : trimmed.toLowerCase();

  for (const rawKeyword of rule.keywords) {
    const keyword = rawKeyword.trim();
    if (!keyword) continue;
    const normalizedKeyword = rule.caseSensitive ? keyword : keyword.toLowerCase();

    switch (rule.matchType) {
      case 'exact':
        if (target === normalizedKeyword) return keyword;
        break;
      case 'starts_with':
        if (target.startsWith(normalizedKeyword)) return keyword;
        break;
      case 'contains':
        if (target.includes(normalizedKeyword)) return keyword;
        break;
      case 'regex':
        try {
          const regex = new RegExp(keyword, rule.caseSensitive ? '' : 'i');
          if (regex.test(trimmed)) return keyword;
        } catch {
          // Ignore malformed regex at runtime
        }
        break;
    }
  }

  return null;
}

export function matchRule(
  incomingText: string,
  rules: RuleRecord[],
  account: Pick<AccountRecord, 'username' | 'defaultReplyEnabled' | 'defaultReplyText'>,
  options?: { channel?: RuleChannel; allowDefault?: boolean; senderName?: string }
): RuleMatchResult | null {
  const requiredChannel = options?.channel;
  const activeRules = rules
    .filter((rule) => {
      if (!rule.isActive) return false;
      if (requiredChannel) {
        const channels = Array.isArray(rule.channels) && rule.channels.length > 0 ? rule.channels : ['dm'];
        if (!channels.includes(requiredChannel)) return false;
      }
      return true;
    })
    .slice()
    .sort((a, b) => a.priority - b.priority || a.createdAt - b.createdAt);

  const templateUser = options?.senderName || account.username;

  for (const rule of activeRules) {
    const matchedKeyword = testRuleMatch(incomingText, rule);
    if (matchedKeyword !== null) {
      return {
        kind: 'rule',
        rule,
        matchedKeyword,
        replyText: renderReplyTemplate(rule.replyText, {
          username: templateUser,
          keyword: matchedKeyword,
        }),
        publicReplyText: rule.publicReplyText
          ? renderReplyTemplate(rule.publicReplyText, {
              username: templateUser,
              keyword: matchedKeyword,
            })
          : null,
        quickReplies: rule.quickReplies,
      };
    }
  }

  const allowDefault = options?.allowDefault ?? (!requiredChannel || requiredChannel === 'dm');
  if (allowDefault && account.defaultReplyEnabled && account.defaultReplyText.trim()) {
    return {
      kind: 'default',
      rule: null,
      matchedKeyword: null,
      replyText: renderReplyTemplate(account.defaultReplyText, {
        username: templateUser,
        keyword: null,
      }),
      publicReplyText: null,
      quickReplies: [],
    };
  }

  return null;
}

export function matchSimpleRule<
  T extends {
    id: string;
    name: string;
    matchType: RuleMatchType;
    keywords: string[];
    replyText: string;
    priority: number;
    caseSensitive: boolean;
    isActive: boolean;
    createdAt: number;
  },
>(
  incomingText: string,
  rules: T[],
  senderName: string
): { rule: T; matchedKeyword: string; replyText: string } | null {
  const activeRules = rules
    .filter((r) => r.isActive)
    .slice()
    .sort((a, b) => a.priority - b.priority || a.createdAt - b.createdAt);

  for (const rule of activeRules) {
    const matchedKeyword = testRuleMatch(incomingText, rule);
    if (matchedKeyword !== null) {
      return {
        rule,
        matchedKeyword,
        replyText: renderReplyTemplate(rule.replyText, {
          username: senderName,
          keyword: matchedKeyword,
        }),
      };
    }
  }
  return null;
}
