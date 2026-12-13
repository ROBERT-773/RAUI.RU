import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { Button } from './button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from './dialog';

afterEach(cleanup);

describe('shared Dialog', () => {
  it('moves focus into the dialog, traps Tab, and returns it after Escape', async () => {
    const user = userEvent.setup();
    render(
      <Dialog>
        <DialogTrigger asChild>
          <Button>Открыть фотографии</Button>
        </DialogTrigger>
        <DialogContent>
          <DialogTitle>Фотографии объекта</DialogTitle>
          <DialogDescription>Просмотр фотографий</DialogDescription>
          <Button>Следующая фотография</Button>
        </DialogContent>
      </Dialog>,
    );

    const trigger = screen.getByRole('button', { name: 'Открыть фотографии' });
    await user.click(trigger);
    expect(
      screen.getByRole('dialog', { name: 'Фотографии объекта' }),
    ).toBeTruthy();
    const next = screen.getByRole('button', { name: 'Следующая фотография' });
    const close = screen.getByRole('button', { name: 'Закрыть' });
    await waitFor(() => expect(document.activeElement).toBe(next));
    await user.tab();
    expect(document.activeElement).toBe(close);
    await user.tab();
    expect(document.activeElement).toBe(next);
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(trigger));
  });

  it('accepts a custom accessible close control', async () => {
    const user = userEvent.setup();
    render(
      <Dialog defaultOpen>
        <DialogContent showCloseButton={false}>
          <DialogTitle>Фотографии объекта</DialogTitle>
          <DialogDescription>Просмотр фотографий</DialogDescription>
          <DialogClose asChild>
            <Button>К объявлению</Button>
          </DialogClose>
        </DialogContent>
      </Dialog>,
    );

    expect(screen.queryByRole('button', { name: 'Закрыть' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'К объявлению' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
