import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import type { ComponentProps } from 'react';
import { cn } from './cn';

const buttonVariants = cva(
  'tw:inline-flex tw:shrink-0 tw:items-center tw:justify-center tw:gap-2 tw:rounded-ds-control tw:border tw:border-solid tw:text-sm tw:leading-tight tw:font-semibold tw:no-underline tw:cursor-pointer tw:focus-visible:outline-2 tw:focus-visible:outline-offset-3 tw:focus-visible:outline-ds-teal tw:disabled:cursor-not-allowed tw:disabled:opacity-50 tw:motion-safe:transition-[color,background-color,border-color,scale] tw:motion-safe:duration-150 tw:motion-safe:active:scale-[0.97]',
  {
    variants: {
      variant: {
        primary:
          'tw:border-ds-teal tw:bg-ds-teal tw:text-white tw:hover:border-ds-teal-hover tw:hover:bg-ds-teal-hover',
        secondary:
          'tw:border-ds-lime tw:bg-ds-lime tw:text-ds-ink tw:hover:border-ds-teal',
        outline:
          'tw:border-ds-line tw:bg-ds-paper tw:text-ds-ink tw:hover:border-ds-teal tw:hover:bg-ds-chalk',
        ghost:
          'tw:border-transparent tw:bg-transparent tw:text-ds-ink tw:hover:border-transparent tw:hover:bg-ds-chalk',
      },
      size: {
        default: 'tw:min-h-11 tw:px-4 tw:py-2',
        sm: 'tw:min-h-11 tw:px-3 tw:py-1.5',
        lg: 'tw:min-h-12 tw:px-5 tw:py-2.5',
        icon: 'tw:size-11 tw:p-0',
      },
    },
    defaultVariants: {
      variant: 'primary',
      size: 'default',
    },
  },
);

export type ButtonProps = ComponentProps<'button'> &
  VariantProps<typeof buttonVariants> & { asChild?: boolean };

function Button({
  asChild = false,
  className,
  variant,
  size,
  type,
  ...props
}: ButtonProps) {
  const Component = asChild ? Slot : 'button';

  return (
    <Component
      data-slot="button"
      {...(!asChild && { type: type ?? 'button' })}
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    />
  );
}

export { Button, buttonVariants };
