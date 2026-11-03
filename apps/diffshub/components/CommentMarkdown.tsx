import type { ComponentProps } from 'react';
import ReactMarkdown from 'react-markdown';
import rehypeRaw from 'rehype-raw';
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize';
import remarkGfm from 'remark-gfm';

import { cn } from '@/lib/cn';

interface CommentMarkdownProps {
  children: string;
  className?: string;
}

const sanitizeSchema = {
  ...defaultSchema,
  attributes: {
    ...defaultSchema.attributes,
    input: [
      ...(defaultSchema.attributes?.input || []),
      ['checked', true],
      ['ariaChecked', 'true'],
      ['ariaChecked', 'false'],
    ],
    source: [...(defaultSchema.attributes?.source || []), 'media'],
  },
};

export function CommentMarkdown({
  children,
  className,
}: CommentMarkdownProps) {
  // `whitespace-normal`: inline comments sit inside the diff's code column,
  // which is `white-space: pre`. Inheriting that renders the newlines between
  // markdown blocks as blank lines and stops list items from wrapping.
  return (
    <div
      className={cn(
        'min-w-0 max-w-full whitespace-normal text-[14px] leading-relaxed break-words [overflow-wrap:anywhere] [&>*:first-child]:mt-0 [&>*:last-child]:mb-0 [&_blockquote]:my-1 [&_blockquote]:border-l-2 [&_blockquote]:border-border [&_blockquote]:pl-2 [&_blockquote]:text-muted-foreground [&_code]:rounded-sm [&_code]:bg-foreground/10 [&_code]:px-1 [&_code]:py-0.5 [&_code]:font-mono [&_code]:text-[0.92em] [&_code]:[white-space:break-spaces] [&_del]:text-muted-foreground [&_em]:italic [&_h1]:my-2 [&_h1]:text-base [&_h1]:font-semibold [&_h2]:my-2 [&_h2]:text-[15px] [&_h2]:font-semibold [&_h3]:my-1.5 [&_h3]:text-[14px] [&_h3]:font-semibold [&_hr]:my-2 [&_hr]:border-border [&_img]:box-content [&_img]:max-w-full [&_img]:align-middle [&_input]:mr-1.5 [&_li]:my-0.5 [&_ol]:my-1 [&_ol]:list-decimal [&_ol]:pl-5 [&_p]:my-1 [&_p]:whitespace-pre-wrap [&_pre]:my-2 [&_pre]:max-w-full [&_pre]:overflow-x-auto [&_pre]:rounded-md [&_pre]:bg-black/10 [&_pre]:p-2 dark:[&_pre]:bg-white/10 [&_pre_code]:bg-transparent [&_pre_code]:p-0 [&_pre_code]:[white-space:pre] [&_strong]:font-semibold [&_sub]:text-[0.78em] [&_sup]:text-[0.78em] [&_table]:my-2 [&_table]:block [&_table]:max-w-full [&_table]:overflow-x-auto [&_table]:border-collapse [&_td]:border [&_td]:border-border [&_td]:px-2 [&_td]:py-1 [&_th]:border [&_th]:border-border [&_th]:px-2 [&_th]:py-1 [&_th]:font-semibold [&_ul]:my-1 [&_ul]:list-disc [&_ul]:pl-5',
        className
      )}
    >
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[rehypeRaw, [rehypeSanitize, sanitizeSchema]]}
        components={{
          a: MarkdownLink,
          img: MarkdownImage,
        }}
      >
        {children}
      </ReactMarkdown>
    </div>
  );
}

function MarkdownLink({
  children,
  href,
}: ComponentProps<'a'>) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="text-[#0969da] no-underline hover:underline dark:text-[#58a6ff] [&:has(img)]:inline-block [&:has(img)]:no-underline [&:has(img)]:hover:no-underline"
      onClick={(event) => event.stopPropagation()}
    >
      {children}
    </a>
  );
}

function MarkdownImage({
  alt,
  height,
  src,
  title,
  width,
}: ComponentProps<'img'>) {
  return (
    <img
      alt={alt || ''}
      height={height}
      src={src}
      title={title}
      width={width}
      className="max-w-full align-middle"
      loading="lazy"
    />
  );
}
