import { access } from "node:fs/promises";
import path from "node:path";

export function fencedCodeBlocks(markdown, language) {
  const blocks = [];

  for (const match of markdown.matchAll(/^```([^\n]*)\n([\s\S]*?)^```$/gm)) {
    if (language === undefined || match[1] === language) {
      blocks.push(match[2]);
    }
  }

  return blocks;
}

export function inlineCodeTokens(markdown) {
  return [...markdown.matchAll(/`([^`\n]+)`/g)].map((match) => match[1]);
}

export function markdownLinkTargets(markdown) {
  return [...markdown.matchAll(/!?\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)]
    .map((match) => match[1])
    .filter((target) => !/^[a-z][a-z0-9+.-]*:/i.test(target))
    .filter((target) => !target.startsWith("#"));
}

export async function assertLocalLinksResolve(documentPath, markdown) {
  for (const target of markdownLinkTargets(markdown)) {
    const relativePath = decodeURIComponent(target.split(/[?#]/, 1)[0]);
    await access(path.resolve(path.dirname(documentPath), relativePath));
  }
}
