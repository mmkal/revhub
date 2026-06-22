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

test('renders GitHub flavored markdown and sanitized comment HTML', () => {
  const html = renderToStaticMarkup(
    <CommentMarkdown>
      {`Cert timeout skips config write

<!-- DESCRIPTION START -->
<div><a href="https://cursor.com/open?link=${'x'.repeat(180)}">Configure here.</a></div>
<a href="https://cursor.com/open">
<picture>
<source media="(prefers-color-scheme: dark)" srcset="https://cursor.com/assets/images/fix-in-cursor-dark.png">
<source media="(prefers-color-scheme: light)" srcset="https://cursor.com/assets/images/fix-in-cursor-light.png">
<img alt="Fix in Cursor" width="115" height="28" src="https://cursor.com/assets/images/fix-in-cursor-dark.png">
</picture>
</a>
<sup>Reviewed by <a href="https://cursor.com">Cursor Bugbot</a>.</sup>

- [x] handled
~~stale~~
<script>alert("bad")</script>
<a href="javascript:alert('bad')">bad link</a>`}
    </CommentMarkdown>
  );

  expect(html).toContain('<a href="https://cursor.com/open?link=');
  expect(html).toContain('Configure here.');
  expect(html).toContain('media="(prefers-color-scheme: dark)"');
  expect(html).toContain('srcSet="https://cursor.com/assets/images/fix-in-cursor-dark.png"');
  expect(html).toContain('alt="Fix in Cursor"');
  expect(html).toContain('width="115"');
  expect(html).toContain('height="28"');
  expect(html).toContain('<sup>Reviewed by <a href="https://cursor.com"');
  expect(html).toContain('Cursor Bugbot');
  expect(html).toContain('type="checkbox"');
  expect(html).toContain('checked=""');
  expect(html).toContain('<del>stale</del>');
  expect(html).not.toContain('DESCRIPTION START');
  expect(html).not.toContain('&lt;div&gt;');
  expect(html).not.toContain('<script>');
  expect(html).not.toContain('javascript:');
});
