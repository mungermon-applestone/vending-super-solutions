/**
 * Converts a handoff article's Markdown into the Contentful rich text shape the
 * knowledge base already renders (headings, paragraphs, lists, embedded images).
 * Anything it cannot represent faithfully throws, so content is never dropped silently.
 */

type RichNode = Record<string, any>;

export interface MarkdownImage {
  alt: string;
  /** Path as written in the Markdown, relative to the article file. */
  src: string;
}

export function stripFrontMatter(markdown: string): string {
  const text = markdown.replace(/\r\n/g, '\n');
  if (!text.startsWith('---\n')) return text;
  const end = text.indexOf('\n---', 4);
  if (end === -1) return text;
  return text.slice(text.indexOf('\n', end + 1) + 1);
}

/** Resolves an image path written relative to the article into a package path. */
export function resolvePackagePath(articlePath: string, relative: string): string {
  const parts = articlePath.split('/').slice(0, -1);
  for (const segment of relative.split('/')) {
    if (segment === '..') parts.pop();
    else if (segment !== '.' && segment !== '') parts.push(segment);
  }
  return parts.join('/');
}

const IMAGE_LINE = /^!\[([^\]]*)\]\(([^)\s]+)\)\s*$/;

export function listMarkdownImages(markdown: string): MarkdownImage[] {
  return stripFrontMatter(markdown)
    .split('\n')
    .map((line) => line.trim().match(IMAGE_LINE))
    .filter((match): match is RegExpMatchArray => match !== null)
    .map((match) => ({ alt: match[1], src: match[2] }));
}

const text = (value: string, marks: string[] = []): RichNode => ({
  nodeType: 'text',
  value,
  marks: marks.map((type) => ({ type })),
  data: {},
});

const INLINE = /\*\*([^*]+)\*\*|\*([^*]+)\*|`([^`]+)`|\[([^\]]+)\]\(([^)\s]+)\)/g;

function inline(source: string): RichNode[] {
  if (/!\[[^\]]*\]\(/.test(source)) {
    throw new Error(`Unsupported Markdown: an image must be on its own line ("${source}")`);
  }
  const nodes: RichNode[] = [];
  let last = 0;
  for (const match of source.matchAll(INLINE)) {
    const index = match.index ?? 0;
    if (index > last) nodes.push(text(source.slice(last, index)));
    if (match[1] !== undefined) nodes.push(text(match[1], ['bold']));
    else if (match[2] !== undefined) nodes.push(text(match[2], ['italic']));
    else if (match[3] !== undefined) nodes.push(text(match[3], ['code']));
    else nodes.push({ nodeType: 'hyperlink', data: { uri: match[5] }, content: [text(match[4])] });
    last = index + match[0].length;
  }
  if (last < source.length) nodes.push(text(source.slice(last)));
  return nodes.length ? nodes : [text('')];
}

const paragraph = (source: string): RichNode => ({
  nodeType: 'paragraph',
  data: {},
  content: inline(source),
});

export function markdownToRichText(
  markdown: string,
  options: { title: string; assetIdFor: (image: MarkdownImage) => string },
): RichNode {
  const lines = stripFrontMatter(markdown).split('\n');
  const content: RichNode[] = [];
  let pending: string[] = [];

  const flush = () => {
    if (pending.length) content.push(paragraph(pending.join(' ')));
    pending = [];
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) {
      flush();
      continue;
    }

    const heading = line.match(/^(#{1,6})\s+(.*)$/);
    if (heading) {
      flush();
      const level = heading[1].length;
      // The page shows the article title itself, so the repeated top heading is not stored.
      if (level === 1 && content.length === 0 && heading[2].trim() === options.title.trim()) continue;
      content.push({ nodeType: `heading-${level}`, data: {}, content: inline(heading[2]) });
      continue;
    }

    const image = line.match(IMAGE_LINE);
    if (image) {
      flush();
      const id = options.assetIdFor({ alt: image[1], src: image[2] });
      content.push({
        nodeType: 'embedded-asset-block',
        data: { target: { sys: { id, type: 'Link', linkType: 'Asset' } } },
        content: [],
      });
      continue;
    }

    const bullet = /^[-*]\s+(.*)$/;
    const numbered = /^\d+\.\s+(.*)$/;
    const listPattern = bullet.test(line) ? bullet : numbered.test(line) ? numbered : null;
    if (listPattern) {
      flush();
      const items: RichNode[] = [];
      while (i < lines.length && listPattern.test(lines[i].trim())) {
        const item = lines[i].trim().match(listPattern)![1];
        items.push({ nodeType: 'list-item', data: {}, content: [paragraph(item)] });
        i++;
      }
      i--;
      content.push({
        nodeType: listPattern === bullet ? 'unordered-list' : 'ordered-list',
        data: {},
        content: items,
      });
      continue;
    }

    if (/^---+$/.test(line)) {
      flush();
      content.push({ nodeType: 'hr', data: {}, content: [] });
      continue;
    }

    if (/^(\||>|```|<)/.test(line)) {
      throw new Error(`Unsupported Markdown on line ${i + 1}: "${line}"`);
    }

    pending.push(line);
  }
  flush();

  return { nodeType: 'document', data: {}, content };
}
