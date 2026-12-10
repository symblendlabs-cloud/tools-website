// src/tools/soc2-trust-services-audit-checklist/tsc-catalog.ts

import {
  FRAMEWORK_ID,
  FRAMEWORK_VERSION,
  type TscCategory,
  type TscCategoryId,
  type TscCriterion,
} from "./types";

/**
 * Static catalog of SOC 2 Trust Services Criteria.
 *
 * Labels and points of focus below are editorial paraphrases curated for a
 * readiness checklist. They are NOT official AICPA text. Criterion ids follow
 * the widely used public numbering (CC1..CC9, A1, PI1, C1, P1..P8).
 */

export const FRAMEWORK_META = Object.freeze({
  id: FRAMEWORK_ID,
  version: FRAMEWORK_VERSION,
}) as { id: string; version: string };

export const CATEGORIES: readonly TscCategory[] = Object.freeze([
  {
    id: "security",
    label: "Security (Common Criteria)",
    codePrefix: "CC",
    mandatory: true,
    description:
      "Mandatory category covering the system's protection against unauthorized access. Includes control environment, communication, risk assessment, monitoring, and logical/physical access controls.",
  },
  {
    id: "availability",
    label: "Availability",
    codePrefix: "A",
    mandatory: false,
    description:
      "Covers whether the system is available for operation and use as committed or agreed.",
  },
  {
    id: "processing-integrity",
    label: "Processing Integrity",
    codePrefix: "PI",
    mandatory: false,
    description:
      "Covers whether system processing is complete, valid, accurate, timely, and authorized.",
  },
  {
    id: "confidentiality",
    label: "Confidentiality",
    codePrefix: "C",
    mandatory: false,
    description:
      "Covers whether information designated as confidential is protected as committed or agreed.",
  },
  {
    id: "privacy",
    label: "Privacy",
    codePrefix: "P",
    mandatory: false,
    description:
      "Covers whether personal information is collected, used, retained, disclosed, and disposed of in conformity with the entity's commitments and criteria.",
  },
]);

const CATEGORY_BY_ID = new Map<TscCategoryId, TscCategory>(CATEGORIES.map((c) => [c.id, c]));

export function getCategory(id: TscCategoryId): TscCategory | undefined {
  return CATEGORY_BY_ID.get(id);
}

export function categoryLabel(id: TscCategoryId): string {
  return CATEGORY_BY_ID.get(id)?.label ?? id;
}

/** Criterion id -> category id. Built from a single source of truth below. */
const RAW_CRITERIA: readonly Omit<TscCriterion, "categoryId">[] = [
  // ---- Common Criteria (Security) ----
  {
    id: "CC1.1",
    label: "Demonstrates commitment to integrity and ethical values",
    pointsOfFocus: [
      "Code of conduct published and acknowledged",
      "Standards of behavior communicated",
      "Evaluation of adherence to standards",
    ],
    keywords: ["code of conduct", "ethics", "integrity", "values"],
  },
  {
    id: "CC1.2",
    label: "Board of directors exercises oversight responsibility",
    pointsOfFocus: [
      "Board independence and expertise",
      "Oversight of internal control",
      "Segregation of duties at the governance level",
    ],
    keywords: ["board", "governance", "oversight"],
  },
  {
    id: "CC1.3",
    label: "Management establishes structures, reporting lines, and authorities",
    pointsOfFocus: [
      "Organizational structure documented",
      "Reporting lines and authorities defined",
      "Roles and responsibilities assigned",
    ],
    keywords: ["org structure", "reporting", "authority", "responsibility"],
  },
  {
    id: "CC1.4",
    label: "Demonstrates commitment to competence",
    pointsOfFocus: [
      "Competence requirements for roles",
      "Background verification, where appropriate",
      "Training and development",
    ],
    keywords: ["competence", "training", "hiring"],
  },
  {
    id: "CC1.5",
    label: "Holds individuals accountable for internal control",
    pointsOfFocus: [
      "Accountability mechanisms",
      "Performance evaluation aligned to control responsibilities",
      "Remediation expectations",
    ],
    keywords: ["accountability", "performance", "responsibility"],
  },
  {
    id: "CC2.1",
    label: "Obtains and uses relevant information",
    pointsOfFocus: [
      "Information quality and relevance",
      "Internal and external information sources",
      "Information used in risk response",
    ],
    keywords: ["information", "data quality", "risk"],
  },
  {
    id: "CC2.2",
    label: "Internally communicates information, including control objectives",
    pointsOfFocus: [
      "Communication of control responsibilities",
      "Channels for reporting issues",
      "Communication of changes",
    ],
    keywords: ["internal communication", "control objectives"],
  },
  {
    id: "CC2.3",
    label: "Communicates with external parties",
    pointsOfFocus: [
      "Communication with customers, vendors, and regulators",
      "Commitments to customers",
      "Channels for external reporting of concerns",
    ],
    keywords: ["external communication", "customers", "vendors"],
  },
  {
    id: "CC3.1",
    label: "Specifies suitable objectives",
    pointsOfFocus: [
      "Objectives defined with sufficient clarity",
      "Alignment between entity, service, and risk objectives",
      "Tolerance for risk documented",
    ],
    keywords: ["objectives", "risk appetite", "tolerance"],
  },
  {
    id: "CC3.2",
    label: "Identifies and analyzes risk",
    pointsOfFocus: [
      "Risk identification processes",
      "Risk analysis methodology",
      "Risk assessment documentation",
    ],
    keywords: ["risk assessment", "risk analysis"],
  },
  {
    id: "CC3.3",
    label: "Considers potential for fraud",
    pointsOfFocus: [
      "Fraud risk assessment",
      "Incentives and pressures",
      "Opportunities for fraud",
    ],
    keywords: ["fraud", "fraud risk"],
  },
  {
    id: "CC3.4",
    label: "Identifies and assesses changes",
    pointsOfFocus: [
      "Changes in external environment",
      "Changes in business model",
      "Changes in leadership",
    ],
    keywords: ["change", "environment", "business model"],
  },
  {
    id: "CC4.1",
    label: "Selects, develops, and performs evaluations",
    pointsOfFocus: [
      "Ongoing and separate evaluations",
      "Evaluation criteria documented",
      "Performance monitoring",
    ],
    keywords: ["evaluation", "monitoring", "performance"],
  },
  {
    id: "CC4.2",
    label: "Evaluates and communicates deficiencies",
    pointsOfFocus: [
      "Deficiency identification",
      "Deficiency communication to responsible parties",
      "Tracking of remediation",
    ],
    keywords: ["deficiency", "remediation", "issues"],
  },
  {
    id: "CC5.1",
    label: "Selects and develops control activities",
    pointsOfFocus: [
      "Control activities mitigate risks",
      "Control activities cover business processes",
      "Appropriate split of duties",
    ],
    keywords: ["control activities", "mitigation"],
  },
  {
    id: "CC5.2",
    label: "Selects and develops general controls over technology",
    pointsOfFocus: [
      "Infrastructure controls",
      "Security management controls",
      "Change management controls",
    ],
    keywords: ["technology controls", "infrastructure", "change management"],
  },
  {
    id: "CC5.3",
    label: "Uses policies and procedures to put controls into place",
    pointsOfFocus: [
      "Policies established and communicated",
      "Procedures supporting policy",
      "Policy review cadence",
    ],
    keywords: ["policy", "procedures", "standards"],
  },
  {
    id: "CC6.1",
    label: "Logical access security software and architecture",
    pointsOfFocus: [
      "Identity management and authentication",
      "Network and platform access controls",
      "Encryption of data in transit and at rest",
      "Inventory of assets with access",
    ],
    keywords: ["logical access", "authentication", "identity", "encryption"],
  },
  {
    id: "CC6.2",
    label: "User registration, authorization, and removal of access",
    pointsOfFocus: [
      "Registration and de-registration process",
      "Credential issuance and revocation",
      "Access provisioning workflow",
    ],
    keywords: ["provisioning", "onboarding", "offboarding"],
  },
  {
    id: "CC6.3",
    label: "Role-based access and least privilege",
    pointsOfFocus: [
      "Roles defined based on job function",
      "Authorization approved by management",
      "Least privilege enforced",
    ],
    keywords: ["rbac", "least privilege", "roles"],
  },
  {
    id: "CC6.4",
    label: "Restricts physical access to facilities and protected information assets",
    pointsOfFocus: [
      "Physical access control",
      "Visitor management",
      "Protection of assets from environmental threats",
    ],
    keywords: ["physical access", "facility"],
  },
  {
    id: "CC6.5",
    label: "Discontinues logical and physical protections over assets when retired",
    pointsOfFocus: [
      "Secure disposal of media",
      "Decommissioning of assets and access",
      "Data destruction evidence",
    ],
    keywords: ["decommission", "disposal", "media sanitization"],
  },
  {
    id: "CC6.6",
    label: "Controls against threats from outside the system boundary",
    pointsOfFocus: [
      "Boundary protection and firewalls",
      "Intrusion detection and prevention",
      "Vulnerability management",
    ],
    keywords: ["boundary", "firewall", "intrusion", "vulnerability"],
  },
  {
    id: "CC6.7",
    label: "Restricts transmission, movement, and removal of information",
    pointsOfFocus: [
      "Data movement controls",
      "Remote access protections",
      "Mobile device and endpoint controls",
    ],
    keywords: ["data movement", "remote access", "endpoint"],
  },
  {
    id: "CC6.8",
    label: "Prevents or detects and acts upon malicious software",
    pointsOfFocus: [
      "Anti-malware protections",
      "Malware detection and response",
      "Configuration hardening",
    ],
    keywords: ["malware", "antivirus", "endpoint protection"],
  },
  {
    id: "CC7.1",
    label: "Detects and monitors configuration changes and vulnerabilities",
    pointsOfFocus: [
      "Configuration baseline monitoring",
      "Vulnerability scanning",
      "Change detection",
    ],
    keywords: ["configuration", "vulnerability", "monitoring"],
  },
  {
    id: "CC7.2",
    label: "Monitors system components for anomalies",
    pointsOfFocus: [
      "Anomaly detection",
      "Security event monitoring",
      "Alerting thresholds",
    ],
    keywords: ["anomaly", "monitoring", "alerts"],
  },
  {
    id: "CC7.3",
    label: "Evaluates security events and identifies incidents",
    pointsOfFocus: [
      "Security incident triage",
      "Incident classification",
      "Incident documentation",
    ],
    keywords: ["incident", "triage", "event"],
  },
  {
    id: "CC7.4",
    label: "Responds to identified security incidents",
    pointsOfFocus: [
      "Incident response plan",
      "Containment and eradication",
      "Post-incident review",
    ],
    keywords: ["incident response", "containment", "root cause"],
  },
  {
    id: "CC7.5",
    label: "Identifies, develops, and implements activities to recover",
    pointsOfFocus: [
      "Recovery actions",
      "Communication of corrective actions",
      "Lessons learned applied",
    ],
    keywords: ["recovery", "corrective action"],
  },
  {
    id: "CC8.1",
    label: "Authorizes, designs, develops, configures, documents, tests, approves, and implements changes",
    pointsOfFocus: [
      "Change management process",
      "Testing and approval before deployment",
      "Emergency change procedures",
      "Segregation of duties between development and production",
    ],
    keywords: ["change management", "deployment", "sdlc"],
  },
  {
    id: "CC9.1",
    label: "Identifies, selects, and develops risk mitigation activities for business disruptions",
    pointsOfFocus: [
      "Business disruption risk evaluation",
      "Risk mitigation activities",
      "Insurance and contingency planning",
    ],
    keywords: ["business continuity", "risk mitigation"],
  },
  {
    id: "CC9.2",
    label: "Assesses and manages risks associated with vendors and business partners",
    pointsOfFocus: [
      "Vendor risk assessment",
      "Vendor agreements and monitoring",
      "Third-party due diligence",
    ],
    keywords: ["vendor", "third party", "supplier"],
  },

  // ---- Availability ----
  {
    id: "A1.1",
    label: "Maintains, monitors, and evaluates current processing capacity and use of infrastructure",
    pointsOfFocus: [
      "Capacity planning",
      "Infrastructure monitoring",
      "Capacity incident management",
    ],
    keywords: ["capacity", "infrastructure", "monitoring"],
  },
  {
    id: "A1.2",
    label: "Authorizes, designs, develops, implements, operates, approves, maintains, and monitors environmental protections, backup, and recovery",
    pointsOfFocus: [
      "Environmental controls in data centers",
      "Backup and restore",
      "Disaster recovery testing",
    ],
    keywords: ["backup", "recovery", "environmental", "disaster recovery"],
  },
  {
    id: "A1.3",
    label: "Tests recovery plan procedures supporting system recovery",
    pointsOfFocus: [
      "Recovery testing cadence",
      "Test results documented",
      "Lessons learned applied to recovery plan",
    ],
    keywords: ["recovery testing", "dr test"],
  },

  // ---- Processing Integrity ----
  {
    id: "PI1.1",
    label: "Obtains and uses information about processing objectives",
    pointsOfFocus: [
      "Processing objectives defined",
      "Information needs for processing integrity",
      "Input requirements documented",
    ],
    keywords: ["processing integrity", "objectives"],
  },
  {
    id: "PI1.2",
    label: "System inputs are complete, accurate, and authorized",
    pointsOfFocus: [
      "Input validation",
      "Authorization of inputs",
      "Error handling for inputs",
    ],
    keywords: ["input validation", "authorization"],
  },
  {
    id: "PI1.3",
    label: "System processing is complete, accurate, timely, and authorized",
    pointsOfFocus: [
      "Processing controls",
      "Exception handling",
      "Reconciliation",
    ],
    keywords: ["processing controls", "reconciliation"],
  },
  {
    id: "PI1.4",
    label: "System output is complete, accurate, and delivered as committed",
    pointsOfFocus: [
      "Output validation",
      "Distribution controls",
      "Retention of outputs",
    ],
    keywords: ["output", "distribution"],
  },
  {
    id: "PI1.5",
    label: "Stores inputs, items in processing, and outputs completely and accurately",
    pointsOfFocus: [
      "Storage integrity",
      "Retention integrity",
      "Data completeness checks",
    ],
    keywords: ["storage", "retention", "completeness"],
  },

  // ---- Confidentiality ----
  {
    id: "C1.1",
    label: "Identifies and maintains commitments related to confidentiality",
    pointsOfFocus: [
      "Confidential information inventory",
      "Confidentiality commitments",
      "Handling requirements",
    ],
    keywords: ["confidentiality", "commitments"],
  },
  {
    id: "C1.2",
    label: "Disposes of confidential information to meet objectives",
    pointsOfFocus: [
      "Disposal procedures",
      "Disposal documentation",
      "Verification of disposal",
    ],
    keywords: ["disposal", "confidentiality"],
  },

  // ---- Privacy ----
  {
    id: "P1.1",
    label: "Provides notice about privacy practices",
    pointsOfFocus: [
      "Privacy notice published",
      "Notice content aligned with commitments",
      "Notice versioning",
    ],
    keywords: ["privacy notice", "notice"],
  },
  {
    id: "P2.1",
    label: "Provides choice and consent for personal information use",
    pointsOfFocus: [
      "Consent collection",
      "Opt-in / opt-out mechanisms",
      "Consent withdrawal",
    ],
    keywords: ["consent", "choice", "opt-in", "opt-out"],
  },
  {
    id: "P3.1",
    label: "Collects personal information consistent with objectives",
    pointsOfFocus: [
      "Collection limited to stated purposes",
      "Collection notice alignment",
      "Collection monitoring",
    ],
    keywords: ["collection", "personal information"],
  },
  {
    id: "P3.2",
    label: "Collects personal information with implicit or explicit consent",
    pointsOfFocus: [
      "Explicit consent where required",
      "Record of consent",
      "Consent for sensitive data",
    ],
    keywords: ["consent", "sensitive data"],
  },
  {
    id: "P4.1",
    label: "Uses personal information for identified purposes",
    pointsOfFocus: [
      "Use limited to notice and consent",
      "Use monitoring",
      "Data minimization",
    ],
    keywords: ["use", "purpose limitation", "minimization"],
  },
  {
    id: "P4.2",
    label: "Retains personal information for identified purposes",
    pointsOfFocus: [
      "Retention schedule",
      "Retention controls",
      "Retention monitoring",
    ],
    keywords: ["retention", "schedule"],
  },
  {
    id: "P4.3",
    label: "Disposes of personal information consistent with objectives",
    pointsOfFocus: [
      "Disposal procedures",
      "Disposal documentation",
      "Disposal monitoring",
    ],
    keywords: ["disposal", "personal information"],
  },
  {
    id: "P5.1",
    label: "Provides access to personal information for review and update",
    pointsOfFocus: [
      "Access request handling",
      "Correction capabilities",
      "Response time tracking",
    ],
    keywords: ["access", "correction", "subject rights"],
  },
  {
    id: "P6.1",
    label: "Protects personal information from unauthorized use, disclosure, and modification",
    pointsOfFocus: [
      "Technical safeguards",
      "Administrative safeguards",
      "Physical safeguards",
    ],
    keywords: ["protection", "safeguards"],
  },
  {
    id: "P7.1",
    label: "Collects, uses, retains, discloses, and disposes of personal information in conformity with policies",
    pointsOfFocus: [
      "Policy alignment",
      "Policy monitoring",
      "Third-party handling",
    ],
    keywords: ["policy", "conformity"],
  },
  {
    id: "P8.1",
    label: "Addresses privacy inquiries, complaints, and disputes",
    pointsOfFocus: [
      "Inquiry handling procedures",
      "Complaint escalation",
      "Dispute resolution",
    ],
    keywords: ["complaint", "inquiry", "dispute"],
  },
];

function categoryIdFromCriterionId(id: string): TscCategoryId {
  if (id.startsWith("CC")) return "security";
  if (id.startsWith("A")) return "availability";
  if (id.startsWith("PI")) return "processing-integrity";
  if (id.startsWith("C")) return "confidentiality";
  if (id.startsWith("P")) return "privacy";
  // Unreachable with current catalog; fall back to security (mandatory).
  return "security";
}

export const TSC_CRITERIA: readonly TscCriterion[] = Object.freeze(
  RAW_CRITERIA.map((c) => ({ ...c, categoryId: categoryIdFromCriterionId(c.id) })),
);

const CRITERION_BY_ID = new Map<string, TscCriterion>(TSC_CRITERIA.map((c) => [c.id, c]));

export function getCriterion(id: string): TscCriterion | undefined {
  return CRITERION_BY_ID.get(id);
}

export function isKnownCriterionId(id: string): boolean {
  return CRITERION_BY_ID.has(id);
}

export function criteriaForCategories(selected: readonly TscCategoryId[]): TscCriterion[] {
  const asSet = new Set<TscCategoryId>(selected);
  // Security is mandatory.
  asSet.add("security");
  return TSC_CRITERIA.filter((c) => asSet.has(c.categoryId));
}

export const CATEGORY_COUNTS: Readonly<Record<TscCategoryId, number>> = Object.freeze(
  CATEGORIES.reduce<Record<TscCategoryId, number>>(
    (acc, cat) => {
      acc[cat.id] = TSC_CRITERIA.filter((c) => c.categoryId === cat.id).length;
      return acc;
    },
    {
      security: 0,
      availability: 0,
      "processing-integrity": 0,
      confidentiality: 0,
      privacy: 0,
    },
  ),
);

export const TOTAL_CRITERIA = TSC_CRITERIA.length;