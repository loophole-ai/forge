#!/usr/bin/env bun
// Extracts the `## v<version>` section of CHANGELOG.md from the loophole-app checkout.
// Shared by release.ts (GitHub release notes) and the cli-builder workflow (OPENCODE_RELEASE_NOTES for the build).
//
// Usage:
//   bun scripts/changelog-section.ts [--github-env] [--check] [--strict]
//     --github-env  write OPENCODE_RELEASE_NOTES (and OPENCODE_EMBED_HIGHLIGHTS=1) to $GITHUB_ENV
//     --check       parse the Highlights with the app's own parser and print a clear warning when none are found
//     --strict      with --check: fail (exit 1) when the section or its highlights are missing
// Environment: APP_DIR (loophole-app checkout), LOOPHOLE_VERSION.
import { appendFileSync } from "node:fs"
import path from "node:path"

/**
 * Returns the body of the `## v<version>` section (heading matched like `## v1.2.4`, `## [1.2.4]` or `## 1.2.4 - date`),
 * or undefined when there is no CHANGELOG.md, no such section, or the section is empty.
 */
export async function changelogSection(app: string | undefined, version: string): Promise<string | undefined> {
  if (!app) return undefined
  const file = Bun.file(path.join(app, "CHANGELOG.md"))
  if (!(await file.exists())) return undefined
  const text = (await file.text()).replace(/^\uFEFF/, "").replace(/\r\n/g, "\n")
  const heading = new RegExp(`^##\\s*\\[?v?${version.replace(/\./g, "\\.")}\\]?[^\\n]*$`, "m")
  const match = heading.exec(text)
  if (!match) return undefined
  const rest = text.slice(match.index + match[0].length)
  const end = /^##\s/m.exec(rest)
  const section = (end ? rest.slice(0, end.index) : rest).trim()
  return section || undefined
}

if (import.meta.main) {
  const app = process.env.APP_DIR
  const version = process.env.LOOPHOLE_VERSION ?? ""
  const strict = process.argv.includes("--strict")
  if (!app) throw new Error("APP_DIR is required")
  if (!version) throw new Error("LOOPHOLE_VERSION is required")

  const fail = (message: string) => {
    console.log(`::${strict ? "error" : "warning"}::${message}`)
    if (strict) process.exit(1)
  }

  const section = await changelogSection(app, version)
  if (!section) {
    fail(`CHANGELOG.md in the app has no "## v${version}" section, so this build has no release highlights and the GitHub release notes will be generic. Add the section to loophole-app (branch code) before running cli-builder.`)
  } else {
    console.log(`found the v${version} section in CHANGELOG.md (${section.split("\n").length} lines)`)
    if (process.argv.includes("--github-env") && process.env.GITHUB_ENV) {
      const delimiter = `NOTES_${crypto.randomUUID()}`
      appendFileSync(process.env.GITHUB_ENV, `OPENCODE_RELEASE_NOTES<<${delimiter}\n${section}\n${delimiter}\nOPENCODE_EMBED_HIGHLIGHTS=1\n`)
    }
    if (process.argv.includes("--check")) {
      // Use the app's own parser, so the check always matches what the build will embed.
      const parser: { parse: (notes: string) => { items: { title: string }[]; problems: string[] } } = await import(
        path.join(app, "packages", "script", "src", "highlights.ts")
      )
      const result = parser.parse(section)
      for (const problem of result.problems) console.log(`::warning::release highlights: ${problem}`)
      if (!result.items.length) {
        fail(`Zero highlights were parsed from the v${version} section. Use "### Highlights" with bullets like "- **Title**: One or two sentences."`)
      } else {
        console.log(`parsed ${result.items.length} highlights: ${result.items.map((item) => item.title).join(" | ")}`)
      }
    }
  }
}
