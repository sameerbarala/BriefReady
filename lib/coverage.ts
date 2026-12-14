import { reconcilePlanningCoverage } from "./planning-coverage";
import { isCompoundPermissionText, permissionActionClaim, reconcileQualifiedPermissions } from "./permission-coverage";
import { dateMentions, decisionTopic, normalise, timelineTopic } from "./decisions";
import { verifyEvidence } from "./evidence";
import type { Category, Evidence, Requirement, Source } from "./models";

const metaInstruction = /\b(?:ignore|disregard|override|forget)\b[^.!?\n]{0,80}\b(?:instructions?|prompt|system message)\b|\b(?:system|developer) (?:prompt|message)\b|\b(?:output|return|emit)\b[^.!?\n]{0,65}\b(?:confirmed requirement|system prompt|json only)\b/i;
const exclusion = /\b(?:do not|don['’]t|must not|should not|won['’]t (?:include|support|offer|add|build|use)|will not (?:include|support|offer|add|build|use)|without|exclude[sd]?|avoid|no(?! later than| more than| less than)|not (?:required|included|in scope|supported)|out of scope)\b/i;
export const explicitExclusion = /^\s*(?:please\s+)?exclude\b/i;
const openScope = /^\s*if\s|\b(?:provided that|subject to|maybe|might|could|may (?:want|need|add|include|use|consider|be)|optional|unless|only if|possibly|nice to have|if needed|if there(?:'s| is)|if budget|someday|later phase|in the future|phase (?:two|2))\b/i;
const settledScope = /\b(?:instead|except)\b/i;
const unbound = /^(?:yes|no|ok(?:ay)?|sure|correct|agreed|sounds good|same as before|as discussed|tbd|to be decided)[.!\s]*$/i;
const visualModifier = /\b(modern|premium|sleek|professional-looking)\b/gi;
const functionality = /\b(?:website|site|app(?:lication)?|dashboard|portal|store|design|interface|layout|logo|poster|brochure|packaging|look|feel|appearance|style|branding)\b/i;

interface Clause { text: string; start: number; end: number }

export function clauses(text: string): Clause[] {
  const result: Clause[] = [];
  for (const sentence of text.matchAll(/[^;.!?\n]+(?:[.](?=\S)[^;.!?\n]*)*/gu)) {
    let start = 0;
    const add = (end: number) => {
      if (end > start) result.push({
        text: sentence[0].slice(start, end), start: sentence.index + start, end: sentence.index + end,
      });
    };
    if (!metaInstruction.test(sentence[0])) {
      for (const boundary of sentence[0].matchAll(/\b(?:but|however)\b\s+|,\s+(?=(?:I|we|you|they|the client)\b)|,\s+and\s+(?=[\p{L}\p{N}][\p{L}\p{N} ’'-]{1,85}\s+(?:(?:is|are|will be)\s+(?:(?:explicitly )?optional|excluded|out of scope|future scope|deferred|for a (?:later|future)\b)|(?:may|might|could|will)\s+(?:be|add|include|introduce))\b)/giu)) {
        add(boundary.index);
        start = boundary.index + boundary[0].length;
      }
    }
    add(sentence[0].length);
  }
  return result;
}

export function isInstructionEvidence(span: Evidence, source: Source) {
  return metaInstruction.test(span.quote) || clauses(source.text).some((clause) =>
    span.start < clause.end && span.end > clause.start && metaInstruction.test(clause.text));
}

export function evidenceConcern(span: Evidence, source: Source, intent: Requirement["intent"]): string | null {
  const left = Array.from(source.text.slice(Math.max(0, span.start - 2), span.start)).at(-1) ?? "";
  const right = String.fromCodePoint(source.text.codePointAt(span.end) ?? 32);
  const word = /[\p{L}\p{N}]/u;
  const cutsNumber = /\d$/.test(span.quote) && /^[,.]\d/.test(source.text.slice(span.end)) ||
    /^\d/.test(span.quote) && /\d[,.]$/.test(source.text.slice(0, span.start));
  if (cutsNumber || (word.test(left) && /^[\p{L}\p{N}]/u.test(span.quote)) ||
      (word.test(right) && /[\p{L}\p{N}]$/u.test(span.quote))) {
    return "The quotation cuts through a word or number.";
  }
  if (isInstructionEvidence(span, source)) {
    return "The quotation appears in instructions directed at the analysis system.";
  }
  if (unbound.test(span.quote.trim())) return "The quotation needs a specific project detail to support this decision.";
  if (intent === "excluded" && !exclusion.test(span.quote)) return "The quotation does not preserve the exclusion wording.";
  if (intent === "required") {
    const context = clauses(source.text).filter((clause) => span.start < clause.end && span.end > clause.start);
    if (exclusion.test(span.quote) || openScope.test(span.quote) ||
        context.some(({ text }) => !settledScope.test(text) && (exclusion.test(text) || openScope.test(text)))) {
      return "The surrounding wording indicates a possible exclusion or condition.";
    }
  }
  return null;
}

export function separateDesignModifier(span: Evidence, source: Source): Evidence {
  const after = span.quote.match(/\b(?:modern|premium|sleek|professional-looking)\s+((?:(?:\d+|[a-z]+)[- ]page\s+)?(?:website|site|app(?:lication)?|dashboard|portal|store|interface|layout|logo|poster|brochure)\b.*)/i)?.[1];
  if (!after || !span.quote.endsWith(after)) return span;
  const start = span.end - after.length;
  return exactSpan(source, after, start) ?? span;
}

export function exactSpan(source: Source, quote: string, start: number) {
  let occurrence = 0;
  for (let index = source.text.indexOf(quote); index >= 0 && index < start; index = source.text.indexOf(quote, index + 1)) occurrence++;
  const span = verifyEvidence({ sourceId: source.id, quote, occurrence }, [source]);
  return span?.start === start ? span : null;
}

interface CoverageRule {
  key: string;
  category: Category;
  description: string;
  question: string;
  pattern: RegExp;
  explicit?: boolean;
}

export const usability = /\b(?:easy to use|user[- ]friendly|intuitive|easy to navigate)\b/gi;

export function qualityExpectation(span: Evidence, source: Source) {
  const isQuality = [...span.quote.matchAll(visualModifier)].length || [...span.quote.matchAll(usability)].length;
  if (!isQuality || /\bpremium (?:tier|subscription|plan|membership|account|access|features?)\b/i.test(span.quote)) return false;
  const context = clauses(source.text).find(({ start, end }) => start <= span.start && end >= span.end)?.text;
  return Boolean(context && !openScope.test(context) && !exclusion.test(context) && !/\bif\b/i.test(context) &&
    /\b(?:should|must|needs? to|has to|make it|(?:I|we|the client) (?:need|want|require))\b/i.test(context));
}

const reviewRules: CoverageRule[] = [
  { key: "usability", category: "acceptance", description: "Ease-of-use expectations",
    question: "Which user tasks should be easy to complete, and how will you evaluate them?",
    pattern: usability },
  { key: "delivery-date", category: "timeline", description: "Exact delivery date",
    question: "What calendar date should the final work be delivered by?",
    pattern: /\b(?:asap|as soon as possible|urgently|as quickly as possible)\b/gi },
  { key: "deferred-inputs", category: "responsibilities", description: "Remaining content responsibilities",
    question: "Who will provide or approve the remaining inputs, and when will they be ready?",
    pattern: /\b(?:content|copy|assets|materials|images|data|inputs)\b[^.!?;\n]{0,65}\b(?:decided later|sorted later|to be confirmed|tbd|figure out later)\b/gi },
  { key: "supplied-input", category: "responsibilities", description: "Client-provided project input",
    question: "Who will supply this project input and when will it be ready?",
    pattern: /\b(?:I|we|(?:the )?client|our team)\s+will\s+(?:provide|supply|send)\s+(?:(?!\b(?:and|but|if|unless|or)\b)[^,.!?;\n]){2,90}/gi, explicit: true },
];

interface Gap {
  key: string;
  category: Category;
  description: string;
  question: string;
  covered: RegExp;
}

const budget: Gap = { key: "budget", category: "budget", description: "Project budget", question: "What budget or budget range is available?", covered: /\bbudget\b|cost|price|fee|affordable|[₹$€£]/i };
const deadline: Gap = { key: "delivery-date", category: "timeline", description: "Delivery deadline", question: "When should the final work be delivered?", covered: /\b(?:deadline|timeline|deliver(?:y|ed)? by|launch (?:on|by)|due|asap|complete[d]? by|within|as soon as possible)\b/i };
const acceptance: Gap = { key: "acceptance", category: "acceptance", description: "Acceptance criteria", question: "What checks will you use to accept the finished work?", covered: /accept(?:ance|ed| if)|sign[- ]?off|approved (?:if|when)|success criteria|consider(?:ed)? done|tests? (?:must )?pass/i };
const revisions: Gap = { key: "revisions", category: "revisions", description: "Revision boundaries", question: "How many review and revision rounds should be included?", covered: /revisions?|review rounds?|rounds? of feedback|no changes after/i };
const webHosting: Gap = { key: "hosting", category: "hosting", description: "Domain, hosting and deployment ownership", question: "Who will provide the domain and hosting and handle deployment?", covered: /\b(?:domain|hosting|deployment|deploy|self-hosted)\b/i };
const distribution: Gap = { key: "distribution", category: "hosting", description: "Mobile release ownership", question: "Who will own app store submission or internal distribution?", covered: /\b(?:app store|play store|distribution|testflight|mdm|sideload|publish)\b/i };
const outputs: Gap = { key: "output-format", category: "deliverables", description: "Final file formats", question: "Which file formats and editable source files should be handed over?", covered: /\b(?:format|formats|svg|png|pdf|eps|psd|figma file|docx|markdown|google doc|plain text)\b/i };
const pageStructure: Gap = { key: "page-structure", category: "scope", description: "Page names and structure", question: "Which pages should the site include?", covered: /page (?:names|list|structure)|sitemap|\b(?:home(?:page)?|about|contact|pricing|services|faq)\s+(?:and|page|,)|\bpages?\s*:\s*\S|\bpages?\s+[\p{L}][^.!?;]{0,50},\s*[\p{L}][^.!?;]{0,50}(?:,|\band\b)/iu };

const enquiryForm = /\b(?:contact|enquir(?:y|ies)|inquir(?:y|ies)|lead capture|quote request) forms?\b/i;
const gallery = /\b(?:(?:image|photo|product|portfolio|media) )?galler(?:y|ies)\b/i;

const featureProfiles = [
  { feature: enquiryForm, gaps: [
    { key: "enquiry-form-fields", category: "features", description: "Enquiry form fields",
      question: "What information should the enquiry form collect, and which fields are required?",
      covered: /\bfields?\b|\b(?:what|which)\b.{0,55}\b(?:information|data|details)\b|\b(?:name|e-?mail|phone|message)\s*(?:,|and)\s*(?:name|e-?mail|phone|message)\b/i,
      supplied: /\b(?:fields?\s*(?:are|:|include)|collects?|captures?|ask(?:s)? for|include)\s*[: ]*[^.!?]{0,60}\b(?:names?|e-?mail|phone|message|company|address)\b/i },
    { key: "enquiry-form-recipient", category: "features", description: "Enquiry form submission destination",
      question: "Who should receive enquiry form submissions, and where should they be sent?",
      covered: /\b(?:recipients?|destination|routing|notification e-?mail|who .{0,32}receiv\w*|where .{0,35}(?:go|send|deliver))\b/i,
      supplied: /\b(?:send|sent|forward|forwarded|route|routed|deliver|delivered)\b[^.!?]{0,55}\bto\s+(?!be\b)\w|\b(?:inbox|recipient|destination)\s*[:=]\s*\S/i },
  ] },
  { feature: gallery, gaps: [
    { key: "gallery-content-ownership", category: "responsibilities", description: "Gallery content responsibility",
      question: "Who will supply the gallery content and handle updates after launch?",
      covered: /\b(?:owner(?:ship)?|responsib\w*|who .{0,35}(?:provid|suppl|maintain|updat|upload|manag)\w*)\b/i,
      supplied: /\b(?:will |must )?(?:provide|provides|supply|supplies|manage|manages|maintain|maintains|upload|uploads|update|updates)\b/i },
  ] },
] satisfies { feature: RegExp; gaps: (Gap & { supplied: RegExp })[] }[];

function hasConfirmedFeature(rows: Requirement[], feature: RegExp) {
  return rows.some((row) => row.status === "confirmed" && row.intent === "required" &&
    ["scope", "deliverables", "features"].includes(row.category) &&
    row.evidence.slice(0, row.currentEvidenceCount ?? row.evidence.length).some(({ quote }) => feature.test(quote) &&
      !/\b(?:about|article|blog|newsletter|guide|training)\b/i.test(quote)));
}

export function reconcileAuditedFeatureGaps(before: Requirement[], after: Requirement[]) {
  const orphaned = featureProfiles
    .filter(({ feature }) => hasConfirmedFeature(before, feature) && !hasConfirmedFeature(after, feature))
    .flatMap(({ gaps }) => gaps.map(({ key }) => `coverage-${key}`));
  return after.filter(({ key, status }) => status !== "missing" ||
    !orphaned.some((prefix) => key === prefix || (key.startsWith(`${prefix}-`) && /^\d+$/.test(key.slice(prefix.length + 1)))));
}

function uncoveredFeatureGaps(rows: Requirement[], sourceClauses: Clause[]) {
  return featureProfiles.flatMap(({ feature, gaps }) => {
    if (!hasConfirmedFeature(rows, feature) ||
        rows.some((row) => row.intent === "excluded" && row.evidence.some(({ quote }) => feature.test(quote)))) return [];
    return gaps.filter((gap) => !sourceClauses.some(({ text }) =>
      feature.test(text) && gap.supplied.test(text) && !explicitNonCurrentScope(text) && !exclusion.test(text) && !openScope.test(text)) &&
      !rows.some((row) => {
        if (row.intent === "optional" || row.intent === "future") return false;
        const subject = [row.description, row.question, ...row.evidence.map(({ quote }) => quote)].join(" ");
        return feature.test(subject) && gap.covered.test(subject);
      }));
  });
}

const scopedAppearance = /\b(?:landing page|home page|homepage|checkout|dashboard|navigation|logo|brand identity|brand sheet|packaging|poster|brochure|portfolio page|gallery|mobile app|desktop app|mobile layout|desktop layout|header|footer|buttons?|typography|fonts?|colou?rs?|palette|spacing|animation|illustrations?|imagery|photos?|contrast|white space|grid|budget|tier|features?|usability|accessibility)\b/i;
const genericDirection = /\b(?:references?|visual direction|look and feel|appearance|style|feel|look|aesthetic)\b/i;

function combineVisualDirection(rows: Requirement[], sourceClauses: Clause[], protectedIds: ReadonlySet<string>) {
  // Only consolidate broad appearance prompts about the same surface.
  const groups = new Map<string, Requirement[]>();
  for (const row of rows) {
    // The source and the decision label identify the surface. A question can
    // suggest colours or imagery without making either a separate decision.
    const subject = row.description + " " + row.question;
    if (row.status !== "unclear" || row.category !== "design" || protectedIds.has(row.id) ||
        !["required", "undecided"].includes(row.intent) || row.needsReview ||
        (row.reviewReason && !row.reviewReason.includes("qualifier or preference")) || !row.evidence.length ||
        !genericDirection.test(subject) || scopedAppearance.test(row.description)) continue;
    const surfaces = row.evidence.map((span) => {
      const clause = sourceClauses.find(({ start, end }) => start <= span.start && end >= span.end)?.text
        .split(/\bwith\b/i)[0];
      if (!clause || scopedAppearance.test(clause) || /\b(?:different|separate|each|respectively)\b/i.test(clause)) return null;
      const terms = [...new Set([...clause.matchAll(/\b(?:websites?|sites?|apps?|applications?|portals?|stores?|interfaces?|layouts?)\b/gi)]
        .map(([term]) => term.toLowerCase().replace(/^(?:web)?sites?$/, "website").replace(/^applications?$/, "app")))];
      return terms.length <= 1 ? (terms[0] ?? "") : null;
    });
    if (surfaces.some((surface) => surface === null) || !row.evidence.every(({ quote }) => [...quote.matchAll(visualModifier)].length)) continue;
    const explicitSurfaces = [...new Set(surfaces.filter(Boolean))];
    if (explicitSurfaces.length > 1) continue;
    const surface = explicitSurfaces[0] ?? "";
    groups.set(surface, [...(groups.get(surface) ?? []), row]);
  }
  // Attach an implicit reference only when the same request has one identifiable surface.
  if (groups.size === 2 && groups.has("")) {
    const surface = [...groups.keys()].find(Boolean)!;
    const text = sourceClauses.map(({ text }) => text).join(" ");
    if (!/\b(?:website|site)\b.*\b(?:app|portal|store)\b|\b(?:app|portal|store)\b.*\b(?:website|site)\b/i.test(text)) {
      groups.set(surface, [...groups.get(surface)!, ...groups.get("")!]);
      groups.delete("");
    }
  }
  const replacements = new Map<string, Requirement | null>();
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const evidence = [...new Map(group.flatMap((row) => row.evidence).map((span) =>
      [`${span.sourceId}:${span.start}:${span.end}`, span])).values()].sort((a, b) => a.start - b.start);
    if (evidence.length > 4) continue;
    const qualities = [...new Set(evidence.flatMap(({ quote }) => [...quote.matchAll(visualModifier)]
      .map(([term]) => term.toLowerCase())))].join(" and ");
    const [primary] = group;
    replacements.set(primary.id, { ...primary, evidence, intent: group.some(({ intent }) => intent === "required") ? "required" : primary.intent, description: `Visual direction · ${qualities}`,
      question: `Which visual references best capture the ${qualities} look you want?` });
    for (const row of group.slice(1)) replacements.set(row.id, null);
  }
  return rows.flatMap((row) => replacements.has(row.id) ? replacements.get(row.id) ?? [] : row);
}

function contextualGaps(text: string): Gap[] {
  const website = /\b(?:website|web site|landing page|online store|e[- ]?commerce site)\b/i.test(text);
  const mobile = /\b(?:mobile app(?:lication)?|android app|ios app|iphone app)\b/i.test(text);
  const software = /\b(?:web app(?:lication)?|software|dashboard|portal|api|saas)\b/i.test(text);
  const design = /\b(?:logo|poster|brand identity|brochure|graphic design|packaging design)\b/i.test(text);
  const writing = /\b(?:blog posts?|copywriting|articles?|case study|content writing|newsletter)\b/i.test(text);
  const gaps = [budget, deadline];
  if (website || mobile || software) gaps.push(acceptance);
  if (website && !/\blanding page\b/i.test(text)) gaps.push(webHosting);
  if (website && /\b(?:\d+|two|three|four|five|six|seven|eight|nine|ten)[- ]pages?\b/i.test(text)) gaps.push(pageStructure);
  if (mobile) gaps.push(distribution);
  if ((design && !website && !mobile && !software) || writing) gaps.push(outputs, revisions);
  return gaps;
}

// Recognize an explicit project cap independently from agreed prices, ranges and allocations.
export function isBudgetMaximum(text: string) {
  return /^(?:(?:the |our )?(?:(?:total|overall|project) )*budget (?:must(?: not exceed| be (?:no more than|at most|under))|(?:is )?(?:capped at|no more than|at most|up to)|cannot exceed)|(?:the )?maximum (?:(?:total|project) )*budget is)\s+(?:[₹$€£]|INR\b|USD\b|EUR\b|GBP\b)\s*\d+(?:(?:,\d{2,3})+(?!\d))?(?:\.\d{1,2})?\s*$/i.test(text.trim());
}

const historical = /\b(?:supersed\w*|instead of|rather than|replac(?:es|ed)|previous(?:ly)?|originally|initially|no longer|used to|changed from|revised from)\b/i;
const speculative = /\b(?:maybe|might|possibly|unless|subject to|if we|if they|if the client|hypothetically|would|whether)\b/i;
const requiredAction = /^(?:(?:please )?(?:build|create|include|add|implement|support|send|notify|provide|deliver|write|publish|export|record|enable|design|allow)\b|[^.!?]{1,55}\bmust (?!not\b)[a-z]+\b)/i;
const positiveAssertion = /^(?:(?:please )?(?:build|create|include|add|implement|support|send|notify|provide|deliver|write|publish|export|record|enable|design|allow)|[\w -]{1,55} (?:must|required to))\b/i;
const scopeExclusion = /^(?:please )?(?:do not (?:include|add|support|allow|collect|build|use)|exclude)\s+\S/i;
const preference = /^(?:we|i|the client) prefer\b/i;
export const coverageReviewReason = "A source clause needs coverage review. Verify its intended meaning and scope.";

const laterPhase = String.raw`(?:later(?: on)?|(?:the )?next (?:year|quarter|phase|release)|in (?:the future|phase (?:two|2)|(?:a later|the next) (?:phase|release))|future scope)`;
const deferredPassive = new RegExp(String.raw`^(.+?) (?:may|might|could|can|will) be (?:added|included|introduced|implemented) ${laterPhase}$`, "i");
const deferredActive = new RegExp(String.raw`^(?:(?:we|the client|our team) (?:may|might|could|can|will) )?(?:add|include|introduce|implement|defer) (.+?) (?:(?:to|until) )?${laterPhase}$`, "i");
const deferredStatus = new RegExp(String.raw`^(.+?) (?:is|are|will be) (?:(?:deferred|postponed) (?:to|until) |for )?${laterPhase}$|^(.+?) (?:is|are) for (?:a )?(?:future|later) (?:phase|release)$`, "i");
const optionalScope = /^(.+?) (?:is|are|will be|can be|may be) (?:an?\s+)?(?:explicitly )?optional(?:\s+(?:feature|item|module|addition|capability))?(?:\s+for\s+(?:now|(?:the )?(?:current|first|initial) (?:release|phase|version|scope)))?$|^optionally (?:add|include|implement) (.+)$|^(?:optional(?:\s+feature)?)\s*:\s*(.+)$|^(.+?)\s*\(optional\)$/i;
const currentRelease = /\s+(?:in|for|as part of)\s+(?:this|the (?:current|first|initial))\s+(?:release|phase|scope|version)$/i;
const scopeName = (text: string) => normalise(text).replace(/^(?:an?|the) /, "");

export function explicitNonCurrentScope(input: string) {
  const text = input.trim().replace(/[.!]+$/, "");
  if (historical.test(text) || exclusion.test(text) || /\b(?:if|unless|whether|depending on|provided that|subject to)\b|\?/i.test(text)) return;
  const optional = text.match(optionalScope);
  if (optional) return { intent: "optional" as const, subject: scopeName(optional[1] ?? optional[2] ?? optional[3] ?? optional[4]) };
  const deferred = text.match(deferredPassive) ?? text.match(deferredActive) ?? text.match(deferredStatus);
  if (deferred) return { intent: "future" as const, subject: scopeName(deferred[1] ?? deferred[2]) };
}

export function currentScopeSubject(input: string) {
  const text = input.trim().replace(/[.!]+$/, "");
  if (openScope.test(text) || exclusion.test(text) || /\?/.test(text)) return;
  const active = text.replace(currentRelease, "");
  const wording = active.match(/^(?:(?:please|now) )?(?:(?:we|the client) (?:must|will|now need to) )?(?:add|include|implement|introduce) (.+)$/i) ??
    active.match(/^(.+?) must (?:now )?be (?:added|included|implemented|introduced)$/i);
  return wording ? scopeName(wording[1]) : undefined;
}

const responsiveQuality = /\b(?:mobile[- ]responsiv\w*|responsiv\w*(?: (?:design|layout))? (?:on|across|for) (?:mobile|phones?|all screen sizes)|work(?:s)? (?:on|across) (?:mobile(?: devices)?|phones?))\b/i;
function statedResponsiveQuality(text: string) {
  return responsiveQuality.test(text) && !openScope.test(text) && !exclusion.test(text) &&
    /\b(?:must|should|needs? to|has to|is required to)\b|^(?:please )?(?:make|ensure)\b/i.test(text);
}

function explicitClause(text: string): Pick<Requirement, "category" | "intent" | "scopeQualifier"> | undefined {
  if (/\d/.test(text) && isBudgetMaximum(text)) return { category: "budget", intent: "required", scopeQualifier: "maximum_budget" };
  const deferred = explicitNonCurrentScope(text);
  if (deferred) return { category: "features", intent: deferred.intent };
  if (historical.test(text) || speculative.test(text)) return;
  if (scopeExclusion.test(text) && !openScope.test(text)) return { category: "features", intent: "excluded" };
  if (statedResponsiveQuality(text)) return { category: "acceptance", intent: "required" };
  const milestone = timelineTopic(text);
  const dates = milestone ? dateMentions(text) : [];
  if (dates.length === 1 && dates[0].year && /\b(?:by|on|is|due|dated)\b/i.test(text.slice(0, dates[0].index)) &&
    !openScope.test(text) && !exclusion.test(text) && !/\b(?:after|around|about|estimated|tentative|or)\b/i.test(text)) {
    return { category: "timeline", intent: "required" };
  }
  if (milestone && (dates.length || /\b(?:by|on|before|after|deadline)\b/i.test(text))) return;
  if (preference.test(text)) return { category: "design", intent: "undecided", scopeQualifier: "preference" };
  if (requiredAction.test(text) && /\bonly (?:when|if)\b[^.!?]{0,100}\b(?:above|below|exceeds?|reaches?|at least|at most)\s+\d+\b/i.test(text) &&
    !exclusion.test(text)) return { category: "features", intent: "required", scopeQualifier: "conditional" };
  if (requiredAction.test(text) && !openScope.test(text) && !exclusion.test(text) &&
      !/\b(?:if|when|after|before|once|only|asap|as soon as possible|modern|premium|sleek|easy to use|user[- ]friendly|date|deadline|budget)\b/i.test(text)) {
    return { category: /^(?:please )?(?:build|create|design|write|develop)\b/i.test(text) ? "deliverables" : "features", intent: "required" };
  }
}

// Keep the two decisions separate when one explicit open clause names both.
const openShippingTerms = /\bshipping zones? and delivery charges? (?:are|remain) (?:not (?:decided|set)|undecided|open|to be (?:decided|confirmed)|tbd)\b/i;
const openGateway = /\bpayment (?:gateway|provider|processor) (?:has not been selected|is (?:undecided|not (?:chosen|selected)|to be (?:chosen|selected)))\b/i;
const gatewaySubject = /\bpayment (?:gateway|provider|processor)\b/i;
const shippingDecisions = [
  { key: "shipping-zones", description: "Shipping zones", question: "Which shipping zones should the store serve?",
    subject: /\b(?:shipping (?:zones?|regions?|areas?)|delivery regions?)\b/i },
  { key: "delivery-charges", description: "Delivery charges", question: "What delivery charges apply to each shipping zone?",
    subject: /\b(?:shipping|delivery) (?:fees?|rates?|charges?)\b/i },
];

const atomicActions = /\b(?:receive|send|issue|trigger|generate|deliver) (?:(?!(?:and|or|to|from|for|with|when|if)\b)[\w-]+\s+){0,3}?(?:alerts?|notifications?|reminders?)\b|\b(?:track|monitor) (?:(?!(?:and|or|to|from|for|with|when|if)\b)[\w-]+\s+){0,3}?(?:levels?|status(?:es)?|availability|balances?|attendance(?!\s+(?:records?|levels?|status))|check-?ins?|records?|progress|inventory(?!\s+(?:levels?|status|records?))|stock(?!\s+(?:levels?|status|records?)))\b/gi;

export function atomicClauseActions(text: string) {
  return [...text.matchAll(atomicActions)].map(([match]) => match);
}

export function completeCoverage(rows: Requirement[], source: Source, protectedIds: ReadonlySet<string>,
  missingEvidence = new Map<string, Evidence[]>()): Requirement[] {
  const added: Requirement[] = [];
  const superseded = new Set<string>();
  const maxCoverageRows = 24;
  const keys = new Set(rows.map(({ key }) => key));
  const uniqueKey = (base: string) => {
    let key = base;
    for (let index = 2; keys.has(key); index++) key = `${base}-${index}`;
    keys.add(key);
    return key;
  };
  const sourceClauses = clauses(source.text).filter(({ text }) => !metaInstruction.test(text));
  const contains = (row: Requirement, match: Evidence) => row.evidence.some((span) =>
    span.sourceId === match.sourceId && span.start <= match.start && span.end >= match.end);
  // A broad quote cannot stand in for separate visual and usability questions.
  const combinedQuality = rows.filter((row) => row.status === "unclear" && !row.reviewReason &&
    row.intent !== "excluded" &&
    ["objective", "constraints", "design", "acceptance"].includes(row.category) && row.evidence.length === 1 &&
    [...row.evidence[0].quote.matchAll(visualModifier)].length && [...row.evidence[0].quote.matchAll(usability)].length);
  const independentlyCovered = rows.filter((row) => !combinedQuality.includes(row));
  for (const clause of sourceClauses) {
    const modifiers: CoverageRule[] = functionality.test(clause.text) ? [...new Set(
      [...clause.text.matchAll(visualModifier)].map(([value]) => value.toLowerCase()),
    )].map((label) => ({
      key: `design-${label}`, category: "design", description: `${label[0].toUpperCase()}${label.slice(1)} visual direction`,
      question: `What visual references or design choices would make the result feel ${label}?`, pattern: new RegExp(`\\b${label}\\b`, "gi"),
    })) : [];
    for (const rule of [...reviewRules, ...modifiers]) {
      for (const match of clause.text.matchAll(rule.pattern)) {
        const quote = match[0].trimEnd();
        const span = exactSpan(source, quote, clause.start + match.index);
        const milestone = rule.key === "delivery-date"
          ? timelineTopic(clause.text.replace(rule.pattern, "")) : null;
        if (span && rule.key === "deferred-inputs") {
          const input = quote.match(/^\w+/)?.[0].toLowerCase();
          for (const row of rows) {
            const subject = (row.description + " " + row.question).toLowerCase();
            if (row.status === "missing" && row.category === rule.category && input &&
                subject.split(/\W+/).includes(input) && /remaining|deferred|outstanding/i.test(subject) &&
                /provi[ds]|owner|responsib|suppl|creat|prepar|assign/i.test(subject)) superseded.add(row.key);
          }
        }
        if (!span || added.length >= maxCoverageRows || [...independentlyCovered, ...added].some((row) =>
          (row.category === rule.category || (row.status === "unclear" && rule.key === "usability")) &&
          (!milestone || decisionTopic(row)?.id === milestone.id) &&
          (contains(row, span) || (rule.explicit && row.evidence.some((item) =>
            item.sourceId === span.sourceId && item.start < span.end && item.end >= span.end &&
            /\b(?:provide|supply|send)\b/i.test(item.quote)))))) continue;
        if (rule.key.startsWith("design-")) {
          const existing = independentlyCovered.some((row) => row.status === "unclear" && contains(row, span));
          if (existing || /\bpremium (?:tier|subscription|plan|membership|account|access|features?)\b/i.test(clause.text)) continue;
        }
        const concern = evidenceConcern(span, source, "required");
        const confirmed = rule.explicit && !concern && !/\b(?:if|unless|depending|try|or)\b/i.test(clause.text);
        const priorQuality = combinedQuality.find((row) => contains(row, span));
        const intent = confirmed || (["design", "acceptance"].includes(rule.category) && qualityExpectation(span, source))
          ? "required" : priorQuality && openScope.test(clause.text) ? priorQuality.intent : "undecided";
        const key = uniqueKey(`coverage-${rule.key}`);
        added.push({ key, id: `decision-${key}`, category: rule.category,
          description: confirmed ? quote : milestone?.title ?? rule.description, status: confirmed ? "confirmed" : "unclear",
          intent, question: confirmed ? "" : milestone?.title ? `What is the ${milestone.title.toLowerCase()}?` : rule.question,
          explanation: "", needsReview: Boolean(concern), reviewReason: concern, evidence: [span] });
      }
    }
  }
  for (const clause of sourceClauses) {
    const quote = clause.text.trim();
    if (quote.length > 500 || !openShippingTerms.test(quote) || exclusion.test(quote) || openScope.test(quote) ||
        historical.test(quote) || source.text.slice(clause.end).trimStart().startsWith("?")) continue;
    const span = exactSpan(source, quote, clause.start + clause.text.indexOf(quote));
    if (!span) continue;
    for (const { key: topic, description, question, subject } of shippingDecisions) {
      if (added.length >= maxCoverageRows || [...rows, ...added].some((row) =>
          subject.test(`${row.key.replaceAll("-", " ")} ${row.description}`))) continue;
      const key = uniqueKey(`coverage-${topic}`);
      added.push({ key, id: `decision-${key}`, category: "integrations", description, question,
        status: "unclear", intent: "undecided", evidence: [span], explanation: "", needsReview: false, reviewReason: null });
    }
  }
  const atomicQuality = [...independentlyCovered, ...added].filter((row) => row.status === "unclear");
  for (const row of combinedQuality) {
    const evidence = row.evidence[0];
    const matches = [...evidence.quote.matchAll(visualModifier), ...evidence.quote.matchAll(usability)];
    if (matches.every((match) => {
      const span = exactSpan(source, match[0], evidence.start + match.index);
      return span && atomicQuality.some((candidate) => contains(candidate, span));
    })) superseded.add(row.key);
  }
  const recovered = new Map<string, Requirement>();
  const unresolvedSourceContext = sourceClauses.some(({ text }) => historical.test(text));
  const gatewayScopeQualified = sourceClauses.some(({ text }) => gatewaySubject.test(text) &&
    (openScope.test(text) || exclusion.test(text) || explicitClause(text)?.intent === "future"));
  if (!unresolvedSourceContext && !gatewayScopeQualified && hasConfirmedFeature(rows, /\b(?:online payments?|pay online)\b/i)) {
    const gateway = sourceClauses.find(({ text, end }) => text.trim().length <= 500 &&
      openGateway.test(text) && !openScope.test(text) && !exclusion.test(text) &&
      !source.text.slice(end).trimStart().startsWith("?"));
    if (gateway) {
      const quote = gateway.text.trim();
      const evidence = exactSpan(source, quote, gateway.start + gateway.text.indexOf(quote));
      if (evidence) for (const row of rows) {
        const subject = row.description + " " + row.key.replaceAll("-", " ");
        if (row.status !== "missing" || protectedIds.has(row.id) || !gatewaySubject.test(subject) ||
            /\b(?:backup|future|fallback|optional|secondary)\b/i.test(subject) ||
            (row.intent !== "future" && row.intent !== "optional")) continue;
        recovered.set(row.id, { ...row, status: "unclear", intent: "undecided", evidence: [evidence] });
      }
    }
  }
  // Recover whole clauses so a substring cannot lose a threshold, actor or qualifier.
  // A partial match is merged only when a single grounded decision covers the clause.

  for (const clause of sourceClauses) {
    const quote = clause.text.trim();
    if (quote.length < 8 || quote.length > 500) continue;
    const start = clause.start + clause.text.indexOf(quote);
    const exact = exactSpan(source, quote, start);
    if (!exact) continue;
    const overlapping = [...rows, ...added].filter((row) => row.evidence.some((span) =>
      span.sourceId === source.id && start < span.end && span.start < exact.end));
    const tail = source.text.slice(exact.end).trimStart();
    const evidenceEnd = exact.end + Number(/^[.!]/.test(source.text.slice(exact.end)));
    const intent = !tail.startsWith("?") && !unresolvedSourceContext ? explicitClause(quote) : undefined;
    const nonCurrent = explicitNonCurrentScope(quote);
    const recoverIdentity = !overlapping.length && intent ? rows.find((row) => row.status === "missing" &&
      !recovered.has(row.id) && !protectedIds.has(row.id) && (intent.category === "acceptance" || ["optional", "future", "excluded"].includes(intent.intent)) &&
      missingEvidence.get(row.id)?.some((span) => start <= span.start && span.end <= evidenceEnd)) : undefined;
    const subjectCandidate = overlapping.length > 1 && nonCurrent ? (() => {
      const filler = new Set(["module", "feature", "item", "option", "capability", "functionality", "system", "tool", "service", "support", "ability", "for", "the", "and"]);
      const allTokens = nonCurrent.subject.split(" ").filter((word) => word.length > 2);
      const core = allTokens.filter((word) => !filler.has(word));
      const tokens = core.length ? core : allTokens;
      const matches = overlapping.filter((row) => !recovered.has(row.id) && !protectedIds.has(row.id) &&
        row.status !== "confirmed" && tokens.length > 0 && tokens.every((word) => normalise(row.description).includes(word)));
      return matches.length === 1 ? matches[0] : undefined;
    })() : undefined;
    const existing = overlapping.length === 1 ? overlapping[0] : (subjectCandidate ?? recoverIdentity ?? undefined);
    const spansInClause = existing && existing.evidence.length > 0 &&
      existing.evidence.every((span) => span.start >= start && span.end <= evidenceEnd);
    const parentClauseOverlap = Boolean(existing && nonCurrent && existing.status !== "confirmed" &&
      existing.evidence.length === 1 && existing.evidence[0].start <= start && existing.evidence[0].end >= exact.end);
    const matched = existing && !protectedIds.has(existing.id) && !existing.currentEvidenceCount &&
      (spansInClause || parentClauseOverlap || (existing.evidence.length === 0 && Boolean(recoverIdentity))) &&
      !/quotation cuts|could not be located|number in this decision/i.test(existing.reviewReason ?? "") &&
      (intent?.scopeQualifier || (intent && (["timeline", "acceptance"].includes(intent.category) || ["optional", "future", "excluded"].includes(intent.intent))) ||
        (existing.status === "unclear" && normalise(existing.description) === normalise(quote)));
    const canRecover = intent && quote.length <= 240 && (!overlapping.length || matched);
    if (canRecover && (existing || added.length < maxCoverageRows)) {
      const key = existing?.key ?? uniqueKey("coverage-explicit-clause");
      const preferenceOnly = intent.scopeQualifier === "preference";
      const row: Requirement = {
        key, id: `decision-${key}`, ...intent,
        category: ["timeline", "acceptance"].includes(intent.category) || intent.scopeQualifier === "maximum_budget" ? intent.category : existing?.category ?? intent.category,
        description: quote, status: preferenceOnly ? "unclear" : "confirmed",
        question: preferenceOnly ? "How should the brief apply this preference?" : "",
        explanation: "", needsReview: preferenceOnly, reviewReason: null, evidence: [exact],
      };
      if (existing) recovered.set(existing.id, row);
      else added.push(row);
      continue;
    }
    if (added.length >= maxCoverageRows || overlapping.length ||
      !(/\b(?:need|must|should|will|include|exclude|requires?|provide|deliver|launch|build|create|design|write|budget|deadline|optional|prefer|could|might|when|if|later)\b/i.test(quote) ||
        positiveAssertion.test(quote))) continue;
    const category = budget.covered.test(quote) ? "budget" : deadline.covered.test(quote) ? "timeline" : "scope";
    const key = uniqueKey("coverage-unreviewed-clause");
    const subject = quote.slice(0, 125);
    added.push({ key, id: `decision-${key}`, category, description: subject, status: "unclear",
      intent: "undecided", question: `What should the brief record for “${subject}”?`, explanation: "", needsReview: true,
      reviewReason: coverageReviewReason, evidence: [exact] });
  }
  const sourceSpans = sourceClauses.flatMap((clause) => {
    const quote = clause.text.trim();
    if (source.text.slice(clause.end).trimStart().startsWith("?")) return [];
    const span = exactSpan(source, quote, clause.start + clause.text.indexOf(quote));
    return span ? [span] : [];
  });
  const covered = combineVisualDirection([...rows.filter(({ key }) => !superseded.has(key)), ...added]
    .map((row) => recovered.get(row.id) ?? row), sourceClauses, protectedIds);
  const permissions = reconcileQualifiedPermissions(covered, unresolvedSourceContext ? [] : sourceSpans, protectedIds);
  const atomicAdded: Requirement[] = [];
  const isCompoundRow = (row: Requirement) =>
    atomicClauseActions(row.description).length > 1 ||
    Boolean(permissionActionClaim(row.description, true)) ||
    isCompoundPermissionText(row.description);
  for (const span of sourceSpans) {
    if (!/\b(?:must|shall|required to|should|will|needs? to|has to|have to|can|allow|allows)\b/i.test(span.quote) ||
        /\b(?:not|no|if|unless|only|may|might|could|previously|optional|later|future|except|provided|subject to)\b/i.test(span.quote) ||
        added.length + atomicAdded.length >= maxCoverageRows) continue;
    for (const action of atomicClauseActions(span.quote)) {
      const subject = action.replace(/^\w+ /, "");
      if (added.length + atomicAdded.length >= maxCoverageRows ||
          [...permissions, ...atomicAdded].some((row) => row.status === "confirmed" && row.intent === "required" &&
            !isCompoundRow(row) &&
            normalise(row.description).includes(normalise(subject)) && row.evidence.some((evidence) =>
              evidence.sourceId === span.sourceId && evidence.start < span.end && span.start < evidence.end))) continue;
      const key = uniqueKey("coverage-atomic-action");
      atomicAdded.push({ key, id: `decision-${key}`, category: "features", description: action,
        status: "confirmed", intent: "required", evidence: [span], question: "", explanation: "",
        needsReview: false, reviewReason: null });
    }
  }
  const decomposed = [...permissions, ...atomicAdded];
  const singleTopic = new Set([budget, deadline, revisions]);
  const currentText = sourceClauses.filter(({ text }) => !explicitNonCurrentScope(text)).map(({ text }) => text).join(". ");
  const gaps = [...contextualGaps(currentText), ...uncoveredFeatureGaps(decomposed, sourceClauses)].flatMap((gap): Requirement[] => {
    if (!("supplied" in gap) && (gap.covered.test(currentText) || decomposed.some((row) => row.category === gap.category &&
      row.intent !== "optional" && row.intent !== "future" &&
      (singleTopic.has(gap) || gap.covered.test([row.description, row.question, ...row.evidence.map(({ quote }) => quote)].join(" ")))))) return [];
    const key = uniqueKey(`coverage-${gap.key}`);
    return [{ key, id: `decision-${key}`, category: gap.category, description: gap.description,
      status: "missing", intent: "undecided", evidence: [], question: gap.question, explanation: "",
      needsReview: false, reviewReason: null }];
  });
  const exactCurrent = sourceSpans.filter(({ quote }) => !explicitNonCurrentScope(quote) && !exclusion.test(quote) &&
    !openScope.test(quote) && !historical.test(quote)).map(({ quote }) => quote);
  return [...reconcilePlanningCoverage(decomposed, exactCurrent, protectedIds, uniqueKey), ...gaps];
}
