import { describe, expect, it } from "vitest";
import { parseSchema } from "../parse-schema";

const SCHEMA = [
  "datasource db {",
  '  provider = "postgresql"',
  '  url      = env("DATABASE_URL")',
  "}",
  "",
  "generator client {",
  '  provider = "prisma-client-js"',
  "}",
  "",
  "enum Role {",
  "  USER",
  "  ADMIN",
  "}",
  "",
  "model User {",
  "  id    Int    @id @default(autoincrement())",
  "  email String @unique",
  "  name  String?",
  "  role  Role   @default(USER)",
  "  posts Post[]",
  '  @@map("users")',
  "}",
  "",
  "model Post {",
  "  id       Int  @id @default(autoincrement())",
  "  title    String",
  "  authorId Int",
  "  author   User @relation(fields: [authorId], references: [id])",
  "}",
].join("\n");

describe("parseSchema", () => {
  it("returns error for empty input", () => {
    const r = parseSchema("   ");
    expect(r.ok).toBe(false);
    expect(r.error?.message).toContain("empty");
  });

  it("returns error when no blocks found", () => {
    const r = parseSchema("just some text");
    expect(r.ok).toBe(false);
  });

  it("parses datasource, generator, enums and models", () => {
    const r = parseSchema(SCHEMA);
    expect(r.ok).toBe(true);
    expect(r.datasources).toHaveLength(1);
    expect(r.datasources[0]?.provider).toBe("postgresql");
    expect(r.generators).toHaveLength(1);
    expect(r.enums).toHaveLength(1);
    expect(r.enums[0]?.values).toEqual(["USER", "ADMIN"]);
    expect(r.models.map((m) => m.name)).toEqual(["User", "Post"]);
  });

  it("extracts field attributes", () => {
    const r = parseSchema(SCHEMA);
    const user = r.models.find((m) => m.name === "User");
    expect(user).toBeDefined();
    if (!user) return;
    const id = user.fields.find((f) => f.name === "id");
    expect(id?.isId).toBe(true);
    const email = user.fields.find((f) => f.name === "email");
    expect(email?.isUnique).toBe(true);
    const name = user.fields.find((f) => f.name === "name");
    expect(name?.isOptional).toBe(true);
  });

  it("detects relations and FK fields", () => {
    const r = parseSchema(SCHEMA);
    const post = r.models.find((m) => m.name === "Post");
    const author = post?.fields.find((f) => f.name === "author");
    expect(author?.relationFields).toEqual(["authorId"]);
    expect(author?.relationReferences).toEqual(["id"]);
    const rel = r.relations.find(
      (x) => x.fromModel === "Post" && x.toModel === "User"
    );
    expect(rel).toBeDefined();
    expect(rel?.label).toBe("author");
  });

  it("detects @@map db name", () => {
    const r = parseSchema(SCHEMA);
    const user = r.models.find((m) => m.name === "User");
    expect(user?.dbName).toBe("users");
  });

  it("flags missing @id", () => {
    const r = parseSchema("model A {\n  name String\n}");
    expect(r.diagnostics.some((d) => d.code === "MISSING_ID")).toBe(true);
  });

  it("flags unknown types", () => {
    const r = parseSchema("model A {\n  id Int @id\n  x  Foo\n}");
    expect(r.diagnostics.some((d) => d.code === "UNKNOWN_TYPE")).toBe(true);
  });

  it("flags duplicate fields", () => {
    const r = parseSchema("model A {\n  id Int @id\n  id Int\n}");
    expect(r.diagnostics.some((d) => d.code === "DUPLICATE_FIELD")).toBe(true);
  });

  it("detects self relations", () => {
    const r = parseSchema(
      [
        "model Node {",
        "  id     Int    @id",
        "  parentId Int?",
        "  parent Node?  @relation(fields: [parentId], references: [id])",
        "}",
      ].join("\n")
    );
    const self = r.relations.find((x) => x.isSelf);
    expect(self).toBeDefined();
  });

  it("strips line comments", () => {
    const r = parseSchema("// header\nmodel A {\n  id Int @id // pk\n}");
    expect(r.ok).toBe(true);
    expect(r.models[0]?.fields).toHaveLength(1);
  });
});