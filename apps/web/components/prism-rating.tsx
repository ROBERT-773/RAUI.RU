import { Check, ThumbsDown, ThumbsUp } from 'lucide-react';
import { useId, useState, useRef } from 'react';
import { isSensitiveQuestion, type PrismTopic } from '../lib/fox-answers';
import { sendPrismFeedback } from '../lib/prism-metrics';
import styles from './fox-widget.module.css';

export default function PrismRating({ topic }: { topic: PrismTopic }) {
  const id = useRef<string>('');
  const hint = useId();
  const [vote, setVote] = useState<boolean>();
  const [pending, setPending] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [comment, setComment] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const submitting = useRef(false);
  async function submit(helpful: boolean, text?: string) {
    if (submitting.current || done) return;
    const invalid = 'Уберите из комментария контакты, ссылки, пароли и коды.';
    if (
      text &&
      (isSensitiveQuestion(text) || /https?:|www\.|t\.me\//i.test(text))
    ) {
      setError(invalid);
      return;
    }
    submitting.current = true;
    setError('');
    setPending(true);
    try {
      id.current ||= crypto.randomUUID();
      const result = await sendPrismFeedback(id.current, topic, helpful, text);
      if (result === 'invalid') setError(invalid);
      else if (result === 'disabled') setError('Сбор отзывов приостановлен.');
      else if (result !== 'saved')
        setError('Не удалось сохранить. Повторите попытку.');
      else if (text) {
        setDone(true);
        setComment('');
        setExpanded(false);
      } else setVote(helpful);
    } catch {
      setError('Не удалось сохранить. Повторите попытку.');
    } finally {
      submitting.current = false;
      setPending(false);
    }
  }
  return (
    <div
      className={styles.feedback}
      role="group"
      aria-label="Оценка ответа"
      aria-live="off"
    >
      {vote === undefined ? (
        <div className={styles.votes}>
          <button
            type="button"
            disabled={pending}
            onClick={() => void submit(true)}
          >
            <ThumbsUp aria-hidden size={16} />
            Помогло
          </button>
          <button
            type="button"
            disabled={pending}
            onClick={() => void submit(false)}
          >
            <ThumbsDown aria-hidden size={16} />
            Не помогло
          </button>
        </div>
      ) : (
        <>
          <div className={styles.ack} role="status">
            <Check aria-hidden size={16} />
            {done
              ? 'Спасибо за комментарий!'
              : vote
                ? 'Спасибо, что оценили ответ!'
                : 'Спасибо, учтём вашу оценку.'}
          </div>
          {!done && (
            <button
              className={styles.commentToggle}
              type="button"
              aria-expanded={expanded}
              disabled={pending}
              onClick={() => {
                setError('');
                if (expanded) setComment('');
                setExpanded(!expanded);
              }}
            >
              {expanded ? 'Отмена' : 'Добавить комментарий'}
            </button>
          )}
          {expanded && (
            <form
              className={styles.note}
              onSubmit={(event) => {
                event.preventDefault();
                event.stopPropagation();
                if (comment.trim()) void submit(vote, comment.trim());
              }}
            >
              <label>
                Комментарий <span>· необязательно</span>
                <textarea
                  value={comment}
                  aria-describedby={hint}
                  maxLength={200}
                  rows={2}
                  autoComplete="off"
                  disabled={pending}
                  onChange={(e) => {
                    setComment(e.target.value);
                    setError('');
                  }}
                  onFocus={(e) =>
                    e.currentTarget.scrollIntoView({ block: 'nearest' })
                  }
                />
              </label>
              <small id={hint}>
                Без личных данных, паролей и кодов. Комментарий увидит
                администратор.
              </small>
              <div>
                <small>{comment.length} / 200</small>
                <button type="submit" disabled={pending || !comment.trim()}>
                  Отправить
                </button>
              </div>
            </form>
          )}
        </>
      )}
      {pending && <small role="status">Сохраняем…</small>}
      {error && <small role="alert">{error}</small>}
    </div>
  );
}
