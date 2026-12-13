import { fireEvent, screen } from '@testing-library/react';

export function requiredSignupCheckboxes() {
  return [
    /Я принимаю Пользовательское соглашение/,
    /ознакомился с политикой обработки персональных данных/,
    /Я согласен с правилами размещения объявлений и условиями оказания услуг/,
  ].map((name) => screen.getByRole<HTMLInputElement>('checkbox', { name }));
}

export function checkRequiredSignupDocuments() {
  for (const checkbox of requiredSignupCheckboxes())
    if (!checkbox.checked) fireEvent.click(checkbox);
}

export function openAdditionalSignupConsents() {
  fireEvent.click(screen.getByText('Дополнительные согласия', { exact: true }));
}
