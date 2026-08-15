import { mkdtemp, mkdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  SkillDefinitionError,
  SkillFileLoader,
  SkillPathError,
  parseSkillMarkdown,
} from "@1122/skills";
import { afterEach, describe, expect, it } from "vitest";

const validSkill = `# Research

## Metadata
slug: research
name: Research
version: 1
description: Verify relevant information.

## Purpose
Produce verified findings.

## Inputs
- An objective

## Outputs
- A sourced brief

## Constraints
- Do not fabricate facts

## Allowed tools
- browser
- search

## Validation
- Every claim has a source

## Failure handling
- Report evidence gaps
`;

const temporaryRoots: string[] = [];

afterEach(async () => {
  await Promise.all(
    temporaryRoots
      .splice(0)
      .map((path) => rm(path, { recursive: true, force: true })),
  );
});

describe("SkillFileLoader", () => {
  it("parses the complete typed skill contract", () => {
    expect(parseSkillMarkdown(validSkill)).toEqual({
      slug: "research",
      name: "Research",
      version: 1,
      description: "Verify relevant information.",
      purpose: "Produce verified findings.",
      inputs: ["An objective"],
      outputs: ["A sourced brief"],
      constraints: ["Do not fabricate facts"],
      allowedTools: ["browser", "search"],
      validation: ["Every claim has a source"],
      failureHandling: ["Report evidence gaps"],
    });
  });

  it("rejects incomplete and malformed definitions", () => {
    expect(() => parseSkillMarkdown("# Empty")).toThrowError(
      SkillDefinitionError,
    );
    expect(() =>
      parseSkillMarkdown(validSkill.replace("- browser", "- ../../shell")),
    ).toThrowError(/Allowed tool identifier is invalid/);
    expect(() =>
      parseSkillMarkdown(validSkill.replace("version: 1", "version: latest")),
    ).toThrowError(/positive integer/);
  });

  it("loads, normalizes, hashes, and freezes an in-root SKILL.md", async () => {
    const root = await mkdtemp(join(tmpdir(), "workforce-skills-"));
    temporaryRoots.push(root);
    await mkdir(join(root, "research"));
    await writeFile(join(root, "research", "SKILL.md"), validSkill, "utf8");

    const loaded = await new SkillFileLoader(root).load(
      "research/../research/SKILL.md",
    );
    expect(loaded.definitionPath).toBe("research/SKILL.md");
    expect(loaded.contentHash).toMatch(/^[a-f0-9]{64}$/);
    expect(loaded.definition.slug).toBe("research");
    expect(Object.isFrozen(loaded.definition)).toBe(true);
  });

  it("rejects traversal, absolute paths, wrong filenames, and escaping symlinks", async () => {
    const parent = await mkdtemp(join(tmpdir(), "workforce-skills-"));
    temporaryRoots.push(parent);
    const root = join(parent, "root");
    const outside = join(parent, "outside");
    await mkdir(root);
    await mkdir(outside);
    await writeFile(join(outside, "SKILL.md"), validSkill, "utf8");
    await symlink(outside, join(root, "escape"));
    const loader = new SkillFileLoader(root);

    await expect(loader.load("../outside/SKILL.md")).rejects.toBeInstanceOf(
      SkillPathError,
    );
    await expect(loader.load(join(outside, "SKILL.md"))).rejects.toBeInstanceOf(
      SkillPathError,
    );
    await expect(loader.load("escape/SKILL.md")).rejects.toBeInstanceOf(
      SkillPathError,
    );
    await expect(loader.load("README.md")).rejects.toBeInstanceOf(
      SkillPathError,
    );
  });
});
