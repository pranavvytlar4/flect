import type { AccountRecord, QuickReplyOption, RuleMatchType, RuleRecord } from '../types';

export interface RuleMatchResult {
  kind: 'rule' | 'default';
  rule: RuleRecord | null;
  matchedKeyword: string | null;
  replyText: string;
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
  rule: RuleRecord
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
  account: Pick<AccountRecord, 'username' | 'defaultReplyEnabled' | 'defaultReplyText'>
): RuleMatchResult | null {
  const activeRules = rules
    .filter((rule) => rule.isActive)
    .slice()
    .sort((a, b) => a.priority - b.priority || a.createdAt - b.createdAt);

  for (const rule of activeRules) {
    const matchedKeyword = testRuleMatch(incomingText, rule);
    if (matchedKeyword !== null) {
      return {
        kind: 'rule',
        rule,
        matchedKeyword,
        replyText: renderReplyTemplate(rule.replyText, {
          username: account.username,
          keyword: matchedKeyword,
        }),
        quickReplies: rule.quickReplies,
      };
    }
  }

  if (account.defaultReplyEnabled && account.defaultReplyText.trim()) {
    return {
      kind: 'default',
      rule: null,
      matchedKeyword: null,
      replyText: renderReplyTemplate(account.defaultReplyText, {
        username: account.username,
        keyword: null,
      }),
      quickReplies: [],
    };
  }

  return null;
}
