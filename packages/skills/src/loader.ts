import { createHash } from "node:crypto";
import { open, realpath } from "node:fs/promises";
import { basename, isAbsolute, relative, resolve, sep } from "node:path";

import type { SkillDefinition } from "@1122/worker-protocol";

import { SkillDefinitionError, SkillPathError } from "./errors.js";

const MAX_SKILL_BYTES = 256 * 1024;
const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const TOOL_PATTERN = /^[a-z][a-z0-9]*(?:[-_.][a-z0-9]+)*$/;
const REQUIRED_SECTIONS = [
  "metadata",
  "purpose",
  "inputs",
  "outputs",
  "constraints",
  "allowed tools",
  "validation",
  "failure handling",
] as const;

export interface LoadedSkillFile {
  readonly definitionPath: string;
  readonly contentHash: string;
  readonly definition: SkillDefinition;
}

function sectionMap(source: string): ReadonlyMap<string, readonly string[]> {
  const sections = new Map<string, string[]>();
  let current: string | undefined;
  for (const rawLine of source.replaceAll("\r\n", "\n").split("\n")) {
    const heading = /^##\s+(.+?)\s*$/.exec(rawLine);
    if (heading) {
      const name = heading[1]?.trim().toLowerCase();
      if (!name) continue;
      if (sections.has(name))
        throw new SkillDefinitionError(`Duplicate section: ${name}`);
      current = name;
      sections.set(name, []);
      continue;
    }
    if (current) sections.get(current)?.push(rawLine);
  }
  for (const required of REQUIRED_SECTIONS)
    if (!sections.has(required))
      throw new SkillDefinitionError(`Missing section: ${required}`);
  return sections;
}

function metadata(lines: readonly string[]): ReadonlyMap<string, string> {
  const result = new Map<string, string>();
  for (const line of lines) {
    if (!line.trim()) continue;
    const match = /^([a-z-]+):\s*(.+?)\s*$/.exec(line);
    if (!match?.[1] || !match[2])
      throw new SkillDefinitionError("Metadata must use key: value lines");
    if (result.has(match[1]))
      throw new SkillDefinitionError(`Duplicate metadata key: ${match[1]}`);
    result.set(match[1], match[2]);
  }
  return result;
}

function requiredMetadata(
  values: ReadonlyMap<string, string>,
  key: string,
): string {
  const value = values.get(key)?.trim();
  if (!value) throw new SkillDefinitionError(`Missing metadata: ${key}`);
  return value;
}

function prose(lines: readonly string[], section: string): string {
  const value = lines.join("\n").trim();
  if (!value) throw new SkillDefinitionError(`Section ${section} is empty`);
  if (value.length > 8_000)
    throw new SkillDefinitionError(`Section ${section} is too long`);
  return value;
}

function list(lines: readonly string[], section: string): readonly string[] {
  const values = lines
    .filter((line) => line.trim())
    .map((line) => {
      const match = /^\s*-\s+(.+?)\s*$/.exec(line);
      if (!match?.[1])
        throw new SkillDefinitionError(
          `Section ${section} must contain only bullet items`,
        );
      return match[1];
    });
  if (values.length === 0)
    throw new SkillDefinitionError(`Section ${section} is empty`);
  if (values.length > 100)
    throw new SkillDefinitionError(`Section ${section} has too many items`);
  if (values.some((value) => value.length > 1_000))
    throw new SkillDefinitionError(`Section ${section} has an oversized item`);
  return Object.freeze(values);
}

export function parseSkillMarkdown(source: string): SkillDefinition {
  const sections = sectionMap(source);
  const values = metadata(sections.get("metadata") ?? []);
  const slug = requiredMetadata(values, "slug");
  const name = requiredMetadata(values, "name");
  const description = requiredMetadata(values, "description");
  const versionText = requiredMetadata(values, "version");
  if (!SLUG_PATTERN.test(slug) || slug.length > 63)
    throw new SkillDefinitionError("Skill slug is invalid");
  if (name.length > 200 || description.length > 4_000)
    throw new SkillDefinitionError("Skill metadata is too long");
  if (!/^\d+$/.test(versionText))
    throw new SkillDefinitionError("Skill version must be a positive integer");
  const version = Number(versionText);
  if (!Number.isSafeInteger(version) || version < 1)
    throw new SkillDefinitionError("Skill version must be a positive integer");

  const allowedTools = list(
    sections.get("allowed tools") ?? [],
    "allowed tools",
  );
  if (allowedTools.some((tool) => !TOOL_PATTERN.test(tool)))
    throw new SkillDefinitionError("Allowed tool identifier is invalid");

  return Object.freeze({
    slug,
    name,
    version,
    description,
    purpose: prose(sections.get("purpose") ?? [], "purpose"),
    inputs: list(sections.get("inputs") ?? [], "inputs"),
    outputs: list(sections.get("outputs") ?? [], "outputs"),
    constraints: list(sections.get("constraints") ?? [], "constraints"),
    allowedTools,
    validation: list(sections.get("validation") ?? [], "validation"),
    failureHandling: list(
      sections.get("failure handling") ?? [],
      "failure handling",
    ),
  });
}

export class SkillFileLoader {
  constructor(private readonly rootPath: string) {}

  async load(definitionPath: string): Promise<LoadedSkillFile> {
    if (
      !definitionPath ||
      definitionPath.includes("\0") ||
      isAbsolute(definitionPath) ||
      basename(definitionPath) !== "SKILL.md"
    )
      throw new SkillPathError();

    let root: string;
    let file: string;
    try {
      root = await realpath(this.rootPath);
      const candidate = resolve(root, definitionPath);
      if (candidate !== root && !candidate.startsWith(`${root}${sep}`))
        throw new SkillPathError();
      file = await realpath(candidate);
    } catch (error) {
      if (error instanceof SkillPathError) throw error;
      throw new SkillPathError();
    }
    if (!file.startsWith(`${root}${sep}`) || basename(file) !== "SKILL.md")
      throw new SkillPathError();

    let handle: Awaited<ReturnType<typeof open>> | undefined;
    let source: string;
    try {
      handle = await open(file, "r");
      const details = await handle.stat();
      if (!details.isFile() || details.size > MAX_SKILL_BYTES)
        throw new SkillPathError();
      source = await handle.readFile("utf8");
      if (Buffer.byteLength(source, "utf8") > MAX_SKILL_BYTES)
        throw new SkillPathError();
    } catch (error) {
      if (error instanceof SkillPathError) throw error;
      throw new SkillPathError();
    } finally {
      await handle?.close();
    }
    const normalizedPath = relative(root, file).split(sep).join("/");
    return Object.freeze({
      definitionPath: normalizedPath,
      contentHash: createHash("sha256").update(source).digest("hex"),
      definition: parseSkillMarkdown(source),
    });
  }
}
