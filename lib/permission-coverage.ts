import { clauses, evidenceConcern } from "./coverage";
import { verifyEvidence } from "./evidence";
import type { Conflict, Evidence, Requirement, Source } from "./models";
import { normalise } from "./decisions";

const verbs = "add|update|delete|create|edit|remove|cancel|approve|manage|view|publish|schedule|reschedule|book|reject|assign|archive";
const actionTerms: Record<string, RegExp> = {
  add: /\b(?:add(?:s|ed|ing)?|addition)\b/i,
  update: /\b(?:updat(?:e[sd]?|ing)|updates?)\b/i,
  delete: /\b(?:delet(?:e[sd]?|ing|ion)|remov(?:e[sd]?|ing|al)|crud)\b/i,
  create: /\bcreat(?:e[sd]?|ing|ion)\b/i,
  edit: /\bedit(?:s|ed|ing)?\b/i,
  remove: /\bremov(?:e[sd]?|ing|al)\b/i,
  cancel: /\bcancel(?:s|l?ed|l?ing|lation)?\b/i,
  approve: /\bapprov(?:e[sd]?|ing|al)\b/i,
  manage: /\bmanag(?:e[sd]?|ing|ement)\b/i,
  view: /\bview(?:s|ed|ing)?\b/i,
  publish: /\b(?:publish(?:es|ed|ing)?|publication)\b/i,
  schedule: /\bschedul(?:e[sd]?|ing)\b/i,
  reschedule: /\breschedul(?:e[sd]?|ing)\b/i,
  book: /\bbook(?:s|ed|ing|ings)?\b/i,
  reject: /\breject(?:s|ed|ing|ion)?\b/i,
  assign: /\bassign(?:s|ed|ing|ment)?\b/i,
  archive: /\barchiv(?:e[sd]?|ing)\b/i,
};
const broad = new RegExp(`^(?:(?:the (?:system|application|app|platform|portal|website|store|scheduler|service|tool) (?:must|should|will|needs? to)\\s+allow|the (?:system|application|app|platform|portal|website|store|scheduler|service|tool)\\s+allows|allow)\\s+(.+?)\\s+to|(.+?)\\s+(?:can|may|(?:must|should|will) be able to))\\s+((?:(?:${verbs})(?:,\\s*|,?\\s+and\\s+))+)(${verbs})\\s+([\\w -]+?)(?=,|\\s+and\\s+[a-z]+\\s+|[.!]|$)`, "i");
export const isCompoundPermissionText = (text: string) => broad.test(text) || (permissionActionClaim(text, true)?.actions.length ?? 0) > 1;
const restriction = new RegExp(`^only ([\\w -]+?) (?:can|may|(?:are|is|(?:must|should|will) be) (?:permitted|allowed|authorized) to) (${verbs}) ([\\w -]+)[.!]?$`, "i");
const exclusiveActor = new RegExp(`^([\\w -]+?) alone (?:can|may) (${verbs}) ([\\w -]+)[.!]?$`, "i");
const passiveActions: Record<string, string> = {
  added: "add", updated: "update", deleted: "delete", created: "create", edited: "edit", removed: "remove",
  cancelled: "cancel", canceled: "cancel", approved: "approve", viewed: "view", published: "publish",
  scheduled: "schedule", rescheduled: "reschedule", booked: "book", rejected: "reject", assigned: "assign", archived: "archive",
};
const passiveRestriction = new RegExp(`^([\\w -]+?) (?:may|can|must|should|will) (?:only be|be) (${Object.keys(passiveActions).join("|")}) (?:only )?by ([\\w -]+)[.!]?$`, "i");

function exactRestriction(text: string) {
  const direct = text.match(restriction) ?? text.match(exclusiveActor);
  if (direct) return direct;
  const passive = text.match(passiveRestriction);
  if (passive && /\bonly\b/i.test(passive[0]) && !/\bonly\b/i.test(passive[1] + " " + passive[3])) {
    return [passive[0], passive[3], passiveActions[passive[2].toLowerCase()], passive[1]];
  }
  return null;
}
const overlap = (a: Evidence, b: Evidence) => a.sourceId === b.sourceId && a.start < b.end && b.start < a.end;
export const role = (text: string) => normalise(text).replace(/\b(?:administrators?|admins?)\b/g, "admin")
  .replace(/ (?:users?|roles?)$/, "")
  .replace(/^the /, "");

const actionGrant = new RegExp(`^(?:(?:(?:the (?:system|application|app|platform|portal|website|store|scheduler|service|tool) (?:must|should|will|needs? to)\\s+)?allow|the (?:system|application|app|platform|portal|website|store|scheduler|service|tool)\\s+allows)\\s+(.+?)\\s+to|(.+?)\\s+(?:can|(?:must|should|will) be able to))\\s+((?:(?:${verbs})(?:,\\s*|,?\\s+and\\s+))*)(${verbs})\\s+([\\w -]+?)(?=,|\\s+and\\s+[a-z]+\\s+|[.!]|$)`, "i");
const qualification = /\b(?:only|not|no|if|unless|except|when(?:ever)?|until|before|after|during|while|provided|depending|subject to|with|without|under|above|below|through|via|using|at most|at least|up to|optional|previously|originally|instead|either|or)\b|\d/i;

export function permissionActionClaim(text: string, sourceClause = false) {
  const trimmed = text.trim().replace(/[.!]$/, "");
  const match = trimmed.match(actionGrant);
  if (!match || qualification.test(trimmed) || (!sourceClause && match[0] !== trimmed)) return;
  const [, allowed, subject, leading, last, object] = match;
  const actor = allowed ?? subject;
  if (!/^[\w -]{1,45}$/.test(actor) || /\band\b/i.test(actor)) return;
  const actions = [...leading.matchAll(new RegExp(`\\b(?:${verbs})\\b`, "gi"))].map(([verb]) => verb.toLowerCase());
  return { actor: role(actor), object: normalise(object), actions: [...new Set([...actions, last.toLowerCase()])], matchedLength: match[0].length };
}

function qualifiedPermissions(spans: Evidence[]) {
  return spans.flatMap((span) => {
    const statement = span.quote.match(broad);
    if (!statement) return [];
    const [, allowed, subject, leading, last, object] = statement;
    const actor = allowed ?? subject;
    if (!/^[\w -]{1,45}$/.test(actor) ||
        /\b(?:only|not|no|if|unless|previously|or|and)\b/i.test(actor)) return [];
    const limits = spans.flatMap((evidence) => {
      const match = exactRestriction(evidence.quote);
      return match && normalise(match[3]) === normalise(object) && role(match[1]) !== role(actor)
        ? [{ evidence, verb: match[2].toLowerCase() }] : [];
    });
    const actions = [...leading.matchAll(new RegExp(`\\b(?:${verbs})\\b`, "gi"))].map(([verb]) => verb.toLowerCase());
    actions.push(last.toLowerCase());
    if (!limits.some(({ verb }) => actions.includes(verb))) return [];
    return actions.map((verb) => {
      const limit = limits.find((item) => item.verb === verb);
      return { description: limit?.evidence.quote ?? `${actor} can ${verb} ${object}`,
        evidence: limit ? [limit.evidence, span] : [span], verb, object };
    });
  });
}

export function reconcileQualifiedPermissions(rows: Requirement[], spans: Evidence[], protectedIds: ReadonlySet<string>) {
  const result = [...rows];
  for (const permission of qualifiedPermissions(spans)) {
    const canonical = normalise(permission.description);
    const restricted = permission.evidence.length > 1;
    const action = actionTerms[permission.verb];
    const object = normalise(permission.object).replace(/s$/, "");
    const limitation = restricted ? exactRestriction(permission.evidence[0].quote) : null;
    const sameClaim = (row: Requirement) => {
      if (normalise(row.description) === canonical) return true;
      if (!limitation || !row.evidence.some((span) => overlap(span, permission.evidence[0]))) return false;
      const parsed = exactRestriction(row.description);
      if (parsed) return role(parsed[1]) === role(limitation[1]) && normalise(parsed[2] + " " + parsed[3]) ===
        normalise(limitation[2] + " " + limitation[3]);
      const label = role(row.description);
      return /\b(?:only|restricted|exclusive(?:ly)?)\b/i.test(label) &&
        ` ${label} `.includes(` ${role(limitation[1])} `) &&
        !/\b(?:not only|not restricted|not exclusively|unless|except|also)\b/i.test(label) &&
        !/\b(?:staff|users|anyone|everyone) (?:can|may)\b/i.test(label) && label.includes(object);
    };
    const candidates = result.filter((row) => row.intent === "required" && !protectedIds.has(row.id) &&
      row.evidence.some((evidence) => permission.evidence.some((span) =>
        overlap(evidence, span))) &&
      action.test(row.description) && (restricted || normalise(row.description).includes(object)));
    if (restricted) {
      for (const candidate of candidates) {
        if (sameClaim(candidate) || candidate.semanticAudit?.issue === "permission") continue;
        const index = result.indexOf(candidate);
        result[index] = { ...candidate, status: "unclear", needsReview: true,
          reviewReason: "The proposed permission exceeds the explicit role restriction.",
          semanticAudit: { verdict: "unsupported", issue: "permission", availability: "deterministic",
            needsReview: true, explanation: "The proposed permission exceeds the explicit role restriction." } };
      }
    }
    const existing = candidates.find(sameClaim);
    const key = existing?.key ?? `coverage-permission-${permission.verb}-${permission.evidence.at(-1)!.start}`;
    if (result.some((row) => row.key === key && row !== existing)) continue;
    const reviewed: Requirement = {
      id: existing?.id ?? `decision-${key}`, key, description: permission.description, category: restricted ? existing?.category ?? "constraints" : "features",
      intent: "required", status: "confirmed", evidence: permission.evidence, question: "", explanation:
        permission.evidence.length > 1 ? "The explicit role restriction qualifies the broader list of actions." : "",
      needsReview: false, reviewReason: null,
    };
    if (existing) result[result.indexOf(existing)] = reviewed;
    else result.push(reviewed);
  }
  return result;
}

const grant = new RegExp(`^([\\w -]{1,45}?) (?:can|may) (${verbs}) ([\\w -]+)[.!]?$`, "i");

function permissionStatement(text: string) {
  const exclusive = exactRestriction(text);
  const match = exclusive ?? text.match(grant);
  if (!match || /\b(?:not|no|if|unless|previously|or|and)\b/i.test(match[1] + " " + match[3])) return;
  return { actor: role(match[1]), label: match[1].trim(), subject: normalise(match[2] + " " + match[3]),
    restricted: Boolean(exclusive) };
}

export function permissionDecisionSubject(text: string) {
  const statement = permissionStatement(text);
  if (statement) return statement.subject;
  const grant = permissionActionClaim(text);
  return grant?.actions.length === 1 ? `${grant.actions[0]} ${grant.object}` : undefined;
}

export function explicitlyQualifiedPermission(evidence: Evidence, source: Source) {
  return /\bthe (?:following|next) (?:rule|statement|restriction) (?:qualifies|is an (?:explicit )?exception to) the (?:broader|preceding|earlier) (?:permission|grant|action list)[.!]\s*$/i
    .test(source.text.slice(Math.max(0, evidence.start - 180), evidence.start));
}

export function permissionConflictSpans(spans: Evidence[], source?: Source) {
  const statements = spans.flatMap((span) => {
    const statement = permissionStatement(span.quote);
    if (statement) return [{ span, ...statement }];
    const grant = permissionActionClaim(span.quote, true);
    return grant?.actions.map((action) =>
      ({ span, actor: grant.actor, label: grant.actor, restricted: false, subject: `${action} ${grant.object}` })) ?? [];
  });
  const subjects = new Map<string, Set<Evidence>>();
  for (const limit of statements.filter(({ restricted }) => restricted)) {
    for (const other of statements) {
      if (limit.subject !== other.subject || limit.actor === other.actor) continue;
      if (source && !other.restricted && other.span.start < limit.span.start &&
          isCompoundPermissionText(other.span.quote) && explicitlyQualifiedPermission(limit.span, source)) continue;
      const conflicts = subjects.get(limit.subject) ?? new Set<Evidence>();
      conflicts.add(limit.span);
      conflicts.add(other.span);
      subjects.set(limit.subject, conflicts);
    }
  }
  return [...subjects].map(([subject, spans]) => ({ subject, spans: [...spans] }));
}

export function permissionConflictQuestion(evidence: Evidence[]) {
  const exact = evidence.map(({ quote }) => permissionStatement(quote)).filter((entry) => entry !== undefined);
  const limit = exact.find(({ restricted }) => restricted);
  if (!limit) return;
  const other = exact.find(({ actor, subject }) => actor !== limit.actor && subject === limit.subject);
  const broader = evidence.map(({ quote }) => permissionActionClaim(quote, true)).find((entry) =>
    entry && entry.actor !== limit.actor && entry.actions.some((action) => `${action} ${entry.object}` === limit.subject));
  const competing = other?.label ?? broader?.actor;
  if (!competing) return `Who should be allowed to ${limit.subject}?`;
  return other?.restricted
    ? `Who should be allowed to ${limit.subject}: only ${limit.label} or only ${competing}?`
    : `Who should be allowed to ${limit.subject}: only ${limit.label}, or ${competing} as well?`;
}

export function independentPermissionAddition(text: string) {
  return /^(?:add|include) [\p{L}][\p{L}\p{N} -]{1,100}[.]?$/iu.test(text) &&
    !/\b(?:permission|role|access|authenticat\w*|authoriz\w*|unless|except|if|only|or|not|no|when|instead)\b/i.test(text);
}

export function shortPermissionChoice(answer: Evidence, alternatives: Evidence[], question: string) {
  if (!/^Who should be allowed to .+: only .+\?$/i.test(question)) return;
  const exclusive = alternatives.map(({ quote }) => permissionStatement(quote)).filter((value) => value?.restricted);
  const label = answer.quote.trim().replace(/[.!]$/, "").replace(/^only\s+/i, "").replace(/\s+only$/i, "");
  if (!/^[\p{L}\p{N}][\p{L}\p{N} -]{0,44}$/u.test(label)) return;
  const choice = role(label);
  const matches = exclusive.filter((value) => value && [value.actor, value.actor.replace(/([^s])s$/, "$1")].includes(choice));
  if (matches.length !== 1) return;
  const selected = matches[0]!;
  return { limit: answer, description: `Only ${selected.label} can ${selected.subject}.`, denials: [] as Evidence[] };
}

export function permissionCorrection(parts: Evidence[], alternatives: Evidence[], rows: Requirement[], allowAdditions = false) {
  const original = alternatives.map(({ quote }) => permissionStatement(quote)).find((entry) => entry?.restricted);
  if (!original) return;
  const limits = parts.map((span) => ({ span, statement: permissionStatement(span.quote) })).filter(({ statement }) =>
    statement?.restricted && statement.subject === original.subject);
  if (limits.length !== 1) return;
  const limit = limits[0].statement!;
  const otherActors = new Set(alternatives.flatMap(({ quote }) => {
    const statement = permissionStatement(quote);
    const compound = permissionActionClaim(quote, true);
    return statement?.subject === limit.subject ? [statement.actor] :
      compound?.actions.some((action) => `${action} ${compound.object}` === limit.subject) ? [compound.actor] : [];
  }).filter((actor) => actor !== limit.actor));
  const denials: Evidence[] = [];
  let antecedent: string | undefined;
  for (const span of parts) {
    if (span === limits[0].span) { antecedent = undefined; continue; }
    const grant = permissionActionClaim(span.quote.replace(/,$/, ""));
    if (grant && otherActors.has(grant.actor) && grant.actions.every((action) =>
      `${action} ${grant.object}` !== limit.subject && rows.some((row) => {
        const existing = row.status === "confirmed" && row.intent === "required" &&
          (!row.semanticAudit || row.semanticAudit.verdict === "supported") ? permissionActionClaim(row.description) : undefined;
        return existing && existing.actor === grant.actor && existing.object === grant.object && existing.actions.includes(action);
      }))) {
      antecedent = grant.actor;
      continue;
    }
    const denial = /^([\w -]+?) (?:cannot|can not|may not|must not(?: be (?:allowed|permitted) to)?|are not (?:allowed|permitted) to) ([\w -]+)[.!]?$/i.exec(span.quote);
    if (denial && normalise(denial[2]) === limit.subject &&
        otherActors.has(/^they$/i.test(denial[1]) ? antecedent ?? "" : role(denial[1]))) {
      denials.push(span);
      antecedent = undefined;
      continue;
    }
    const override = /^(?:this|that) (?:overrides|supersedes|replaces|corrects) the (?:earlier|original|previous) (?:permission|statement)(?: allowing ([\w -]+) to ([\w -]+))?[.]?$/i.exec(span.quote);
    if (override && (!override[1] || (otherActors.has(role(override[1])) && normalise(override[2]) === limit.subject))) {
      antecedent = undefined;
      continue;
    }
    if (/^the (?:earlier|original|previous) permission no longer applies[.]?$/i.test(span.quote)) continue;
    if (allowAdditions && independentPermissionAddition(span.quote) &&
        !actionTerms[limit.subject.split(" ")[0]].test(span.quote)) continue;
    return;
  }
  return { limit: limits[0].span, description: limits[0].span.quote, denials };
}

function hasExactRestriction(row: Requirement): boolean {
  return row.evidence.slice(0, row.currentEvidenceCount ?? row.evidence.length)
    .some(({ quote }) => normalise(quote) === normalise(row.description) && Boolean(exactRestriction(quote)));
}

export function isExplicitPermissionConstraint(row: Requirement): boolean {
  return row.category === "constraints" && hasExactRestriction(row);
}

// The audit can withhold confirmation of a literal restriction. Keep both
// source alternatives visible and offer a scoped clarification in that case.
export function permissionRestrictionEvidence(row: Requirement) {
  if (!hasExactRestriction(row)) return;
  const active = row.evidence.slice(0, row.currentEvidenceCount ?? row.evidence.length);
  const pair = qualifiedPermissions(active).find(({ description, evidence }) =>
    evidence.length === 2 && normalise(description) === normalise(row.description));
  if (pair) return { supporting: pair.evidence[0], broader: pair.evidence[1], action: pair.verb };
}

export function permissionAuditConflict(row: Requirement): Conflict | undefined {
  if (row.intent !== "required" || row.status !== "confirmed" || !hasExactRestriction(row) ||
      !row.semanticAudit || row.semanticAudit.verdict === "supported") return;
  const pair = permissionRestrictionEvidence(row);
  if (!pair) return;
  return {
    id: `conflict-request-permission-audit-${row.key}`, requirementIds: [row.id], evidence: [pair.supporting, pair.broader],
    explanation: "The audit could not confirm how the exclusive role restriction applies to the broader action list.",
  };
}

export function isCompoundPermissionProposal(conflict: Conflict, spans: Evidence[]): boolean {
  return qualifiedPermissions(spans).some(({ evidence }) => evidence.length === 2 &&
    conflict.evidence.every((item) => evidence.some((span) => overlap(item, span) &&
      span.start <= item.start && item.end <= span.end + 1)) &&
    evidence.every((span) => conflict.evidence.some((item) => overlap(item, span))));
}

type Audit = NonNullable<Requirement["semanticAudit"]>;

export function canonicalPermissionAudit(row: Requirement, audit: Audit): Audit {
  const pair = permissionRestrictionEvidence(row);
  if (pair && audit.verdict === "supported" && audit.availability === "completed") {
    const supporting = row.evidence.findIndex((span) => span === pair.supporting);
    if (!audit.evidenceIndices?.includes(supporting)) return {
      verdict: "not_verified", issue: "insufficient_evidence", availability: "deterministic", needsReview: true,
      explanation: "The audit did not cite the explicit limit. Review the specific restriction and the broader wording together.",
    };
    return {
      ...audit, evidenceIndices: [supporting], suggestedEvidenceIndex: undefined,
      explanation: "The explicit restriction supports this decision. The broader wording includes the same action for another role. The specific restriction limits that broader wording.",
    };
  }

  // A model may describe an action in the source quotation as if it were in
  // the displayed requirement. A mismatched explanation cannot verify it.
  if (audit.availability === "deterministic" || !permissionActionClaim(row.description)) return audit;
  const assertion = /\b(?:rendered|displayed|checklist|claim|requirement)\b[^.!?;]{0,65}?\b(?:includes?|contains?|grants?|allows?|permits?)\s+([^.!?;]{1,100})/i.exec(audit.explanation);
  if (!assertion || /\b(?:not|never|doesn't|doesn’t)\b/i.test(assertion[0])) return audit;
  const sourceActions = row.evidence.slice(0, row.currentEvidenceCount ?? row.evidence.length)
    .flatMap(({ quote }) => permissionActionClaim(quote, true)?.actions ?? []);
  if (!sourceActions.some((action) => actionTerms[action].test(assertion[1]) && !actionTerms[action].test(row.description))) return audit;
  return {
    verdict: "not_verified", issue: "insufficient_evidence", availability: "deterministic", needsReview: true,
    explanation: "The audit discussed an action outside the displayed requirement. Review this requirement against its source.",
  };
}


export const permissionVerificationExplanation = "Exact client wording resolves the signed permission conflict. Earlier alternatives are historical.";

export function approvedPermission(row: Requirement) {
  if (row.intent !== "required" || row.status !== "confirmed" || !row.currentEvidenceCount ||
      row.evidence[0]?.sourceId === "request") return;
  const description = permissionStatement(row.description);
  const statement = permissionStatement(row.evidence[0].quote);
  if (statement?.restricted && statement.subject === description?.subject) return statement;
  if (description?.restricted && row.semanticAudit?.availability === "deterministic" &&
      row.semanticAudit.verdict === "supported" && row.semanticAudit.explanation === permissionVerificationExplanation) return description;
}

export function freshPermissionConflicts(rows: Requirement[], spans: Evidence[], prior: Conflict[], sourceId: string): Conflict[] {
  return rows.flatMap((row) => {
    const approved = approvedPermission(row);
    if (!approved || prior.some(({ requirementIds }) => requirementIds.includes(row.id))) return [];
    const supporting = row.evidence.find(({ quote }) => {
      const statement = permissionStatement(quote);
      return statement?.restricted && statement.actor === approved.actor && statement.subject === approved.subject;
    });
    if (!supporting) return [];
    return permissionConflictSpans([supporting, ...spans]).flatMap(({ spans: evidence }) =>
      evidence.includes(supporting) && evidence.some((span) => span.sourceId === sourceId) ? [{
        id: `conflict-request-permission-${sourceId}-${row.key}`, requirementIds: [row.id],
        evidence: [...evidence, ...row.evidence.slice(0, 1).filter((span) => span !== supporting)],
        explanation: "A new permission statement conflicts with the current client-approved restriction.",
      }] : []);
  });
}

export function supersededPermissionGrant(row: Requirement, description: string, sources: Source[], rows: Requirement[]) {
  const restriction = exactRestriction(description);
  const fullClaim = permissionActionClaim(row.description);
  const partialClaim = !fullClaim ? permissionActionClaim(row.description, true) : undefined;
  const claim = fullClaim ?? partialClaim;
  if (!restriction || !claim || !row.evidence.length ||
      row.intent !== "required" || row.scopeQualifier || row.currentEvidenceCount) return false;
  if (partialClaim) {
    const trailing = row.description.trim().replace(/[.!]$/, "").slice(partialClaim.matchedLength)
      .split(/\s*(?:,\s*(?:and\s+)?|\s+and\s+)\s*/i).map((item) => item.trim()).filter(Boolean);
    const trailingCovered = trailing.length > 0 && trailing.every((item) => rows.some((candidate) =>
      candidate.id !== row.id && candidate.status === "confirmed" && candidate.intent === "required" &&
      !candidate.scopeQualifier && !candidate.reviewReason &&
      (!candidate.semanticAudit || candidate.semanticAudit.verdict === "supported") &&
      normalise(candidate.description) === normalise(item) &&
      row.evidence.every((span) => candidate.evidence.some((other) => other.sourceId === span.sourceId &&
        other.start <= span.start && other.end >= span.end))));
    if (!trailingCovered) return false;
  }
  const [, actor, verb, object] = restriction;
  const action = verb.toLowerCase();
  const preserved = (other: string) => rows.some((candidate) => {
    if (candidate.id === row.id || candidate.status !== "confirmed" || candidate.intent !== "required" ||
        candidate.scopeQualifier || candidate.reviewReason || candidate.semanticAudit && candidate.semanticAudit.verdict !== "supported") return false;
    const atomic = permissionActionClaim(candidate.description);
    return atomic?.actor === claim.actor && atomic.object === claim.object && atomic.actions.join() === other;
  });
  return claim.actor !== role(actor) && claim.actions.includes(action) && claim.object === normalise(object) &&
    claim.actions.every((other) => other === action || preserved(other)) &&
    row.evidence.every((span) => {
      const source = sources.find(({ id }) => id === span.sourceId);
      const exact = source && verifyEvidence(span, [source]);
      if (!source || !exact || exact.start !== span.start || exact.end !== span.end || evidenceConcern(span, source, "required")) return false;
      const context = clauses(source.text).find(({ start, end }) =>
        start <= span.start && end >= span.end - Number(/[.!]$/.test(span.quote)));
      if (!context || /^\s*[,;.]*\s*(?:except|unless|provided that|subject to|only if|but)\b/i.test(source.text.slice(context.end))) return false;
      const grant = permissionActionClaim(context.text, true);
      return grant?.actor === claim.actor && grant.object === claim.object && claim.actions.every((action) => grant.actions.includes(action));
    });
}

export function redundantPermissionConflictRow(row: Requirement, subject: string, spans: Evidence[]) {
  const [verb, ...rest] = subject.split(" ");
  const term = actionTerms[verb];
  if (!term || !rest.length) return false;
  const objectWords = rest.join(" ").replace(/s$/, "");
  const combined = `${row.description} ${row.question}`;
  const matchesAction = term.test(combined) && normalise(combined).includes(objectWords);
  if (!matchesAction) return false;
  // Never fold multi-action compound grants or unrelated confirmed actions.
  const grant = permissionActionClaim(row.description, true);
  if (grant && grant.actions.some((other) => other !== verb)) return false;
  if (row.status !== "missing" && !row.evidence.some((evidence) => spans.some((span) => overlap(evidence, span)))) return false;
  return row.status === "missing" || row.status === "unclear" || Boolean(row.question.trim()) ||
    row.semanticAudit?.issue === "permission" || Boolean(exactRestriction(row.description)) ||
    /\b(?:only|restrict\w*|allow\w*|permit\w*|permission|role|who|should\b.+\b(?:allow\w*|permit\w*|can|may))\b/i.test(combined);
}

export function historicalPermissionClaim(row: Requirement, current: Requirement[], context: Evidence[]) {
  const statement = permissionStatement(row.description);
  return Boolean(statement && current.some((candidate) => approvedPermission(candidate)?.subject === statement.subject) &&
    row.evidence.some((evidence) => context.some((span) => overlap(evidence, span) &&
      /\b(?:earlier|previously|formerly|originally|used to|supersed\w*|overrid\w*)\b/i.test(span.quote))));
}
