import { parseAllDocuments, type Document } from "yaml";

export type Severity = "error" | "warning";

export interface Issue {
  severity: Severity;
  code: string;
  path: string;
  message: string;
}

export interface DocResult {
  index: number;
  apiVersion: string | null;
  kind: string | null;
  name: string | null;
  namespace: string | null;
  status: "valid" | "warning" | "error";
  issues: Issue[];
}

export interface Summary {
  documents: number;
  errors: number;
  warnings: number;
  parseErrors: number;
}

export interface ValidateResult {
  docs: DocResult[];
  summary: Summary;
  parseError: string | null;
}

const MAX_INPUT_BYTES = 1_000_000;

const CLUSTER_SCOPED_KINDS = new Set<string>([
  "Namespace",
  "Node",
  "PersistentVolume",
  "StorageClass",
  "ClusterRole",
  "ClusterRoleBinding",
  "CustomResourceDefinition",
  "MutatingWebhookConfiguration",
  "ValidatingWebhookConfiguration",
  "APIService",
  "PriorityClass",
  "RuntimeClass",
  "CSIDriver",
  "CSINode",
  "VolumeAttachment",
]);

const DEPRECATED_APIVERSIONS: Record<string, string> = {
  "extensions/v1beta1": "Removed in Kubernetes 1.22. Use apps/v1, networking.k8s.io/v1, or policy/v1beta1 as appropriate.",
  "apps/v1beta1": "Removed in Kubernetes 1.16. Use apps/v1.",
  "apps/v1beta2": "Removed in Kubernetes 1.16. Use apps/v1.",
  "policy/v1beta1": "PodSecurityPolicy removed in 1.25; PodDisruptionBudget moved to policy/v1.",
  "networking.k8s.io/v1beta1": "Removed in Kubernetes 1.22. Use networking.k8s.io/v1.",
  "rbac.authorization.k8s.io/v1beta1": "Removed in Kubernetes 1.22. Use rbac.authorization.k8s.io/v1.",
  "batch/v1beta1": "CronJob moved to batch/v1 in Kubernetes 1.21.",
  "autoscaling/v2beta1": "Use autoscaling/v2.",
  "autoscaling/v2beta2": "Use autoscaling/v2.",
  "apiextensions.k8s.io/v1beta1": "Removed in Kubernetes 1.22. Use apiextensions.k8s.io/v1.",
  "admissionregistration.k8s.io/v1beta1": "Removed in Kubernetes 1.22. Use admissionregistration.k8s.io/v1.",
  "scheduling.k8s.io/v1beta1": "Removed in Kubernetes 1.22. Use scheduling.k8s.io/v1.",
  "coordination.k8s.io/v1beta1": "Removed in Kubernetes 1.22. Use coordination.k8s.io/v1.",
  "storage.k8s.io/v1beta1": "Use storage.k8s.io/v1.",
  "certificates.k8s.io/v1beta1": "Use certificates.k8s.io/v1.",
  "discovery.k8s.io/v1beta1": "Use discovery.k8s.io/v1.",
  "events.k8s.io/v1beta1": "Use events.k8s.io/v1.",
  "node.k8s.io/v1beta1": "Use node.k8s.io/v1.",
  "flowcontrol.apiserver.k8s.io/v1beta1": "Use flowcontrol.apiserver.k8s.io/v1.",
  "flowcontrol.apiserver.k8s.io/v1beta2": "Use flowcontrol.apiserver.k8s.io/v1.",
};

const KNOWN_APIVERSION_KINDS: Record<string, string[]> = {
  v1: [
    "Pod",
    "Service",
    "ConfigMap",
    "Secret",
    "Namespace",
    "Node",
    "PersistentVolume",
    "PersistentVolumeClaim",
    "ServiceAccount",
    "Endpoints",
    "LimitRange",
    "ResourceQuota",
    "ReplicationController",
  ],
  "apps/v1": ["Deployment", "StatefulSet", "DaemonSet", "ReplicaSet", "ControllerRevision"],
  "batch/v1": ["Job", "CronJob"],
  "networking.k8s.io/v1": ["Ingress", "IngressClass", "NetworkPolicy"],
  "rbac.authorization.k8s.io/v1": ["Role", "RoleBinding", "ClusterRole", "ClusterRoleBinding"],
  "storage.k8s.io/v1": ["StorageClass", "CSIDriver", "CSINode", "VolumeAttachment"],
  "policy/v1": ["PodDisruptionBudget"],
  "autoscaling/v2": ["HorizontalPodAutoscaler"],
  "apiextensions.k8s.io/v1": ["CustomResourceDefinition"],
  "admissionregistration.k8s.io/v1": [
    "MutatingWebhookConfiguration",
    "ValidatingWebhookConfiguration",
  ],
};

const LABEL_KEY_RE =
  /^([a-z0-9]([-a-z0-9]*[a-z0-9])?(\.[a-z0-9]([-a-z0-9]*[a-z0-9])?)*\/)?([A-Za-z0-9]([-A-Za-z0-9_.]*[A-Za-z0-9])?)$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isKnownApiVersionKind(apiVersion: string, kind: string): boolean {
  const kinds = KNOWN_APIVERSION_KINDS[apiVersion];
  if (!kinds) return false;
  return kinds.includes(kind);
}

function isValidLabelKey(key: string): boolean {
  if (key.length === 0 || key.length > 253) return false;
  return LABEL_KEY_RE.test(key);
}

function pushIssue(issues: Issue[], severity: Severity, code: string, path: string, message: string) {
  issues.push({ severity, code, path, message });
}

function validateDocObject(
  index: number,
  doc: Record<string, unknown>,
  issues: Issue[],
): { apiVersion: string | null; kind: string | null; name: string | null; namespace: string | null } {
  const apiVersion = typeof doc.apiVersion === "string" ? doc.apiVersion : null;
  const kind = typeof doc.kind === "string" ? doc.kind : null;

  let name: string | null = null;
  let namespace: string | null = null;
  const metadata = doc.metadata;
  if (isRecord(metadata)) {
    if (typeof metadata.name === "string") name = metadata.name;
    if (typeof metadata.namespace === "string") namespace = metadata.namespace;
  }

  if (apiVersion === null) {
    pushIssue(issues, "error", "missing-apiVersion", "apiVersion", "Missing required field: apiVersion.");
  }
  if (kind === null) {
    pushIssue(issues, "error", "missing-kind", "kind", "Missing required field: kind.");
  }
  if (!isRecord(metadata)) {
    pushIssue(issues, "error", "missing-metadata", "metadata", "Missing required field: metadata (must be a mapping).");
  } else if (name === null) {
    pushIssue(issues, "error", "missing-name", "metadata.name", "Missing required field: metadata.name.");
  }

  if (apiVersion !== null && kind !== null && !isKnownApiVersionKind(apiVersion, kind)) {
    const knownForApi = KNOWN_APIVERSION_KINDS[apiVersion];
    if (knownForApi) {
      pushIssue(
        issues,
        "warning",
        "unknown-kind-for-apiVersion",
        "kind",
        `kind "${kind}" is not a well-known kind for apiVersion "${apiVersion}".`,
      );
    } else if (!(apiVersion in DEPRECATED_APIVERSIONS)) {
      pushIssue(
        issues,
        "warning",
        "unrecognized-apiVersion",
        "apiVersion",
        `apiVersion "${apiVersion}" is not in the built-in known set (custom resource or newer API).`,
      );
    }
  }

  if (apiVersion !== null && apiVersion in DEPRECATED_APIVERSIONS) {
    pushIssue(
      issues,
      "warning",
      "deprecated-apiVersion",
      "apiVersion",
      DEPRECATED_APIVERSIONS[apiVersion] ?? "Deprecated apiVersion.",
    );
  }

  if (kind !== null && CLUSTER_SCOPED_KINDS.has(kind) && namespace !== null) {
    pushIssue(
      issues,
      "warning",
      "namespace-on-cluster-scoped",
      "metadata.namespace",
      `kind "${kind}" is cluster-scoped and should not set metadata.namespace.`,
    );
  }

  if (isRecord(metadata)) {
    const labels = metadata.labels;
    if (isRecord(labels)) {
      for (const key of Object.keys(labels)) {
        if (!isValidLabelKey(key)) {
          pushIssue(
            issues,
            "warning",
            "invalid-label-key",
            `metadata.labels.${key}`,
            `Label key "${key}" does not match Kubernetes label key syntax.`,
          );
        }
      }
    }
    const annotations = metadata.annotations;
    if (isRecord(annotations)) {
      for (const key of Object.keys(annotations)) {
        if (!isValidLabelKey(key)) {
          pushIssue(
            issues,
            "warning",
            "invalid-annotation-key",
            `metadata.annotations.${key}`,
            `Annotation key "${key}" does not match Kubernetes annotation key syntax.`,
          );
        }
      }
    }
  }

  validateContainers(doc, kind, issues);

  if (kind === "Secret") {
    const hasData = isRecord(doc.data) && Object.keys(doc.data as object).length > 0;
    const hasStringData = isRecord(doc.stringData) && Object.keys(doc.stringData as object).length > 0;
    if (hasData && hasStringData) {
      pushIssue(
        issues,
        "warning",
        "secret-data-and-stringData",
        "stringData",
        "Secret sets both data and stringData; stringData overrides data on apply. Prefer one.",
      );
    }
  }

  void index;
  return { apiVersion, kind, name, namespace };
}

function validateContainers(doc: Record<string, unknown>, kind: string | null, issues: Issue[]) {
  const podLikeKinds = new Set([
    "Pod",
    "Deployment",
    "StatefulSet",
    "DaemonSet",
    "ReplicaSet",
    "ReplicationController",
    "Job",
  ]);
  if (kind === null || !podLikeKinds.has(kind)) return;

  const spec = doc.spec;
  if (!isRecord(spec)) return;

  let containers: unknown;
  if (kind === "Pod") {
    containers = spec.containers;
  } else {
    const template = spec.template;
    if (!isRecord(template)) return;
    const podSpec = template.spec;
    if (!isRecord(podSpec)) return;
    containers = podSpec.containers;
  }

  if (!Array.isArray(containers) || containers.length === 0) {
    pushIssue(issues, "warning", "no-containers", "spec.containers", "No containers defined.");
    return;
  }

  containers.forEach((c, i) => {
    const base = kind === "Pod" ? `spec.containers[${i}]` : `spec.template.spec.containers[${i}]`;
    if (!isRecord(c)) {
      pushIssue(issues, "error", "container-not-mapping", base, "Container entry must be a mapping.");
      return;
    }
    if (typeof c.name !== "string" || c.name.length === 0) {
      pushIssue(issues, "error", "container-missing-name", `${base}.name`, "Container is missing name.");
    }
    if (typeof c.image !== "string" || c.image.length === 0) {
      pushIssue(issues, "error", "container-missing-image", `${base}.image`, "Container is missing image.");
    } else if (!c.image.includes(":") && !c.image.includes("@")) {
      pushIssue(
        issues,
        "warning",
        "container-image-no-tag",
        `${base}.image`,
        `Image "${c.image}" has no tag or digest; defaults to :latest.`,
      );
    }
    if (!isRecord(c.resources)) {
      pushIssue(
        issues,
        "warning",
        "container-no-resources",
        `${base}.resources`,
        "Container has no resources block; limits/requests recommended.",
      );
    }
  });
}

export function validateManifests(input: string): ValidateResult {
  const emptySummary: Summary = { documents: 0, errors: 0, warnings: 0, parseErrors: 0 };

  if (typeof input !== "string" || input.trim().length === 0) {
    return { docs: [], summary: emptySummary, parseError: null };
  }

  if (new TextEncoder().encode(input).length > MAX_INPUT_BYTES) {
    return {
      docs: [],
      summary: emptySummary,
      parseError: `Input exceeds ${MAX_INPUT_BYTES} bytes. Reduce size and try again.`,
    };
  }

  let parsed: Document[];
  try {
    parsed = parseAllDocuments(input, { prettyErrors: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to parse YAML.";
    return { docs: [], summary: emptySummary, parseError: message };
  }

  const docs: DocResult[] = [];
  const seen = new Map<string, number>();

  parsed.forEach((doc, i) => {
    const issues: Issue[] = [];

    const err = doc.errors && doc.errors[0];
    if (err) {
      pushIssue(issues, "error", "yaml-parse-error", "", err.message);
      docs.push({
        index: i,
        apiVersion: null,
        kind: null,
        name: null,
        namespace: null,
        status: "error",
        issues,
      });
      return;
    }

    const value: unknown = doc.toJS({ maxAliasCount: 100 });

    if (value === null || value === undefined) {
      docs.push({
        index: i,
        apiVersion: null,
        kind: null,
        name: null,
        namespace: null,
        status: "valid",
        issues,
      });
      return;
    }

    if (!isRecord(value)) {
      pushIssue(
        issues,
        "error",
        "document-not-mapping",
        "",
        "Document is not a mapping (object). Kubernetes manifests must be mappings.",
      );
      docs.push({
        index: i,
        apiVersion: null,
        kind: null,
        name: null,
        namespace: null,
        status: "error",
        issues,
      });
      return;
    }

    const meta = validateDocObject(i, value, issues);

    if (meta.kind !== null && meta.name !== null) {
      const key = `${meta.kind}/${meta.namespace ?? ""}/${meta.name}`;
      if (seen.has(key)) {
        pushIssue(
          issues,
          "warning",
          "duplicate-document",
          "metadata.name",
          `Duplicate of document #${seen.get(key)! + 1} (same kind/namespace/name).`,
        );
      } else {
        seen.set(key, i);
      }
    }

    const status: DocResult["status"] = issues.some((x) => x.severity === "error")
      ? "error"
      : issues.some((x) => x.severity === "warning")
        ? "warning"
        : "valid";

    docs.push({
      index: i,
      apiVersion: meta.apiVersion,
      kind: meta.kind,
      name: meta.name,
      namespace: meta.namespace,
      status,
      issues,
    });
  });

  const summary: Summary = {
    documents: docs.length,
    errors: docs.reduce((acc, d) => acc + d.issues.filter((x) => x.severity === "error").length, 0),
    warnings: docs.reduce((acc, d) => acc + d.issues.filter((x) => x.severity === "warning").length, 0),
    parseErrors: docs.filter((d) => d.issues.some((x) => x.code === "yaml-parse-error")).length,
  };

  return { docs, summary, parseError: null };
}