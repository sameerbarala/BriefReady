import type { Requirement } from "./models";

const product = /\b(?:products?|items?|catalog(?:ue)?)\b/i;
const alert = /\b(?:low[ -]stock|stock|inventory)\b.{0,65}\b(?:alerts?|notif\w*)\b|\b(?:alerts?|notif\w*)\b.{0,65}\b(?:low[ -]stock|stock|inventory)\b/i;
const stockCondition = /\bstock (?:thresholds?|falls? below|drops? below|reaches?|at or below)|\breorder points?\b/i;
const threshold = /\b(?:thresholds?|reorder points?|(?<!\btrack(?:ing)? |\bmonitor(?:ing)? )stock levels?|how (?:low|many)|trigger\w*|drops? below|falls? below)\b/i;
const recipients = /\b(?:recipients?|who(?:m)?|which (?:staff|users?|roles?|managers?|teams?)|who gets)\b/i;
const channels = /\b(?:delivery (?:methods?|channels?)|channels?|medium|via|by what method|how (?:should|will|are) .{0,80}(?:delivered|sent|notifi\w*)|e-?mail|sms|push|in[- ]app)\b/i;

export const planningDetails = {
  "product-fields": {
    description: "Product record fields",
    question: "Which fields are required on each product record?",
  },
  "stock-threshold": {
    description: "Low-stock threshold",
    question: "At what stock level should an alert trigger?",
  },
  "alert-recipients": {
    description: "Low-stock alert recipients",
    question: "Which users should receive low-stock alerts?",
  },
  "alert-channel": {
    description: "Low-stock alert delivery channel",
    question: "How should low-stock alerts be delivered?",
  },
} as const;

export type PlanningTopic = keyof typeof planningDetails;
const closedValues = {
  "stock-threshold": /^(?:(?:(?:send|trigger|generate) (?:an? )?low[- ]stock alerts? (?:whenever|when)|trigger when) )?(?:(?:a )?(?:product|item)'s quantity|quantity|stock(?: level)?) (?:(?:falls?|drops?) below|is at or below) \d{1,9} units?[.]?$/i,
  "alert-recipients": /^(?:send (?:the )?low[- ]stock alerts? to |route (?:the )?low[- ]stock alerts? to |deliver (?:the )?low[- ]stock alerts? to )?(?:(?:the |all )?(?:inventory |stock |warehouse |store )?(?:admins?|administrators?|managers?|supervisors?|staff|owners?)(?: users?)?)(?: only)?[.]?$/i,
  "alert-channel": /^(?:(?:send|deliver) (?:the )?low[- ]stock alerts? (?:via|by|through) )?(?:e-?mail|sms|push notifications?|in[- ]app notifications?)[.]?$/i,
} as const;

export function closedPlanningValue(topic: PlanningTopic, text: string) {
  return topic !== "product-fields" && closedValues[topic].test(text.trim());
}

const topics = Object.keys(planningDetails) as PlanningTopic[];

export function planningTopics(text: string): PlanningTopic[] {
  const result: PlanningTopic[] = [];
  if (product.test(text) && /\b(?:fields?|attributes?|schema|what information|what details|which information)\b/i.test(text)) {
    result.push("product-fields");
  }
  if (alert.test(text) || stockCondition.test(text)) {
    if (threshold.test(text)) result.push("stock-threshold");
    if (recipients.test(text)) result.push("alert-recipients");
    if (channels.test(text)) result.push("alert-channel");
  }
  return result;
}

// An exact source statement must supply a configuration value. Mentioning a
// topic, asking about it, or assigning data ownership does not supply a value.
export function suppliedPlanningTopics(text: string): PlanningTopic[] {
  if (/\b(?:tbd|undecided|not decided|to be (?:determined|confirmed|decided)|maybe|might|optional|should we|could we)\b/i.test(text)) return [];
  const result: PlanningTopic[] = [];
  if (product.test(text) &&
      /\b(?:fields?|attributes?|schema|record must contain|products? must (?:have|include))\s*(?:are\b|include\b|must include\b|:\s*|\s+)[^.!?]{0,100}\b(?:sku|name|price|category|description|barcode|quantity|unit cost)\b/i.test(text)) {
    result.push("product-fields");
  }
  if (alert.test(text) || stockCondition.test(text)) {
    if (/\b(?:below|under|less than|at most|reaches?|drops? to)\s+\d|\b(?:threshold|reorder point)\s*(?:is|of|at|=|:)\s*\d/i.test(text)) {
      result.push("stock-threshold");
    }
    if (/\b(?:send|deliver|route|e-?mail)\b.{0,85}\bto (?:the |all |each )?[\w -]{0,32}\b(?:staff|users?|admins?|administrators?|managers?|teams?|supervisors?|owners?)\b|\b(?:recipients?|notify)\s*(?:are\s+|:\s*|the\s+)?[\w -]{0,40}\b(?:staff|users?|admins?|administrators?|managers?|teams?|supervisors?|owners?)\b|\b(?:staff|admins?|administrators?|managers?|teams?|owners?|supervisors?) (?:must |will )?receiv(?:e|es) (?:the )?(?:low[ -]stock|stock|inventory) (?:alerts?|notifications?)\b/i.test(text)) {
      result.push("alert-recipients");
    }
    if (/\b(?:by|via|over|through|using|channel\s*(?:is|:))\s+(?:e-?mail|sms|text message|push|in[- ]app|slack)\b|\b(?:e-?mail|sms|push|in[- ]app) (?:alerts?|notifications?)\b|\b(?:use |send by )?(?:e-?mail|sms|push|in[- ]app) (?:for |the )?(?:low[ -]stock|inventory) (?:alerts?|notifications?)\b/i.test(text) &&
        !/\b(?:e-?mail|sms|text|push|in[- ]app) or (?:e-?mail|sms|text|push|in[- ]app)\b/i.test(text)) {
      result.push("alert-channel");
    }
  }
  return result;
}

export const isProductRecordWork = (text: string) => product.test(text) &&
  /\b(?:add|create|update|edit|maintain|manage|catalog(?:ue)? management)\w*\b/i.test(text);

export function planningDecisionTopics(row: Requirement): PlanningTopic[] {
  if ((row.intent !== "required" && row.intent !== "undecided") || row.semanticAudit?.issue === "permission") return [];
  const text = `${row.description} ${row.question}`;
  const identified = planningTopics(text);
  if (row.status !== "confirmed") return identified;
  if (row.contextual && row.semanticAudit?.verdict === "supported") return identified;
  const observed = row.evidence.slice(0, row.currentEvidenceCount ?? row.evidence.length)
    .flatMap(({ quote, sourceId }) => {
      const scoped = sourceId !== "request" && identified.find((topic) =>
        row.description === planningDetails[topic].description && closedPlanningValue(topic, quote));
      return scoped ? [scoped] : suppliedPlanningTopics(quote);
    });
  return [...new Set(observed.filter((topic) => identified.includes(topic) || row.key === `coverage-${topic}`))];
}

export function reconcilePlanningCoverage(
  rows: Requirement[], exactClauses: string[], protectedIds: ReadonlySet<string>, uniqueKey: (base: string) => string,
): Requirement[] {
  const active = rows.filter((row) => row.status === "confirmed" && row.intent === "required" && !protectedIds.has(row.id));
  const productWork = active.some((row) => isProductRecordWork(row.description) &&
    row.evidence.some(({ quote }) => product.test(quote)));
  const stockAlerts = active.some((row) => alert.test(row.description) && row.evidence.some(({ quote }) => alert.test(quote)));
  const applicable = topics.filter((topic) => topic === "product-fields" ? productWork : stockAlerts);
  const supplied = new Set(exactClauses.flatMap(suppliedPlanningTopics));
  const covered = new Set<PlanningTopic>();
  const result = rows.flatMap((row): Requirement[] => {
    if (row.status !== "missing" || protectedIds.has(row.id)) return [row];
    const relevant = planningDecisionTopics(row).filter((topic) => applicable.includes(topic));
    if (!relevant.length) return [row];
    const [next] = relevant.filter((topic) => !supplied.has(topic) && !covered.has(topic));
    if (!next) return [];
    covered.add(next);
    return [{ ...row, ...planningDetails[next] }];
  });
  for (const topic of applicable) {
    if (supplied.has(topic) || covered.has(topic)) continue;
    const key = uniqueKey(`coverage-${topic}`);
    result.push({
      ...planningDetails[topic], key, id: `decision-${key}`, category: "features",
      status: "missing", intent: "undecided", evidence: [], explanation: "", needsReview: false, reviewReason: null,
    });
  }
  return result;
}
