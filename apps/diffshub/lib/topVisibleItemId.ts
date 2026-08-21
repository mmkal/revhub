import type { CodeViewHandle } from '@pierre/diffs/react';

// The id of the first item whose rendered box reaches below the top edge of
// the viewer's scroll container — i.e. the file currently at the top of the
// viewport. Undefined when the viewer hasn't rendered anything yet.
export function getTopVisibleItemId<T>(
  handle: CodeViewHandle<T>
): string | undefined {
  const instance = handle.getInstance();
  const container = instance?.getContainerElement();
  if (instance == null || container == null) {
    return undefined;
  }
  const containerTop = container.getBoundingClientRect().top;
  return instance
    .getRenderedItems()
    .find(
      (rendered) => rendered.element.getBoundingClientRect().bottom > containerTop
    )?.id;
}
