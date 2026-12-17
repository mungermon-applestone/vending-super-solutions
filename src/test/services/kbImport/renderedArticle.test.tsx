import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { markdownToRichText } from '@/services/cms/kbImport';
import { renderRichText } from '@/utils/contentful/richTextRenderer';

const MARKDOWN = `# Searching lists

## Filter

1. Select **Filters**.
2. Select **Apply**.

![Orders list with filters](../assets/list.png)

- Orders: \`/supervisor/orders\`
`;

describe('imported article on the knowledge base page', () => {
  it('shows headings, steps, bold text and the screenshot with its alternative text', () => {
    const doc = markdownToRichText(MARKDOWN, { title: 'Searching lists', assetIdFor: () => 'asset-1' });
    // Contentful's client resolves the linked image in place, as below.
    doc.content.find((node: any) => node.nodeType === 'embedded-asset-block').data.target = {
      sys: { id: 'asset-1' },
      fields: { title: 'Orders list with filters', file: { url: '//images.ctfassets.net/x/asset-1/y/list.png', contentType: 'image/png' } },
    };

    render(<div>{renderRichText(doc, { includedAssets: [] })}</div>);

    expect(screen.queryByRole('heading', { name: 'Searching lists' })).toBeNull();
    expect(screen.getByRole('heading', { name: 'Filter', level: 2 })).toBeInTheDocument();
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
    expect(screen.getByText('Apply').tagName).toBe('STRONG');
    expect(screen.getByRole('img', { name: 'Orders list with filters' })).toBeInTheDocument();
    expect(screen.getByText('/supervisor/orders').tagName).toBe('CODE');
  });
});
