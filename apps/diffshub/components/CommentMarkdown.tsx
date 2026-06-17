import type { ComponentProps } from 'react';
import ReactMarkdown from 'react-markdown';

import { cn } from '@/lib/cn';

interface CommentMarkdownProps {
  children: string;
  className?: string;
}

export function CommentMarkdown({
  children,
  className,
}: CommentMarkdownProps) {
  return (
    <div
      className={cn(
        'text-[14px] leading-relaxed break-words [overflow-wrap:anywhere] [&>*:first-child]:mt-0 [&>*:last-child]:mb-0 [&_blockquote]:my-1 [&_blockquote]:border-l-2 [&_blockquote]:border-border [&_blockquote]:pl-2 [&_blockquote]:text-muted-foreground [&_code]:rounded-sm [&_code]:bg-foreground/10 [&_code]:px-1 [&_code]:py-0.5 [&_code]:font-mono [&_code]:text-[0.92em] [&_em]:italic [&_li]:my-0.5 [&_ol]:my-1 [&_ol]:list-decimal [&_ol]:pl-5 [&_p]:my-1 [&_p]:whitespace-pre-wrap [&_pre]:my-2 [&_pre]:max-w-full [&_pre]:overflow-x-auto [&_pre]:rounded-md [&_pre]:bg-black/10 [&_pre]:p-2 dark:[&_pre]:bg-white/10 [&_pre_code]:bg-transparent [&_pre_code]:p-0 [&_strong]:font-semibold [&_ul]:my-1 [&_ul]:list-disc [&_ul]:pl-5',
        className
      )}
    >
      <ReactMarkdown
        components={{
          a: MarkdownLink,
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
      className="text-foreground underline decoration-muted-foreground underline-offset-3 hover:decoration-foreground"
      onClick={(event) => event.stopPropagation()}
    >
      {children}
    </a>
  );
}
