import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';

import { CommentMarkdown } from './CommentMarkdown';

test('renders GitHub comment markdown as constrained HTML', () => {
  const html = renderToStaticMarkup(
    <CommentMarkdown>
      {'**bold** `code` [repo](https://github.com/mmkal/revhub)'}
    </CommentMarkdown>
  );

  expect(html).toContain('<strong>bold</strong>');
  expect(html).toContain('<code>code</code>');
  expect(html).toContain('href="https://github.com/mmkal/revhub"');
  expect(html).toContain('target="_blank"');
  expect(html).toContain('rel="noreferrer"');
});
