'use client';

import { MessageSquare, Send } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/feedback';
import { Textarea } from '@/components/ui/input';
import { formatFullName, formatRelativeTime, getInitials } from '@rca/shared';
import { addCommentAction, type ActionResult } from '../actions';

export interface CommentItem {
  id: string;
  body: string;
  created_at: string;
  author: { id: string; first_name: string; last_name: string } | null;
}

/** Comment thread + composer for a task. */
export function TaskComments({
  taskId,
  comments,
  canComment,
}: {
  taskId: string;
  comments: CommentItem[];
  canComment: boolean;
}) {
  const router = useRouter();
  const [body, setBody] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    const trimmed = body.trim();
    if (!trimmed) return;

    setSubmitting(true);
    setError(null);
    const result: ActionResult = await addCommentAction(taskId, { body: trimmed });
    setSubmitting(false);

    if (!result.ok) {
      setError(result.error?.message ?? 'Could not post the comment.');
      return;
    }
    setBody('');
    router.refresh();
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Discussion</CardTitle>
        <CardDescription>
          {comments.length} comment{comments.length === 1 ? '' : 's'}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {comments.length === 0 ? (
          <EmptyState
            icon={<MessageSquare className="h-8 w-8" />}
            title="No comments yet"
            description="Ask a question or record an update for everyone watching this task."
          />
        ) : (
          <ul className="space-y-4">
            {comments.map((comment) => (
              <li key={comment.id} className="flex gap-3">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary-100 text-xs font-semibold text-primary">
                  {getInitials(comment.author?.first_name ?? '', comment.author?.last_name ?? '')}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-baseline gap-2 text-sm">
                    <span className="font-medium">
                      {comment.author
                        ? formatFullName(comment.author.first_name, comment.author.last_name)
                        : 'Unknown author'}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {formatRelativeTime(comment.created_at)}
                    </span>
                  </p>
                  <p className="whitespace-pre-wrap break-words text-sm text-muted-foreground">
                    {comment.body}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}

        {canComment ? (
          <div className="space-y-2 border-t border-border pt-4">
            <label htmlFor="comment-body" className="sr-only">
              Add a comment
            </label>
            <Textarea
              id="comment-body"
              rows={3}
              placeholder="Write a comment…"
              value={body}
              onChange={(event) => setBody(event.target.value)}
            />
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
            <div className="flex justify-end">
              <Button
                size="sm"
                disabled={!body.trim() || submitting}
                loading={submitting}
                onClick={() => void submit()}
              >
                <Send className="h-4 w-4" aria-hidden />
                Comment
              </Button>
            </div>
          </div>
        ) : (
          <p className="border-t border-border pt-4 text-sm text-muted-foreground">
            You do not have access to this discussion.
          </p>
        )}
      </CardContent>
    </Card>
  );
}
