import { expect, test } from 'vitest';

import { getAnnotationThreadState } from './annotationThread';

test('marks annotations on the same diff line as one flush thread', () => {
  const first = annotation('github-1', 'saved', 70);
  const middle = annotation('github-2', 'saved', 70);
  const last = annotation('draft-1', 'draft', 70);
  const otherLine = annotation('github-3', 'saved', 71);
  const annotations = [first, middle, otherLine, last];

  expect(getAnnotationThreadState(first, annotations)).toMatchObject({
    hasDraft: true,
    isLast: false,
    position: 'first',
  });
  expect(getAnnotationThreadState(middle, annotations)).toMatchObject({
    hasDraft: true,
    isLast: false,
    position: 'middle',
  });
  expect(getAnnotationThreadState(last, annotations)).toMatchObject({
    hasDraft: true,
    isLast: true,
    position: 'last',
  });
  expect(getAnnotationThreadState(otherLine, annotations)).toMatchObject({
    hasDraft: false,
    isLast: true,
    position: 'single',
  });
});

function annotation(key: string, kind: 'draft' | 'saved', lineNumber: number) {
  return {
    side: 'additions',
    lineNumber,
    metadata: {
      kind,
      key,
      message: 'comment',
      range: { start: lineNumber, end: lineNumber, side: 'additions' },
    },
  } as any;
}
