import { Info } from 'lucide-react';
import { useId, useLayoutEffect, useRef, useState } from 'react';
import styles from './listing-room-details.module.css';

export const industrialLandName =
  'Земли промышленности, энергетики, транспорта, связи, радиовещания, телевидения, информатики, земли для обеспечения космической деятельности, земли обороны, безопасности и земли иного специального назначения';
const hints = {
  industrial: {
    title: 'Полное название категории земли',
    text: industrialLandName,
  },
  living_area: {
    title: 'Как считать жилую площадь',
    text: 'Сложите площади жилых комнат. Кухню, санузлы, коридор, балкон и лоджию не включайте.',
  },
  kitchen_area: {
    title: 'Как указать площадь кухни',
    text: 'Укажите площадь отдельной кухни по планировке. Если кухня совмещена с комнатой и отдельно не указана, введите 0.',
  },
};

export default function ListingAreaHint({
  code,
}: {
  code: keyof typeof hints;
}) {
  const id = useId();
  const wrapper = useRef<HTMLSpanElement>(null);
  const tip = useRef<HTMLSpanElement>(null);
  const [mode, setMode] = useState<'hover' | 'focus' | 'pinned'>();
  const open = Boolean(mode);
  useLayoutEffect(() => {
    if (!open) return;
    const position = () => {
      if (!wrapper.current || !tip.current) return;
      const rect = wrapper.current.getBoundingClientRect();
      const width = tip.current.offsetWidth;
      const left = Math.max(
        12,
        Math.min(
          rect.left + (rect.width - width) / 2,
          window.innerWidth - 12 - width,
        ),
      );
      tip.current.style.left = `${left - rect.left}px`;
      tip.current.style.bottom =
        rect.top >= tip.current.offsetHeight + 12 ? '100%' : 'auto';
    };
    const dismiss = (event: PointerEvent) => {
      if (
        event.target instanceof Node &&
        !wrapper.current?.contains(event.target)
      )
        setMode(undefined);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMode(undefined);
    };
    position();
    window.addEventListener('resize', position);
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('keydown', escape);
    return () => {
      window.removeEventListener('resize', position);
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);
  return (
    <span
      className={styles.hint}
      onPointerEnter={(event) => {
        if (event.pointerType === 'mouse')
          setMode((current) => current ?? 'hover');
      }}
      onPointerLeave={() =>
        setMode((current) => (current === 'hover' ? undefined : current))
      }
    >
      <button
        type="button"
        aria-label={hints[code].title}
        aria-expanded={open}
        aria-describedby={open ? id : undefined}
        onFocus={() => setMode('focus')}
        onBlur={() => setMode(undefined)}
        onClick={() =>
          setMode((current) => (current === 'pinned' ? undefined : 'pinned'))
        }
      >
        <Info size={16} aria-hidden="true" />
      </button>
      {open && (
        <span id={id} role="tooltip" ref={tip}>
          {hints[code].text}
        </span>
      )}
    </span>
  );
}
