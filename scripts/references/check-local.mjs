import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import GithubSlugger from "github-slugger";
import { remark } from "remark";

const IGNORED_DIRECTORY_NAMES = new Set([
  ".cache",
  ".git",
  ".pnpm-store",
  "coverage",
  "dist",
  "node_modules",
]);
const EXTERNAL_URL = /^[A-Za-z][A-Za-z0-9+.-]*:/;
const MARKDOWN_EXTENSIONS = new Set([".md", ".markdown"]);
const parser = remark();

async function discoverMarkdownFiles(directory) {
  const files = [];
  const entries = (await readdir(directory, { withFileTypes: true })).sort(
    (left, right) =>
      left.name < right.name ? -1 : left.name > right.name ? 1 : 0,
  );

  for (const entry of entries) {
    if (entry.isDirectory() && IGNORED_DIRECTORY_NAMES.has(entry.name)) {
      continue;
    }

    const absolutePath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await discoverMarkdownFiles(absolutePath)));
    } else if (
      entry.isFile() &&
      MARKDOWN_EXTENSIONS.has(path.extname(entry.name).toLowerCase())
    ) {
      files.push(absolutePath);
    }
  }

  return files;
}

function toPosix(relativePath) {
  return relativePath.split(path.sep).join("/");
}

function visitLinks(node, callback) {
  if (node && typeof node === "object") {
    if (
      node.type === "definition" ||
      node.type === "link" ||
      node.type === "image"
    ) {
      callback(node);
    }

    for (const value of Object.values(node)) {
      if (Array.isArray(value)) {
        for (const child of value) {
          visitLinks(child, callback);
        }
      } else if (value && typeof value === "object") {
        visitLinks(value, callback);
      }
    }
  }
}

function visitHeadings(node, callback) {
  if (node && typeof node === "object") {
    if (node.type === "heading") {
      callback(node);
    }

    for (const value of Object.values(node)) {
      if (Array.isArray(value)) {
        for (const child of value) {
          visitHeadings(child, callback);
        }
      } else if (value && typeof value === "object") {
        visitHeadings(value, callback);
      }
    }
  }
}

function headingText(node) {
  if (typeof node.value === "string") {
    return node.value;
  }
  if (typeof node.alt === "string") {
    return node.alt;
  }
  if (Array.isArray(node.children)) {
    return node.children.map(headingText).join("");
  }
  return "";
}

function headingAnchors(tree) {
  const slugger = new GithubSlugger();
  const anchors = new Set();

  visitHeadings(tree, (heading) => {
    anchors.add(slugger.slug(headingText(heading)));
  });

  return anchors;
}

function isExternalReference(value) {
  return value.startsWith("//") || EXTERNAL_URL.test(value);
}

function decodeReferencePart(value) {
  try {
    return { ok: true, value: decodeURIComponent(value) };
  } catch {
    return { ok: false };
  }
}

async function resolveExactCase(root, absoluteTarget) {
  const relativeTarget = path.relative(root, absoluteTarget);

  if (
    relativeTarget === ".." ||
    relativeTarget.startsWith(`..${path.sep}`) ||
    path.isAbsolute(relativeTarget)
  ) {
    return { status: "outside" };
  }
  if (relativeTarget === "") {
    return { status: "ok", absolutePath: root, isDirectory: true };
  }

  const segments = relativeTarget.split(path.sep).filter(Boolean);
  let current = root;
  const actualSegments = [];
  let caseMismatch = false;

  for (const [index, segment] of segments.entries()) {
    let entries;
    try {
      entries = await readdir(current, { withFileTypes: true });
    } catch (error) {
      if (error.code === "ENOENT" || error.code === "ENOTDIR") {
        return { status: "missing" };
      }
      throw error;
    }
    entries.sort((left, right) =>
      left.name < right.name ? -1 : left.name > right.name ? 1 : 0,
    );

    let matched = entries.find((entry) => entry.name === segment);
    if (!matched) {
      matched = entries.find(
        (entry) => entry.name.toLowerCase() === segment.toLowerCase(),
      );
      if (!matched) {
        return { status: "missing" };
      }
      caseMismatch = true;
    }

    actualSegments.push(matched.name);
    current = path.join(current, matched.name);
    let metadata;
    try {
      metadata = await stat(current);
    } catch (error) {
      if (error.code === "ENOENT" || error.code === "ENOTDIR") {
        return { status: "missing" };
      }
      throw error;
    }
    if (index < segments.length - 1 && !metadata.isDirectory()) {
      return { status: "missing" };
    }
    if (index === segments.length - 1) {
      if (caseMismatch) {
        return {
          status: "case-mismatch",
          requested: toPosix(relativeTarget),
          actual: toPosix(path.join(...actualSegments)),
        };
      }
      return {
        status: "ok",
        absolutePath: current,
        isDirectory: metadata.isDirectory(),
      };
    }
  }

  return { status: "missing" };
}

async function checkReference(root, sourceFile, node, documents, errors) {
  const reference = node.url;
  if (!reference || isExternalReference(reference)) {
    return;
  }

  const hashIndex = reference.indexOf("#");
  const beforeHash =
    hashIndex === -1 ? reference : reference.slice(0, hashIndex);
  const queryIndex = beforeHash.indexOf("?");
  const rawPath =
    queryIndex === -1 ? beforeHash : beforeHash.slice(0, queryIndex);
  const rawFragment = hashIndex === -1 ? "" : reference.slice(hashIndex + 1);
  const decodedPath = decodeReferencePart(rawPath);
  const source = toPosix(path.relative(root, sourceFile));
  const location = `${source}:${node.position?.start.line ?? 1}:${node.position?.start.column ?? 1}`;

  if (!decodedPath.ok) {
    errors.push(
      `${location}: reference "${reference}" has invalid URL encoding.`,
    );
    return;
  }

  const absoluteTarget = decodedPath.value
    ? decodedPath.value.startsWith("/")
      ? path.resolve(root, decodedPath.value.slice(1))
      : path.resolve(path.dirname(sourceFile), decodedPath.value)
    : sourceFile;
  const resolvedTarget = await resolveExactCase(root, absoluteTarget);

  if (resolvedTarget.status === "case-mismatch") {
    errors.push(
      `${location}: reference "${reference}" has a case mismatch; requested "${resolvedTarget.requested}", actual path is "${resolvedTarget.actual}".`,
    );
    return;
  }
  if (resolvedTarget.status === "outside") {
    errors.push(
      `${location}: reference "${reference}" resolves outside the repository root.`,
    );
    return;
  }
  if (resolvedTarget.status === "missing") {
    const displayTarget =
      toPosix(path.relative(root, absoluteTarget)) || decodedPath.value;
    errors.push(
      `${location}: reference "${reference}" -> "${displayTarget}" was not found.`,
    );
    return;
  }

  const targetPath = resolvedTarget.absolutePath;
  if (decodedPath.value.endsWith("/") && !resolvedTarget.isDirectory) {
    errors.push(
      `${location}: reference "${reference}" expects a directory, but "${toPosix(path.relative(root, targetPath))}" is not a directory.`,
    );
    return;
  }

  if (
    rawFragment &&
    MARKDOWN_EXTENSIONS.has(path.extname(targetPath).toLowerCase())
  ) {
    const decodedFragment = decodeReferencePart(rawFragment);
    if (!decodedFragment.ok) {
      errors.push(
        `${location}: reference "${reference}" has invalid URL encoding in its heading anchor.`,
      );
      return;
    }

    const targetDocument = documents.get(targetPath);
    if (!targetDocument?.anchors.has(decodedFragment.value)) {
      errors.push(
        `${location}: reference "${reference}" points to a missing heading anchor "${decodedFragment.value}".`,
      );
    }
  }
}

const root = path.resolve(process.argv[2] ?? process.cwd());
const markdownFiles = (await discoverMarkdownFiles(root)).sort();
const documents = new Map();
const errors = [];

for (const sourceFile of markdownFiles) {
  const tree = parser.parse(await readFile(sourceFile, "utf8"));
  documents.set(sourceFile, { anchors: headingAnchors(tree), tree });
}

let referenceCount = 0;
for (const sourceFile of markdownFiles) {
  const { tree } = documents.get(sourceFile);
  const references = [];
  visitLinks(tree, (node) => {
    references.push(node);
  });

  for (const node of references) {
    if (node.url && !isExternalReference(node.url)) {
      referenceCount += 1;
      await checkReference(root, sourceFile, node, documents, errors);
    }
  }
}

if (errors.length > 0) {
  console.error(errors.join("\n"));
  console.error(`Reference check failed with ${errors.length} error(s).`);
  process.exit(1);
}

console.log(
  `Checked ${markdownFiles.length} Markdown files and ${referenceCount} local reference(s); no broken references.`,
);
