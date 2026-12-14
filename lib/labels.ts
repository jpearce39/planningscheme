export const CATEGORY_LABELS = {
  council_interpretation: "Council Interpretation",
  practical_experience: "Practical Experience",
  technical_interpretation: "Technical Interpretation",
  vcat_case_law: "VCAT / Case Law",
  council_rfi: "Council RFI",
  permit_conditions: "Permit Conditions",
  general: "General Discussion",
} as const;
export type DiscussionCategory = keyof typeof CATEGORY_LABELS;
export const CATEGORIES = Object.keys(CATEGORY_LABELS) as DiscussionCategory[];

export const EVIDENCE_LABELS = {
  official_source: "Official source",
  documented_experience: "Documented experience",
  professional_interpretation: "Professional interpretation",
  unverified_report: "Unverified report",
} as const;
export type EvidenceClass = keyof typeof EVIDENCE_LABELS;
export const EVIDENCE_CLASSES = Object.keys(EVIDENCE_LABELS) as EvidenceClass[];

export const EVIDENCE_DESCRIPTIONS: Record<EvidenceClass, string> = {
  official_source: "Supported by identifiable official material.",
  documented_experience: "Supported by correspondence, permit documentation or other relevant evidence.",
  professional_interpretation: "A reasoned interpretation provided by a contributor.",
  unverified_report: "An experience or assertion without supporting evidence.",
};

export const EVIDENCE_VERIFICATION_LABELS = {
  not_reviewed: "Source not reviewed",
  source_confirmed: "Source checked by moderator",
  unable_to_confirm: "Moderator could not confirm source",
} as const;

export const SCOPE_LABELS = {
  statewide: "Statewide",
  council: "Council",
  schedule: "Schedule",
  decision: "Decision",
} as const;
export type DiscussionScope = keyof typeof SCOPE_LABELS;

export const REPORT_REASON_LABELS = {
  incorrect_information: "Incorrect information",
  misleading_interpretation: "Misleading interpretation",
  harassment: "Harassment",
  personal_information: "Personal information",
  defamatory_allegation: "Defamatory allegation",
  spam: "Spam",
  copyright_concern: "Copyright concern",
  correction_or_right_of_reply: "Correction or right of reply",
  other: "Other",
} as const;
export type ReportReason = keyof typeof REPORT_REASON_LABELS;

export const MODERATION_STATUS_LABELS = {
  pending: "Awaiting moderation",
  published: "Published",
  changes_requested: "Changes requested",
  rejected: "Rejected",
  removed: "Removed",
} as const;
export type ModerationStatus = keyof typeof MODERATION_STATUS_LABELS;

export const PROFESSION_LABELS = {
  building_designer: "Building designer",
  town_planner: "Town planner",
  architect: "Architect",
  planning_lawyer: "Planning lawyer",
  planning_consultant: "Planning consultant",
  developer: "Developer",
  council_officer: "Council planning officer",
  property_owner: "Property owner",
  other: "Other",
} as const;
export type Profession = keyof typeof PROFESSION_LABELS;

export const SORT_LABELS = {
  useful: "Most useful",
  upvoted: "Most upvoted",
  newest: "Newest",
  oldest: "Oldest",
  discussed: "Most discussed",
} as const;
export type DiscussionSort = keyof typeof SORT_LABELS;

export const CONTENT_STATUS_LABELS = {
  not_imported: "Not imported",
  metadata_only: "Metadata only",
  partial: "Partially imported",
  complete: "Imported",
  synthetic_fixture: "Synthetic fixture",
} as const;
