import type { ComponentType } from "react";

export type ToolModuleLoader = () => Promise<{ default: ComponentType }>;

export const toolLoaders: Record<string, ToolModuleLoader> = {
  "json-yaml-converter": () => import("./json-yaml-converter/index"),
  "graphql-persisted-query-hash": () => import("./graphql-persisted-query-hash/index"),
  "otel-trace-context-propagator": () =>  import("./otel-trace-context-propagator/index"),
  "ebpf-tracepoint-syntax-helper": () => import("./ebpf-tracepoint-syntax-helper/index"),
  "pci-dss-compliance-gap-analyzer": () => import("./pci-dss-compliance-gap-analyzer/index"),
  "wasm-memory-layout-visualizer": () => import("./wasm-memory-layout-visualizer/index"),
  "temporal-workflow-payload-viewer": () => import("./temporal-workflow-payload-viewer/index"),
  "iso27001-control-mapping-checker": () => import("./iso27001-control-mapping-checker/index"),
  "azure-rbac-role-permission-matrix": () => import("./azure-rbac-role-permission-matrix/index"),
  "nats-subject-permission-tester": () => import("./nats-subject-permission-tester/index"),
  "wasm-module-inspector-browser": () => import("./wasm-module-inspector-browser/index"),
  "ebpf-map-structure-generator": () => import("./ebpf-map-structure-generator/index"),
  "flatbuffers-schema-to-json": () => import("./flatbuffers-schema-to-json/index"),
  "soc2-trust-services-audit-checklist": () => import("./soc2-trust-services-audit-checklist/index"),
  "bazel-buildfile-linter-formatter": () => import("./bazel-buildfile-linter-formatter/index"),
  "nutanix-ahv-cluster-calculator": () => import("./nutanix-ahv-cluster-calculator/index"),
  "gcp-iam-policy-auditor-browser": () => import("./gcp-iam-policy-auditor-browser/index"),
  "github-actions-workflow-visualizer": () => import("./github-actions-workflow-visualizer/index"),
  "kubernetes-manifest-yaml-validator": () => import("./kubernetes-manifest-yaml-validator/index"),
  "mongodb-query-playground-browser": () => import("./mongodb-query-playground-browser/index"),
  "servicenow-query-builder-ui": () => import("./servicenow-query-builder-ui/index"),
  "prisma-schema-visualizer-erd": () => import("./prisma-schema-visualizer-erd/index"),
  "terraform-hcl-to-json-converter": () => import("./terraform-hcl-to-json-converter/index"),
  "vlan-subnet-allocation-planner": () => import("./vlan-subnet-allocation-planner/index"),
  "promtail-config-yaml-validator": () => import("./promtail-config-yaml-validator/index"),
  "sql-to-nosql-query-translator": () => import("./sql-to-nosql-query-translator/index"),
};